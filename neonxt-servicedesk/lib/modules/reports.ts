/**
 * Module 15 – Reports & dashboards.
 *  BR-15-01  Role/scope dashboards: every KPI is computed ONLY from records the user may see and drills down to the same filter.
 *  BR-15-02  Custom report builder over registered datasets (scope → filters → grouping → count/sum/avg → preview → CSV export
 *            of exactly the same scoped rows) + saved report definitions (owner, shared flag). Flow 29.
 *  BR-15-03  Monthly performance report with approved metric definitions.
 */
import { col, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can } from "../rbac";
import { fail } from "../errors";
import { datasets, registerDataset, type Dataset } from "../registry";
import { getDept, getTeam, getUser, teams } from "../directory";
import type { Ticket, User, Worklog } from "../types";
import { isActive, toCsv, visibleTickets } from "./tickets";

// ======================================================================= tickets dataset
export function ticketRow(t: Ticket) {
  const s = t.sla;
  const respMin = s?.respondedAt ? Math.round(s.responseElapsedMin) : undefined;
  const resMin = t.resolvedAt && s ? Math.round(s.resolutionElapsedMin) : undefined;
  const restMin = t.incident?.restoredAt ? Math.round((Date.parse(t.incident.restoredAt) - Date.parse(t.incident.detectedAt)) / 60000) : undefined;
  return {
    id: t.id, kind: t.kind, service: t.serviceNameEn, templateKey: (t as any).templateKey ?? "", subject: t.subject, status: t.status, priority: t.priority,
    teamId: t.teamId ?? "", team: getTeam(t.teamId)?.nameEn ?? "", assigneeId: t.assigneeId ?? "", assignee: getUser(t.assigneeId)?.nameEn ?? "",
    requester: t.requesterSnapshot.nameEn, departmentId: t.requesterSnapshot.departmentId, department: getDept(t.requesterSnapshot.departmentId)?.nameEn ?? "",
    channel: t.channel, approvalState: t.approvalState, createdAt: t.createdAt, resolvedAt: t.resolvedAt ?? "", closedAt: t.closedAt ?? "",
    respondedAt: s?.respondedAt ?? "", responseMin: respMin, resolutionMin: resMin, restorationMin: restMin, breached: !!s?.breached,
    responseBreached: !!s?.responseBreached, open: isActive(t), unassigned: isActive(t) && !t.assigneeId, overdue: isActive(t) && !!s?.breached,
    pendingApproval: isActive(t) && (t.approvalState === "pending" || t.approvalState === "no_rule"), reopenCount: t.reopenCount,
    duplicate: isDuplicate(t),
  };
}
const isDuplicate = (t: Ticket) => /duplicate|مكرر/i.test(t.closeReason ?? "") || t.tags.includes("duplicate") || t.links.some((l) => l.type === "duplicate-of");

registerDataset({
  key: "tickets",
  labelAr: "التذاكر (طلبات/حوادث/تغييرات)",
  labelEn: "Tickets (requests / incidents / changes)",
  permission: "reports.view.own",
  columns: [
    ["id", "المرجع", "Reference", "string"], ["kind", "النوع", "Kind", "string"], ["service", "الخدمة", "Service", "string"],
    ["status", "الحالة", "Status", "string"], ["priority", "الأولوية", "Priority", "string"], ["team", "الفريق", "Team", "string"],
    ["teamId", "رمز الفريق", "Team id", "string"], ["assignee", "المسؤول", "Assignee", "string"], ["assigneeId", "رمز المسؤول", "Assignee id", "string"],
    ["requester", "مقدم الطلب", "Requester", "string"], ["department", "الإدارة", "Department", "string"], ["departmentId", "رمز الإدارة", "Department id", "string"],
    ["channel", "القناة", "Channel", "string"], ["approvalState", "حالة الموافقة", "Approval", "string"], ["createdAt", "تاريخ الإنشاء", "Created", "date"],
    ["resolvedAt", "تاريخ الحل", "Resolved", "date"], ["responseMin", "زمن الاستجابة (د)", "Response (min)", "number"],
    ["resolutionMin", "زمن الحل (د)", "Resolution (min)", "number"], ["restorationMin", "زمن الاستعادة (د)", "Restoration (min)", "number"],
    ["breached", "تجاوز SLA", "SLA breached", "boolean"], ["open", "مفتوحة", "Open", "boolean"], ["unassigned", "غير مسندة", "Unassigned", "boolean"],
    ["overdue", "متأخرة", "Overdue", "boolean"], ["pendingApproval", "بانتظار موافقة", "Pending approval", "boolean"], ["reopenCount", "مرات إعادة الفتح", "Reopens", "number"],
  ].map(([key, labelAr, labelEn, type]) => ({ key, labelAr, labelEn, type: type as any })),
  rows: (user) => visibleTickets(user).map(ticketRow),
  link: (r) => `/tickets/${r.id}`,
});

// ======================================================================= report engine (flow 29)
export interface ReportDef {
  dataset: string;
  filters: Record<string, string>;
  from?: string; // YYYY-MM-DD inclusive
  to?: string;
  dateField?: string;
  groupBy?: string;
  metric: "count" | "sum" | "avg";
  metricField?: string;
}
export interface ReportResult {
  ds: Dataset;
  rows: Record<string, any>[];
  groups: { key: string; count: number; value: number }[];
  total: { count: number; value: number };
}

export function getDataset(user: User, key: string) {
  const ds = datasets().find((d) => d.key === key) ?? fail("مجموعة البيانات غير موجودة", "Dataset not found");
  assertCan(user, ds.permission, "dataset", key);
  return ds;
}
export function availableDatasets(user: User) {
  return datasets().filter((d) => can(user, d.permission));
}

function matches(v: any, want: string) {
  const val = v === undefined || v === null ? "" : String(v).toLowerCase();
  if (want.startsWith("~")) return val.includes(want.slice(1).toLowerCase());
  return want.split(",").map((x) => x.trim().toLowerCase()).includes(val);
}
const day = (iso: string) => (iso ?? "").slice(0, 10);

export function runReport(user: User, def: ReportDef): ReportResult {
  const ds = getDataset(user, def.dataset);
  const keys = new Set(ds.columns.map((c) => c.key));
  const dateField = def.dateField && keys.has(def.dateField) ? def.dateField : ds.columns.find((c) => c.type === "date")?.key;
  let rows = ds.rows(user); // ← authorized scope applied by the dataset itself
  for (const [k, v] of Object.entries(def.filters ?? {})) if (keys.has(k) && v !== undefined) rows = rows.filter((r) => matches(r[k], v));
  if (dateField && (def.from || def.to))
    rows = rows.filter((r) => {
      const d = day(r[dateField]);
      return !!d && (!def.from || d >= def.from) && (!def.to || d <= def.to);
    });
  const val = (r: Record<string, any>) => (def.metric === "count" ? 1 : Number(r[def.metricField ?? ""]));
  const agg = (list: Record<string, any>[]) => {
    const nums = def.metric === "count" ? [] : list.map(val).filter((n) => !isNaN(n));
    const value = def.metric === "count" ? list.length : def.metric === "sum" ? nums.reduce((a, b) => a + b, 0) : nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
    return { count: list.length, value: Math.round(value * 100) / 100 };
  };
  const groups: ReportResult["groups"] = [];
  if (def.groupBy && keys.has(def.groupBy)) {
    const m = new Map<string, Record<string, any>[]>();
    for (const r of rows) {
      const g = String(def.groupBy === dateField ? day(r[def.groupBy]).slice(0, 7) : r[def.groupBy] ?? "") || "—";
      m.set(g, [...(m.get(g) ?? []), r]);
    }
    for (const [key, list] of m) groups.push({ key, ...agg(list) });
    groups.sort((a, b) => b.count - a.count);
  }
  return { ds, rows, groups, total: agg(rows) };
}

/** CSV export of exactly the same scoped & filtered rows as the preview (audited). */
export function exportReport(user: User, def: ReportDef) {
  assertCan(user, "export", "dataset", def.dataset);
  const r = runReport(user, def);
  const cols = r.ds.columns;
  audit(user.id, "report.export", "dataset", def.dataset, { detail: `${r.rows.length} rows · ${JSON.stringify(def)}` });
  return { csv: toCsv([cols.map((c) => c.labelEn), ...r.rows.map((row) => cols.map((c) => fmtCell(row[c.key])))]), count: r.rows.length };
}
const fmtCell = (v: any) => (typeof v === "boolean" ? (v ? "yes" : "no") : v);

/** URL <-> definition (used by dashboard drill-down, preview and export so they all share one filter). */
export function defFromParams(sp: Record<string, string | string[] | undefined>): ReportDef {
  const s = (k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[])[0] : (sp[k] as string | undefined)) ?? "";
  const filters: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (k.startsWith("f.") && typeof v === "string" && v !== "") filters[k.slice(2)] = v;
  const metric = (["count", "sum", "avg"].includes(s("metric")) ? s("metric") : "count") as ReportDef["metric"];
  return { dataset: s("ds") || "tickets", filters, from: s("from") || undefined, to: s("to") || undefined, dateField: s("dateField") || undefined, groupBy: s("group") || undefined, metric, metricField: s("mfield") || undefined };
}
export function defToQuery(d: ReportDef) {
  const q = new URLSearchParams();
  q.set("ds", d.dataset);
  for (const [k, v] of Object.entries(d.filters ?? {})) q.set(`f.${k}`, v);
  if (d.from) q.set("from", d.from);
  if (d.to) q.set("to", d.to);
  if (d.dateField) q.set("dateField", d.dateField);
  if (d.groupBy) q.set("group", d.groupBy);
  if (d.metric !== "count") q.set("metric", d.metric);
  if (d.metricField) q.set("mfield", d.metricField);
  return q.toString();
}
export const drill = (filters: Record<string, string>, extra: Partial<ReportDef> = {}) =>
  `/reports/builder?${defToQuery({ dataset: "tickets", metric: "count", filters, ...extra })}`;

// ======================================================================= saved reports
export interface SavedReport { id: string; name: string; ownerId: string; shared: boolean; def: ReportDef; createdAt: string }
export const savedReports = () => col<SavedReport>("savedReports");

export function saveReport(user: User, name: string, def: ReportDef, shared: boolean) {
  getDataset(user, def.dataset);
  if (!name?.trim()) fail("اسم التقرير مطلوب", "Report name is required");
  if (shared && !can(user, "reports.share")) fail("مشاركة التقارير متاحة للمدير فقط", "Only managers can share reports");
  const r: SavedReport = { id: nextId("RPT"), name: name.trim(), ownerId: user.id, shared, def, createdAt: nowIso() };
  savedReports().push(r);
  audit(user.id, "report.save", "savedReport", r.id, { after: r });
  persist();
  return r;
}
export function listSavedReports(user: User) {
  return savedReports().filter((r) => (r.ownerId === user.id || r.shared) && datasets().some((d) => d.key === r.def.dataset && can(user, d.permission)));
}
export function deleteSavedReport(user: User, id: string) {
  const r = savedReports().find((x) => x.id === id) ?? fail("التقرير غير موجود", "Report not found");
  if (r.ownerId !== user.id && !can(user, "admin.reports")) fail("الحذف متاح لمالك التقرير فقط", "Only the owner can delete this report");
  savedReports().splice(savedReports().indexOf(r), 1);
  audit(user.id, "report.delete", "savedReport", id, { before: r });
  persist();
}

// ======================================================================= dashboard (BR-15-01)
export interface Period { from: string; to: string }
export function monthPeriod(month?: string): Period {
  const m = /^\d{4}-\d{2}$/.test(month ?? "") ? month! : nowIso().slice(0, 7);
  const [y, mo] = m.split("-").map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, "0")}` };
}
const inP = (iso: string | undefined, p: Period) => !!iso && day(iso) >= p.from && day(iso) <= p.to;
const avg = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);

/** Worklogs in the user's scope: registered "worklogs" dataset if any, else own worklogs (or all for reports.view holders). */
export function scopedWorklogs(user: User): { minutes: number; date: string; userId?: string }[] {
  const ds = datasets().find((d) => d.key === "worklogs");
  if (ds && can(user, ds.permission))
    return ds.rows(user).map((r) => ({ minutes: Number(r.minutes) || 0, date: String(r.startedAt ?? r.date ?? r.createdAt ?? ""), userId: r.userId }));
  const all = col<Worklog>("worklogs");
  const list = can(user, "reports.view") ? all : all.filter((w) => w.userId === user.id);
  return list.map((w) => ({ minutes: w.minutes, date: w.startedAt ?? w.createdAt, userId: w.userId }));
}
function datasetCount(user: User, key: string) {
  const ds = datasets().find((d) => d.key === key);
  if (!ds || !can(user, ds.permission)) return undefined;
  try {
    return ds.rows(user).length;
  } catch {
    return undefined;
  }
}

export function dashboard(user: User, p: Period) {
  const rows = visibleTickets(user).map(ticketRow);
  const open = rows.filter((r) => r.open);
  const resolved = rows.filter((r) => inP(r.resolvedAt, p));
  const responded = rows.filter((r) => inP(r.respondedAt, p) && r.responseMin !== undefined);
  const backlogByTeam = teams()
    .map((t) => ({ teamId: t.id, nameAr: t.nameAr, nameEn: t.nameEn, count: open.filter((r) => r.teamId === t.id).length, overdue: open.filter((r) => r.teamId === t.id && r.overdue).length }))
    .filter((x) => x.count > 0);
  const unteamed = open.filter((r) => !r.teamId).length;
  return {
    scopeAll: can(user, "ticket.view.all"),
    visible: rows.length,
    open: open.length,
    unassigned: open.filter((r) => r.unassigned).length,
    overdue: open.filter((r) => r.overdue).length,
    critical: open.filter((r) => r.priority === "Critical").length,
    pendingApprovals: open.filter((r) => r.pendingApproval).length,
    myOpen: open.filter((r) => r.assigneeId === user.id).length,
    createdInPeriod: rows.filter((r) => inP(r.createdAt, p)).length,
    resolvedInPeriod: resolved.length,
    slaCompliance: resolved.length ? Math.round((resolved.filter((r) => !r.breached).length / resolved.length) * 100) : null,
    avgResponseMin: avg(responded.map((r) => r.responseMin!)),
    avgResolutionMin: avg(resolved.filter((r) => r.resolutionMin !== undefined).map((r) => r.resolutionMin!)),
    backlogByTeam: unteamed ? [...backlogByTeam, { teamId: "", nameAr: "بدون فريق", nameEn: "No team", count: unteamed, overdue: 0 }] : backlogByTeam,
    effortMin: scopedWorklogs(user).filter((w) => inP(w.date, p)).reduce((a, w) => a + w.minutes, 0),
    assets: datasetCount(user, "assets"),
    licenses: datasetCount(user, "licenses"),
    onboarding: datasetCount(user, "onboarding") ?? rows.filter((r) => r.templateKey === "hr-onboarding" && r.open).length,
  };
}

// ======================================================================= monthly performance (BR-15-03)
export const METRIC_DEFINITIONS: { key: string; ar: string; en: string; defAr: string; defEn: string }[] = [
  { key: "unique", ar: "الطلبات الفريدة", en: "Unique requests", defAr: "عدد التذاكر المنشأة خلال الشهر (طلبات وحوادث وتغييرات) بعد استبعاد المكررة/المدمجة؛ كل رسالة بريد مرتبطة بتذكرة قائمة لا تُحسب طلبًا جديدًا.", defEn: "Tickets created in the month (requests, incidents, changes) excluding duplicates/merged; email replies threaded into an existing ticket are not counted." },
  { key: "backlog", ar: "المتراكم", en: "Backlog", defAr: "التذاكر المنشأة حتى نهاية الشهر ولم تُحل أو تُغلق حتى نهايته.", defEn: "Tickets created on or before month end that were not resolved/closed by month end." },
  { key: "response", ar: "زمن الاستجابة", en: "Response time", defAr: "متوسط الدقائق (حسب تقويم سياسة SLA) من الإنشاء حتى أول رد بشري عام من الفريق، للتذاكر التي تمت الاستجابة لها في الشهر.", defEn: "Average SLA-calendar minutes from creation to the first public human staff reply, for tickets first responded to in the month." },
  { key: "resolution", ar: "زمن الحل", en: "Resolution time", defAr: "متوسط دقائق SLA من الإنشاء حتى الحل (باستبعاد فترات التعليق) للتذاكر المحلولة في الشهر.", defEn: "Average SLA minutes from creation to resolution (pending periods excluded) for tickets resolved in the month." },
  { key: "restoration", ar: "زمن الاستعادة", en: "Restoration time", defAr: "متوسط الدقائق من اكتشاف الحادث حتى استعادة الخدمة، للحوادث المستعادة في الشهر.", defEn: "Average minutes from incident detection to service restoration, for incidents restored in the month." },
  { key: "sla", ar: "الالتزام باتفاقية الخدمة", en: "SLA compliance", defAr: "نسبة التذاكر المحلولة في الشهر دون تجاوز هدف الحل.", defEn: "Share of tickets resolved in the month without breaching the resolution target." },
  { key: "effort", ar: "الجهد", en: "Effort", defAr: "مجموع دقائق سجلات العمل المسجلة بتاريخ ضمن الشهر.", defEn: "Sum of worklog minutes recorded with a start date in the month." },
  { key: "assets", ar: "الأصول", en: "Assets", defAr: "عدد الأصول المسجلة المتاحة لنطاق المستخدم (لقطة عند توليد التقرير).", defEn: "Registered assets within the user's scope (snapshot at report time)." },
  { key: "licenses", ar: "التراخيص", en: "Licenses", defAr: "عدد سجلات التراخيص المتاحة لنطاق المستخدم (لقطة عند توليد التقرير).", defEn: "License records within the user's scope (snapshot at report time)." },
  { key: "onboarding", ar: "تجهيز الموظفين", en: "Onboarding", defAr: "طلبات تجهيز موظف جديد المنشأة في الشهر، والمكتمل منها (محلول/مغلق).", defEn: "New-employee onboarding requests created in the month and how many were completed (resolved/closed)." },
];

export function monthlyReport(user: User, month?: string) {
  assertCan(user, "reports.view.own", "report", "monthly");
  const p = monthPeriod(month);
  const end = p.to + "T23:59:59.999Z";
  const rows = visibleTickets(user).map(ticketRow);
  const created = rows.filter((r) => inP(r.createdAt, p));
  const unique = created.filter((r) => !r.duplicate);
  const backlog = rows.filter((r) => r.createdAt <= end && !(r.resolvedAt && r.resolvedAt <= end) && !(r.closedAt && r.closedAt <= end));
  const responded = rows.filter((r) => inP(r.respondedAt, p) && r.responseMin !== undefined);
  const resolved = rows.filter((r) => inP(r.resolvedAt, p));
  const restored = visibleTickets(user).filter((t) => t.kind === "incident" && inP(t.incident?.restoredAt, p)).map(ticketRow);
  const onboarding = created.filter((r) => r.templateKey === "hr-onboarding");
  const byKind = (list: typeof rows) => ({ request: list.filter((r) => r.kind === "request").length, incident: list.filter((r) => r.kind === "incident").length, change: list.filter((r) => r.kind === "change").length });
  return {
    period: p,
    unique: { total: unique.length, duplicates: created.length - unique.length, ...byKind(unique) },
    backlog: { total: backlog.length, overdue: backlog.filter((r) => r.breached).length },
    response: { count: responded.length, avgMin: avg(responded.map((r) => r.responseMin!)), breached: responded.filter((r) => r.responseBreached).length },
    resolution: { count: resolved.length, avgMin: avg(resolved.filter((r) => r.resolutionMin !== undefined).map((r) => r.resolutionMin!)) },
    restoration: { count: restored.length, avgMin: avg(restored.map((r) => r.restorationMin ?? 0)) },
    sla: { compliance: resolved.length ? Math.round((resolved.filter((r) => !r.breached).length / resolved.length) * 100) : null },
    effort: { minutes: scopedWorklogs(user).filter((w) => inP(w.date, p)).reduce((a, w) => a + w.minutes, 0) },
    assets: { total: datasetCount(user, "assets") },
    licenses: { total: datasetCount(user, "licenses") },
    onboarding: { created: onboarding.length, completed: onboarding.filter((r) => ["Resolved", "Closed"].includes(r.status)).length },
    byTeam: teams().map((t) => ({ nameAr: t.nameAr, nameEn: t.nameEn, created: created.filter((r) => r.teamId === t.id).length, resolved: resolved.filter((r) => r.teamId === t.id).length, backlog: backlog.filter((r) => r.teamId === t.id).length })),
  };
}

/**
 * Module 16 – Administration & security (beyond the core RBAC/audit/attachment engines).
 *  BR-16-01  User, role, approver-group, team & manager administration (audited) + read-only permission matrix.
 *  BR-16-02  Searchable audit log with before/after diff and CSV export (auditor read-only).
 *  BR-16-03  Settings (language/calendar, retention, reopen, attachments, business hours, email domains, OTP, retries) – audited;
 *            retention job flags records past retention for archiving and NEVER deletes them.
 *  BR-16-04  Release gate: security + recovery acceptance tests must pass before release approval (flow 32);
 *            real recovery drill = export snapshot → restore in memory → compare record counts.
 */
import { col, db, exportSnapshot, importSnapshot, nextId, persist, resetDb, type DbShape } from "../db";
import { addDays, nowIso } from "../clock";
import { audit } from "../audit";
import { PERMISSIONS, assertCan, can } from "../rbac";
import { fail } from "../errors";
import { registerJob } from "../hooks";
import { getSettings } from "../settings";
import { getTeam, getUser, teams, users } from "../directory";
import type { ApproverGroup, AuditEntry, Role, Settings, Ticket, User } from "../types";
import { ROLES } from "../types";
import { scan } from "./attachments";
import { canView, tickets, toCsv } from "./tickets";

export const APPROVER_GROUPS: ApproverGroup[] = ["it_manager", "cyber_security", "finance", "service_owner", "system_owner", "data_owner", "project_owner", "hr", "executive"];

// ======================================================================= users (BR-16-01)
export interface UserPatch {
  roles?: Role[];
  approverGroups?: ApproverGroup[];
  teamIds?: string[];
  managerId?: string;
  departmentId?: string;
  status?: User["status"];
}
export function updateUser(actor: User, id: string, patch: UserPatch) {
  assertCan(actor, "admin.users.manage", "user", id);
  const u = getUser(id) ?? fail("المستخدم غير موجود", "User not found");
  const before = { roles: [...u.roles], approverGroups: [...u.approverGroups], teamIds: [...u.teamIds], managerId: u.managerId, departmentId: u.departmentId, status: u.status };
  if (patch.roles) {
    const roles = patch.roles.filter((r) => ROLES.includes(r));
    if (!roles.length) fail("يجب اختيار دور واحد على الأقل", "At least one role is required");
    if (actor.id === u.id && u.roles.includes("admin") && !roles.includes("admin")) fail("لا يمكنك إزالة دور المسؤول عن نفسك", "You cannot remove your own admin role");
    u.roles = roles;
  }
  if (patch.approverGroups) u.approverGroups = patch.approverGroups.filter((g) => APPROVER_GROUPS.includes(g));
  if (patch.managerId !== undefined) {
    if (patch.managerId === u.id) fail("لا يمكن أن يكون الموظف مديرًا لنفسه", "A user cannot be their own manager");
    let m = getUser(patch.managerId);
    if (patch.managerId && !m) fail("المدير غير موجود", "Manager not found");
    for (let i = 0; m && i < 50; i++, m = getUser(m.managerId)) if (m.id === u.id) fail("تسلسل إداري دائري", "Circular manager hierarchy");
    u.managerId = patch.managerId || undefined;
  }
  if (patch.departmentId) u.departmentId = patch.departmentId;
  if (patch.status) {
    if (actor.id === u.id && patch.status !== "active") fail("لا يمكنك تعطيل حسابك", "You cannot deactivate your own account");
    u.status = patch.status;
  }
  if (patch.teamIds) {
    const wanted = patch.teamIds.filter((t) => getTeam(t));
    for (const t of teams()) {
      const has = t.memberIds.includes(u.id);
      if (wanted.includes(t.id) && !has) t.memberIds.push(u.id);
      if (!wanted.includes(t.id) && has) t.memberIds = t.memberIds.filter((x) => x !== u.id);
    }
    u.teamIds = wanted;
  }
  const after = { roles: u.roles, approverGroups: u.approverGroups, teamIds: u.teamIds, managerId: u.managerId, departmentId: u.departmentId, status: u.status };
  audit(actor.id, "admin.user.update", "user", u.id, { before, after });
  persist();
  return u;
}
export function permissionMatrix() {
  const all = Array.from(new Set(Object.values(PERMISSIONS).flat())).filter((p) => p !== "*").sort();
  return { perms: all, roles: ROLES, has: (r: Role, p: string) => PERMISSIONS[r].some((x) => x === "*" || x === p || (x.endsWith(".*") && p.startsWith(x.slice(0, -1)))) };
}

// ======================================================================= audit search (BR-16-02)
export interface AuditFilter { actor?: string; action?: string; entityType?: string; entityId?: string; result?: string; from?: string; to?: string }
export function searchAudit(user: User, f: AuditFilter = {}, limit = 500) {
  assertCan(user, "audit.view", "audit", "search");
  const lcIn = (v: string | undefined, q?: string) => !q || (v ?? "").toLowerCase().includes(q.toLowerCase());
  return col<AuditEntry>("audit")
    .filter((a) =>
      lcIn(a.actorId, f.actor) && lcIn(a.action, f.action) && (!f.entityType || a.entityType === f.entityType) && lcIn(a.entityId, f.entityId) &&
      (!f.result || a.result === f.result) && (!f.from || a.at.slice(0, 10) >= f.from) && (!f.to || a.at.slice(0, 10) <= f.to))
    .slice(-limit)
    .reverse();
}
export function auditDiff(a: AuditEntry): { key: string; before: any; after: any }[] {
  if (!a.before && !a.after) return [];
  const b = (a.before ?? {}) as Record<string, any>;
  const c = (a.after ?? {}) as Record<string, any>;
  if (typeof b !== "object" || typeof c !== "object") return [{ key: "value", before: b, after: c }];
  return Array.from(new Set([...Object.keys(b), ...Object.keys(c)]))
    .filter((k) => JSON.stringify(b[k]) !== JSON.stringify(c[k]))
    .map((k) => ({ key: k, before: b[k], after: c[k] }));
}
export function exportAudit(user: User, f: AuditFilter) {
  assertCan(user, "export", "audit", "export");
  const rows = searchAudit(user, f, 100000);
  audit(user.id, "audit.export", "audit", "*", { detail: `${rows.length} rows` });
  return toCsv([
    ["id", "at", "actor", "action", "entityType", "entityId", "result", "detail", "changes"],
    ...rows.map((a) => [a.id, a.at, a.actorId, a.action, a.entityType, a.entityId, a.result, a.detail ?? "", auditDiff(a).map((d) => `${d.key}: ${JSON.stringify(d.before)} → ${JSON.stringify(d.after)}`).join("; ")]),
  ]);
}

// ======================================================================= settings (BR-16-03)
export type SettingsPatch = Partial<Omit<Settings, "id" | "priorityMatrix" | "releaseGate">>;
export function updateSettings(actor: User, patch: SettingsPatch) {
  assertCan(actor, "admin.settings", "settings", "settings");
  const s = getSettings();
  const pos = (n: any, name: string, min = 0) => {
    if (n !== undefined && (typeof n !== "number" || isNaN(n) || n < min)) fail(`قيمة غير صالحة: ${name}`, `Invalid value: ${name}`);
  };
  pos(patch.reopenWindowDays, "reopenWindowDays");
  pos(patch.maxReopens, "maxReopens");
  pos(patch.autoCloseResolvedDays, "autoCloseResolvedDays", 1);
  pos(patch.attachmentMaxMb, "attachmentMaxMb", 1);
  pos(patch.retentionYears, "retentionYears", 1);
  pos(patch.custodyReminderHours, "custodyReminderHours", 1);
  pos(patch.integrationMaxRetries, "integrationMaxRetries", 1);
  if (patch.calendar && !["gregory", "islamic-umalqura"].includes(patch.calendar)) fail("تقويم غير مدعوم", "Unsupported calendar");
  if (patch.attachmentAllowedExt?.some((e) => ["exe", "bat", "cmd", "ps1", "vbs", "js", "msi", "scr", "dll", "sh"].includes(e)))
    fail("لا يمكن السماح بامتدادات تنفيذية", "Executable extensions cannot be allowed");
  if (patch.businessHours) {
    const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!hm.test(patch.businessHours.start) || !hm.test(patch.businessHours.end) || patch.businessHours.start >= patch.businessHours.end) fail("ساعات العمل غير صالحة", "Invalid business hours");
    if (!patch.businessHours.workDays.length) fail("حدد أيام العمل", "Select working days");
  }
  if (patch.otp) for (const [k, v] of Object.entries(patch.otp)) pos(v, `otp.${k}`, 1);
  const before: Record<string, any> = {};
  const after: Record<string, any> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (JSON.stringify((s as any)[k]) === JSON.stringify(v)) continue;
    before[k] = (s as any)[k];
    after[k] = v;
    (s as any)[k] = v;
  }
  if (Object.keys(after).length) audit(actor.id, "admin.settings.update", "settings", "settings", { before, after });
  persist();
  return s;
}

/** Retention job: flags closed records older than retentionYears for archiving review. Never deletes. */
export interface RetentionFlag { id: string; entityType: string; entityId: string; closedAt: string; flaggedAt: string; status: "pending_archive" | "archived" | "kept" }
export const retentionFlags = () => col<RetentionFlag>("retentionFlags");
export function runRetention() {
  const years = getSettings().retentionYears;
  const cutoff = addDays(nowIso(), -Math.round(years * 365.25));
  let n = 0;
  const flag = (entityType: string, entityId: string, closedAt: string) => {
    const id = `${entityType}:${entityId}`;
    if (retentionFlags().some((f) => f.id === id)) return;
    retentionFlags().push({ id, entityType, entityId, closedAt, flaggedAt: nowIso(), status: "pending_archive" });
    n++;
  };
  for (const t of tickets()) if (t.closedAt && ["Closed", "Rejected", "Cancelled"].includes(t.status) && t.closedAt < cutoff) flag("ticket", t.id, t.closedAt);
  for (const a of col<AuditEntry>("audit")) if (a.at < cutoff) flag("audit", a.id, a.at);
  if (n) audit("system", "retention.flag", "system", "retention", { detail: `${n} records flagged for archiving (cutoff ${cutoff.slice(0, 10)})` });
  persist();
  return n;
}
registerJob("admin.retention", runRetention);
export function decideRetention(actor: User, id: string, status: "archived" | "kept") {
  assertCan(actor, "admin.settings", "retention", id);
  const f = retentionFlags().find((x) => x.id === id) ?? fail("السجل غير موجود", "Not found");
  const before = { status: f.status };
  f.status = status; // archive = marked for cold storage; record data is preserved
  audit(actor.id, "retention.decide", f.entityType, f.entityId, { before, after: { status } });
  persist();
}

// ======================================================================= release gate (BR-16-04, flow 32)
export interface ReleaseTest { id: string; kind: "security" | "recovery"; passed: boolean; notes: string; details?: any; byId: string; at: string }
export interface Release {
  id: string; version: string; rollbackPlan: string; status: "staging" | "approved" | "deployed" | "confirmed" | "rolled_back";
  createdById: string; createdAt: string; approvedById?: string; approvedAt?: string; deployedAt?: string; closedAt?: string; outcomeNote?: string;
}
export const releaseTests = () => col<ReleaseTest>("releaseTests");
export const releases = () => col<Release>("releases");

export function recordReleaseTest(actor: User, kind: "security" | "recovery", passed: boolean, notes: string, details?: any) {
  assertCan(actor, "admin.release", "release", kind);
  if (!notes?.trim()) fail("ملاحظات الاختبار مطلوبة", "Test notes are required");
  const s = getSettings();
  const before = { ...s.releaseGate };
  const rt: ReleaseTest = { id: nextId("RTEST"), kind, passed, notes: notes.trim(), details, byId: actor.id, at: nowIso() };
  releaseTests().push(rt);
  s.releaseGate = { ...s.releaseGate, [kind === "security" ? "securityTestPassed" : "recoveryTestPassed"]: passed };
  if (!passed) {
    // any failed retest revokes a pending approval: must be fixed & retested
    s.releaseGate.approvedById = undefined;
    s.releaseGate.approvedAt = undefined;
    for (const r of releases()) if (r.status === "approved") r.status = "staging";
  }
  audit(actor.id, `release.test.${kind}`, "release", rt.id, { before, after: s.releaseGate, result: "ok", detail: passed ? "passed" : "failed" });
  persist();
  return rt;
}

/** Automated security checks (complements the manual penetration test evidence). Read-only. */
export function runSecurityChecks(actor: User) {
  assertCan(actor, "admin.release", "release", "security");
  const req = users().find((u) => u.roles.length === 1 && u.roles[0] === "requester" && u.status === "active");
  const aud = users().find((u) => u.roles.includes("auditor"));
  const foreign = req && tickets().find((t: Ticket) => t.requesterId !== req.id && t.beneficiaryId !== req.id);
  const checks = [
    { name: "Requester cannot view another employee's ticket", ok: !req || !foreign || !canView(req, foreign) },
    { name: "Requester has no admin / assign permissions", ok: !req || (!can(req, "ticket.assign") && !can(req, "admin.settings")) },
    { name: "Auditor is read-only", ok: !aud || (!can(aud, "ticket.assign") && !can(aud, "ticket.create") && can(aud, "audit.view")) },
    { name: "Malware scanner blocks EICAR", ok: !scan(Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")).clean },
    { name: "Malware scanner blocks executables", ok: !scan(Buffer.from([0x4d, 0x5a, 0x90, 0x00])).clean },
    { name: "No executable attachment types allowed", ok: !getSettings().attachmentAllowedExt.some((e) => ["exe", "bat", "ps1", "js", "msi", "dll"].includes(e)) },
    { name: "Integration keys stored as SHA-256 hashes only", ok: col<any>("integrationClients").every((c) => /^[a-f0-9]{64}$/.test(c.keyHash) && !("apiKey" in c) && !("key" in c)) },
    { name: "Audit trail is active", ok: col("audit").length > 0 },
  ];
  return { passed: checks.every((c) => c.ok), checks };
}

/** Real recovery drill: export snapshot → parse/restore into an isolated in-memory copy → compare record counts. */
export function recoveryDrill(actor: User) {
  assertCan(actor, "admin.release", "release", "recovery");
  const snapshot = exportSnapshot();
  const live = db();
  let restored: DbShape | undefined;
  let error: string | undefined;
  try {
    restored = JSON.parse(snapshot) as DbShape;
    if (!restored.collections || !restored.counters) throw new Error("invalid snapshot structure");
  } catch (e: any) {
    error = e?.message;
  }
  const names = Array.from(new Set([...Object.keys(live.collections), ...Object.keys(restored?.collections ?? {})])).sort();
  const counts = names.map((n) => ({ name: n, live: live.collections[n]?.length ?? 0, restored: restored?.collections[n]?.length ?? 0 }));
  const countersOk = !!restored && JSON.stringify(restored.counters) === JSON.stringify(live.counters);
  const passed = !error && countersOk && counts.every((c) => c.live === c.restored);
  return { passed, bytes: snapshot.length, counts, countersOk, error };
}

export function createRelease(actor: User, version: string, rollbackPlan: string) {
  assertCan(actor, "admin.release", "release", "new");
  if (!version?.trim()) fail("رقم الإصدار مطلوب", "Version is required");
  if (!rollbackPlan?.trim()) fail("خطة التراجع مطلوبة", "A rollback plan is required");
  if (releases().some((r) => ["staging", "approved", "deployed"].includes(r.status))) fail("يوجد إصدار قيد التنفيذ", "Another release is in progress");
  const r: Release = { id: nextId("REL"), version: version.trim(), rollbackPlan: rollbackPlan.trim(), status: "staging", createdById: actor.id, createdAt: nowIso() };
  releases().push(r);
  // new candidate → tests must be re-run against it
  const s = getSettings();
  s.releaseGate = { securityTestPassed: false, recoveryTestPassed: false };
  audit(actor.id, "release.create", "release", r.id, { after: r });
  persist();
  return r;
}

export function approveRelease(actor: User, id: string, notes: string) {
  assertCan(actor, "admin.release", "release", id);
  const r = releases().find((x) => x.id === id) ?? fail("الإصدار غير موجود", "Release not found");
  const g = getSettings().releaseGate;
  if (r.status !== "staging") fail("الإصدار ليس في مرحلة الاختبار", "Release is not in staging");
  if (!g.securityTestPassed || !g.recoveryTestPassed) {
    audit(actor.id, "release.approve", "release", id, { result: "denied", detail: `security=${g.securityTestPassed} recovery=${g.recoveryTestPassed}` });
    fail("لا يمكن اعتماد الإصدار قبل نجاح اختباري الأمن والاستعادة", "Release approval is blocked until both the security and recovery tests pass");
  }
  r.status = "approved";
  r.approvedById = actor.id;
  r.approvedAt = nowIso();
  const s = getSettings();
  s.releaseGate = { ...g, approvedById: actor.id, approvedAt: r.approvedAt, notes };
  audit(actor.id, "release.approve", "release", id, { before: { status: "staging" }, after: { status: "approved", notes } });
  persist();
  return r;
}

export function advanceRelease(actor: User, id: string, to: "deployed" | "confirmed" | "rolled_back", note: string) {
  assertCan(actor, "admin.release", "release", id);
  const r = releases().find((x) => x.id === id) ?? fail("الإصدار غير موجود", "Release not found");
  const allowed: Record<string, string[]> = { approved: ["deployed"], deployed: ["confirmed", "rolled_back"] };
  if (!allowed[r.status]?.includes(to)) fail("انتقال غير مسموح", "Transition not allowed");
  if (to === "rolled_back" && !note?.trim()) fail("سبب التراجع مطلوب", "A rollback reason is required");
  const before = { status: r.status };
  r.status = to;
  if (to === "deployed") r.deployedAt = nowIso();
  else {
    r.closedAt = nowIso();
    r.outcomeNote = note;
  }
  audit(actor.id, `release.${to}`, "release", id, { before, after: { status: to, note } });
  persist();
  return r;
}

// ======================================================================= data (admin only)
export function resetDemoData(actor: User, confirm: string) {
  assertCan(actor, "admin.data", "system", "data");
  if (confirm !== "RESET") fail("اكتب RESET للتأكيد", "Type RESET to confirm");
  resetDb();
  audit(actor.id, "admin.data.reset", "system", "data");
}
export function restoreSnapshot(actor: User, json: string, confirm: string) {
  assertCan(actor, "admin.data", "system", "data");
  if (confirm !== "RESTORE") fail("اكتب RESTORE للتأكيد", "Type RESTORE to confirm");
  try {
    const p = JSON.parse(json);
    if (!p?.collections?.users?.length || !p?.collections?.settings?.length) throw new Error("x");
  } catch {
    fail("ملف النسخة غير صالح", "Invalid snapshot file");
  }
  importSnapshot(json);
  audit(actor.id, "admin.data.restore", "system", "data", { detail: `${json.length} bytes` });
}
export function snapshotFor(actor: User) {
  assertCan(actor, "admin.data", "system", "data");
  audit(actor.id, "admin.data.snapshot", "system", "data");
  return exportSnapshot();
}

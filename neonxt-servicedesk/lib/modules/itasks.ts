/**
 * Module 12 – IT tasks & workload.
 * BR-12-01 internal work, projects and recurring tasks (one record per cycle, flow 23)
 * BR-12-02 actual effort, evidence, appointments, dependent tasks; closing blocked when requirements are incomplete
 * BR-12-03 workload by record type without double counting or waiting time (flow 24)
 * Also hosts the generic task actions used by every module's task detail page (start/complete with module guards).
 */
import { col, find, nextId, persist } from "../db";
import { addDays, nowIso, nowMs } from "../clock";
import { audit } from "../audit";
import { assertCan, can, hasRole } from "../rbac";
import { fail } from "../errors";
import { emit, registerJob, runGuards, addGuard } from "../hooks";
import { registerDataset } from "../registry";
import { getUser, isTeamMember, users } from "../directory";
import { canWorkTask, completeTask, createTask, startTask, tasks } from "./tasks";
import { getTicket, canView } from "./tickets";
import { registerDemo } from "../seed/demo";
import type { Task, User, Worklog } from "../types";

export const worklogs = () => col<Worklog>("worklogs");
export const recurringTemplates = () => col<RecurringTemplate>("recurringTemplates");

export interface RecurringTemplate {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
  frequency: "daily" | "weekly" | "monthly";
  dayOfWeek: number; // 0 = Sunday (weekly)
  dayOfMonth: number; // 1..28 (monthly)
  teamId?: string;
  assigneeId?: string;
  checklist: string[];
  evidenceRequired: boolean;
  active: boolean;
  createdById: string;
  createdAt: string;
  updatedAt?: string;
  lastRunAt?: string;
  lastCycleKey?: string;
}

const OPEN = (t: Task) => !["Done", "Cancelled"].includes(t.status);
const KSA_MS = 3 * 3600_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// ---------------------------------------------------------------- visibility
export function canViewTask(user: User, t: Task): boolean {
  if (canWorkTask(user, t) || can(user, "ticket.view.all") || can(user, "itask.manage") || t.createdById === user.id) return true;
  const tk = t.ticketId ? getTicket(t.ticketId) : undefined;
  return !!tk && canView(user, tk);
}
export function getTask(id: string) {
  return find<Task>("tasks", id);
}

// ---------------------------------------------------------------- generic task actions (all modules)
/** Start a task and let modules react (e.g. HR revokes licenses when the revoke task starts). */
export function startWorkTask(actor: User, id: string) {
  startTask(actor, id);
  const t = getTask(id)!;
  emit("task.started", { task: t, actorId: actor.id });
  return t;
}
/** Complete a task after module guards (HR wipe approval, worklog requirement, project children…). */
export function completeWorkTask(actor: User, id: string, evidence?: string, checklistDone?: boolean[]) {
  const t = getTask(id) ?? fail("المهمة غير موجودة", "Task not found");
  runGuards("task.complete", { task: t, actor, evidence });
  completeTask(actor, id, evidence, checklistDone);
  return t;
}
export function setAppointment(actor: User, id: string, at: string) {
  const t = getTask(id) ?? fail("المهمة غير موجودة", "Task not found");
  if (!canWorkTask(actor, t)) fail("ليست لديك صلاحية على هذه المهمة", "Not authorized for this task");
  if (!at || isNaN(new Date(at).getTime())) fail("موعد غير صالح", "Invalid appointment time");
  const before = { appointmentAt: t.meta?.appointmentAt };
  t.meta = { ...(t.meta ?? {}), appointmentAt: new Date(at).toISOString() };
  persist();
  audit(actor.id, "task.appointment", "task", t.id, { before, after: { appointmentAt: t.meta.appointmentAt } });
}

// Internal/recurring/project tasks need recorded actual effort before closing (BR-12-02); projects need all children closed.
addGuard("task.complete", "itasks.requirements", ({ task }: { task: Task }) => {
  if (["internal", "recurring"].includes(task.kind) && task.meta?.requireWorklog !== false && !worklogs().some((w) => w.taskId === task.id))
    fail("سجّل الجهد الفعلي قبل إغلاق المهمة", "Record the actual effort (worklog) before closing this task");
  if (task.kind === "project") {
    const open = tasks().filter((c) => c.parentTaskId === task.id && OPEN(c));
    if (open.length) fail(`لا يمكن إغلاق المشروع قبل إكمال مهامه (${open.length} مفتوحة)`, `Cannot close the project before its tasks are complete (${open.length} open)`);
  }
});

// ---------------------------------------------------------------- internal tasks & projects (BR-12-01/02)
export interface InternalTaskInput {
  title: string;
  description?: string;
  teamId?: string;
  assigneeId?: string;
  dueAt?: string;
  appointmentAt?: string;
  checklist?: string[];
  evidenceRequired?: boolean;
  dependsOn?: string[];
  projectId?: string;
}
export function createInternalTask(actor: User, input: InternalTaskInput): Task {
  assertCan(actor, "itask.manage", "task", "new");
  if (!input.title?.trim()) fail("عنوان المهمة إلزامي", "Task title is required");
  if (input.assigneeId) {
    const a = getUser(input.assigneeId);
    if (!a || a.status !== "active" || !can(a, "task.work")) fail("المسند إليه غير مخول بتنفيذ المهام", "Assignee is not authorized to work tasks");
    if (input.teamId && !isTeamMember(a.id, input.teamId)) fail("الموظف ليس ضمن فريق المهمة", "Assignee is not a member of the task team");
  }
  if (input.projectId) {
    const p = getTask(input.projectId);
    if (!p || p.kind !== "project") fail("المشروع غير موجود", "Project not found");
    if (!OPEN(p)) fail("المشروع مغلق", "Project is closed");
  }
  for (const d of input.dependsOn ?? []) if (!getTask(d)) fail(`المهمة السابقة ${d} غير موجودة`, `Dependency ${d} not found`);
  return createTask(actor.id, {
    title: input.title.trim(), description: input.description, kind: "internal", teamId: input.teamId || undefined, assigneeId: input.assigneeId || undefined,
    dueAt: input.dueAt ? new Date(input.dueAt).toISOString() : undefined, parentTaskId: input.projectId || undefined,
    dependsOn: input.dependsOn ?? [], checklist: (input.checklist ?? []).filter(Boolean).map((text) => ({ text, done: false })),
    evidenceRequired: !!input.evidenceRequired,
    meta: input.appointmentAt ? { appointmentAt: new Date(input.appointmentAt).toISOString() } : undefined,
  });
}

export function createProject(actor: User, input: { title: string; description?: string; ownerId: string; teamId?: string; startDate: string; endDate: string }): Task {
  assertCan(actor, "itask.manage", "task", "new");
  if (!input.title?.trim()) fail("اسم المشروع إلزامي", "Project name is required");
  if (!getUser(input.ownerId)) fail("مالك المشروع غير موجود", "Project owner not found");
  if (!input.startDate || !input.endDate || input.endDate < input.startDate) fail("تواريخ المشروع غير صحيحة", "Invalid project dates");
  const p = createTask(actor.id, {
    id: nextId("PRJ", 4), title: input.title.trim(), description: input.description, kind: "project", teamId: input.teamId || undefined, assigneeId: input.ownerId,
    meta: { ownerId: input.ownerId, startDate: input.startDate, endDate: input.endDate },
  });
  p.status = "InProgress";
  persist();
  return p;
}
export const projects = () => tasks().filter((t) => t.kind === "project");
export function projectChildren(id: string) {
  return tasks().filter((t) => t.parentTaskId === id);
}
export function projectProgress(id: string) {
  const kids = projectChildren(id).filter((t) => t.status !== "Cancelled");
  if (!kids.length) return getTask(id)?.status === "Done" ? 100 : 0;
  return Math.round((kids.filter((t) => t.status === "Done").length / kids.length) * 100);
}

// ---------------------------------------------------------------- recurring (BR-12-01, flow 23)
export function cycleInfo(tpl: Pick<RecurringTemplate, "frequency" | "dayOfWeek" | "dayOfMonth">, atMs = nowMs()) {
  const local = atMs + KSA_MS;
  const d = new Date(local);
  const dueAt = (dayStartLocalMs: number) => new Date(dayStartLocalMs - KSA_MS + 17 * 3600_000).toISOString(); // 17:00 KSA
  const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (tpl.frequency === "daily") return { key: `D${ymd(dayStart)}`, dueAt: dueAt(dayStart) };
  if (tpl.frequency === "weekly") {
    const weekStart = dayStart - d.getUTCDay() * 86400_000; // Sunday-based week (KSA work week)
    return { key: `W${ymd(weekStart)}`, dueAt: dueAt(weekStart + (tpl.dayOfWeek ?? 0) * 86400_000) };
  }
  const monthStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return { key: `M${ymd(monthStart).slice(0, 7)}`, dueAt: dueAt(monthStart + (Math.min(28, Math.max(1, tpl.dayOfMonth ?? 1)) - 1) * 86400_000) };
}

export function saveRecurringTemplate(actor: User, input: Partial<RecurringTemplate> & { titleEn: string; frequency: RecurringTemplate["frequency"]; checklist: string[] }) {
  assertCan(actor, "itask.manage", "recurringTemplate", input.id ?? "new");
  if (!input.titleEn?.trim()) fail("العنوان إلزامي", "Title is required");
  if (!["daily", "weekly", "monthly"].includes(input.frequency)) fail("جدول غير صالح", "Invalid schedule");
  const checklist = (input.checklist ?? []).map((s) => s.trim()).filter(Boolean);
  if (!checklist.length) fail("قائمة التحقق إلزامية للمهام الدورية", "A checklist is required for recurring tasks");
  if (input.assigneeId && input.teamId && !isTeamMember(input.assigneeId, input.teamId)) fail("الموظف ليس ضمن الفريق", "Assignee is not a team member");
  const data = {
    titleAr: input.titleAr?.trim() || input.titleEn.trim(), titleEn: input.titleEn.trim(), descriptionAr: input.descriptionAr, descriptionEn: input.descriptionEn,
    frequency: input.frequency, dayOfWeek: Math.min(6, Math.max(0, Number(input.dayOfWeek ?? 0))), dayOfMonth: Math.min(28, Math.max(1, Number(input.dayOfMonth ?? 1))),
    teamId: input.teamId || undefined, assigneeId: input.assigneeId || undefined, checklist, evidenceRequired: input.evidenceRequired ?? true, updatedAt: nowIso(),
  };
  const existing = input.id ? find<RecurringTemplate>("recurringTemplates", input.id) : undefined;
  if (existing) {
    const before = { ...existing };
    Object.assign(existing, data);
    persist();
    audit(actor.id, "recurring.update", "recurringTemplate", existing.id, { before, after: existing });
    return existing;
  }
  const r: RecurringTemplate = { id: nextId("RT", 4), ...data, active: true, createdById: actor.id, createdAt: nowIso() };
  recurringTemplates().push(r);
  persist();
  audit(actor.id, "recurring.create", "recurringTemplate", r.id, { after: r });
  return r;
}
export function setRecurringActive(actor: User, id: string, active: boolean) {
  assertCan(actor, "itask.manage", "recurringTemplate", id);
  const r = find<RecurringTemplate>("recurringTemplates", id) ?? fail("القالب غير موجود", "Template not found");
  const before = { active: r.active };
  r.active = active;
  persist();
  audit(actor.id, active ? "recurring.resume" : "recurring.pause", "recurringTemplate", id, { before, after: { active } });
}

/** Scheduled run: ONE task per template per cycle (idempotent by recurringTemplateId + cycleKey). */
export function runRecurring(actorId = "system") {
  const created: Task[] = [];
  const kept: Task[] = [];
  for (const r of recurringTemplates()) {
    if (!r.active) continue;
    const c = cycleInfo(r);
    const existing = tasks().find((t) => t.recurringTemplateId === r.id && t.cycleKey === c.key);
    if (existing) {
      kept.push(existing);
      continue;
    }
    const t = createTask(actorId, {
      title: `${r.titleEn} (${c.key})`, description: r.titleAr, kind: "recurring", teamId: r.teamId, assigneeId: r.assigneeId,
      dueAt: c.dueAt, checklist: r.checklist.map((text) => ({ text, done: false })), evidenceRequired: r.evidenceRequired,
      recurringTemplateId: r.id, cycleKey: c.key,
    });
    r.lastRunAt = nowIso();
    r.lastCycleKey = c.key;
    created.push(t);
  }
  persist();
  return { created, kept };
}
export function runRecurringNow(actor: User) {
  assertCan(actor, "itask.manage", "recurringTemplate", "run");
  const res = runRecurring(actor.id);
  audit(actor.id, "recurring.run", "recurringTemplate", "*", { detail: `created ${res.created.length}, kept ${res.kept.length}` });
  return res;
}
registerJob("itasks.recurring", () => runRecurring("system"));

// ---------------------------------------------------------------- worklogs (BR-12-02/03, flow 24)
export function classifyRecord(task?: Task, ticketId?: string, fallback?: Worklog["recordType"]): Worklog["recordType"] {
  if (task) {
    if (task.kind === "project" || (task.parentTaskId && getTask(task.parentTaskId)?.kind === "project")) return "project";
    if (task.ticketId) return "ticket";
    return "task";
  }
  if (ticketId) return "ticket";
  return fallback === "meeting" ? "meeting" : "other";
}
const endMs = (w: Pick<Worklog, "startedAt" | "minutes">) => new Date(w.startedAt).getTime() + w.minutes * 60000;

export function logWork(actor: User, input: { taskId?: string; ticketId?: string; minutes: number; startedAt?: string; note: string; evidence?: string; recordType?: Worklog["recordType"] }): Worklog {
  assertCan(actor, "worklog.create", "worklog", input.taskId ?? input.ticketId ?? "new");
  const minutes = Number(input.minutes);
  if (!Number.isFinite(minutes) || minutes <= 0 || !Number.isInteger(minutes)) fail("الدقائق يجب أن تكون عددًا صحيحًا موجبًا", "Minutes must be a positive whole number");
  if (minutes > 720) fail("لا يمكن تسجيل أكثر من 12 ساعة في قيد واحد", "A single entry cannot exceed 12 hours");
  const startedAt = input.startedAt ? new Date(input.startedAt) : new Date(nowMs() - minutes * 60000);
  if (isNaN(startedAt.getTime())) fail("وقت البدء غير صالح", "Invalid start time");
  if (startedAt.getTime() + minutes * 60000 > nowMs() + 60000) fail("لا يمكن تسجيل جهد في المستقبل", "Effort cannot be logged in the future");
  let task: Task | undefined;
  let ticketId = input.ticketId || undefined;
  if (input.taskId) {
    task = getTask(input.taskId) ?? fail("المهمة غير موجودة", "Task not found");
    if (!canWorkTask(actor, task)) fail("ليست لديك صلاحية على هذه المهمة", "Not authorized for this task");
    if (task.status === "Blocked") fail("المهمة بانتظار مهام سابقة؛ وقت الانتظار لا يُحتسب جهدًا", "Task is waiting on dependencies; waiting time is not effort");
    if (task.status === "Cancelled") fail("المهمة ملغاة", "Task is cancelled");
    ticketId = task.ticketId ?? ticketId;
  } else if (ticketId) {
    const tk = getTicket(ticketId) ?? fail("التذكرة غير موجودة", "Ticket not found");
    if (!canView(actor, tk) || !can(actor, "ticket.work")) fail("ليست لديك صلاحية على هذه التذكرة", "Not authorized for this ticket");
  }
  if (!input.note?.trim()) fail("وصف العمل المنجز إلزامي", "A work note is required");
  const start = startedAt.toISOString();
  const mine = worklogs().filter((w) => w.userId === actor.id);
  if (mine.some((w) => w.startedAt === start && (w.taskId ?? "") === (task?.id ?? "") && (w.ticketId ?? "") === (ticketId ?? "")))
    fail("قيد مكرر لنفس المهمة ووقت البدء", "Duplicate entry for the same task and start time");
  const s = startedAt.getTime(), e = s + minutes * 60000;
  if (mine.some((w) => new Date(w.startedAt).getTime() < e && endMs(w) > s)) fail("الوقت يتداخل مع قيد جهد سابق لك (لا يُحتسب الجهد مرتين)", "Time overlaps one of your existing entries (effort cannot be counted twice)");
  const w: Worklog = {
    id: nextId("WL", 6), userId: actor.id, taskId: task?.id, ticketId, minutes, startedAt: start, note: input.note.trim(),
    evidence: input.evidence?.trim() || undefined, recordType: classifyRecord(task, ticketId, input.recordType), createdAt: nowIso(),
  };
  worklogs().push(w);
  if (task && w.evidence && !task.evidence) task.evidence = w.evidence;
  persist();
  audit(actor.id, "worklog.create", "worklog", w.id, { after: w });
  return w;
}

export function visibleWorklogs(user: User) {
  if (hasRole(user, "admin", "manager", "auditor")) return worklogs();
  return worklogs().filter((w) => w.userId === user.id);
}
/** Unique effort on a parent request: its own entries + its tasks' entries, each entry counted once. */
export function ticketEffort(ticketId: string) {
  const ids = new Set<string>();
  let total = 0;
  for (const w of worklogs()) {
    const viaTask = w.taskId ? getTask(w.taskId)?.ticketId === ticketId : false;
    if ((w.ticketId === ticketId || viaTask) && !ids.has(w.id)) {
      ids.add(w.id);
      total += w.minutes;
    }
  }
  return total;
}
export function taskEffort(taskId: string) {
  return worklogs().filter((w) => w.taskId === taskId).reduce((s, w) => s + w.minutes, 0);
}

export interface WorkloadFilter { from?: string; to?: string; teamId?: string; userId?: string; recordType?: string }
export function workloadReport(viewer: User, f: WorkloadFilter = {}) {
  const from = f.from ? new Date(f.from).getTime() : -Infinity;
  const to = f.to ? new Date(f.to).getTime() + (f.to.length <= 10 ? 86400_000 : 0) : Infinity;
  const entries = visibleWorklogs(viewer).filter((w) => {
    const s = new Date(w.startedAt).getTime();
    return s >= from && s < to && (!f.userId || w.userId === f.userId) && (!f.recordType || w.recordType === f.recordType) && (!f.teamId || isTeamMember(w.userId, f.teamId));
  });
  const seen = new Set<string>();
  const unique = entries.filter((w) => (seen.has(w.id) ? false : (seen.add(w.id), true)));
  const types: Worklog["recordType"][] = ["ticket", "task", "project", "meeting", "other"];
  const byUser = new Map<string, Record<string, number>>();
  for (const w of unique) {
    const r = byUser.get(w.userId) ?? Object.fromEntries([...types, "total"].map((k) => [k, 0]));
    r[w.recordType] += w.minutes;
    r.total += w.minutes;
    byUser.set(w.userId, r);
  }
  const rows = Array.from(byUser.entries()).map(([userId, r]) => ({ userId, teamId: getUser(userId)?.teamIds[0], ...r })) as ({ userId: string; teamId?: string; total: number } & Record<string, any>)[];
  const byType = Object.fromEntries(types.map((k) => [k, unique.filter((w) => w.recordType === k).reduce((s, w) => s + w.minutes, 0)]));
  const byTeam: Record<string, number> = {};
  for (const w of unique) for (const tid of getUser(w.userId)?.teamIds ?? ["—"]) byTeam[tid] = (byTeam[tid] ?? 0) + w.minutes;
  return { entries: unique, rows: rows.sort((a, b) => b.total - a.total), byType, byTeam, total: unique.reduce((s, w) => s + w.minutes, 0) };
}

// ---------------------------------------------------------------- task lists
export function myTasks(user: User) {
  return tasks().filter((t) => t.assigneeId === user.id && OPEN(t));
}
export function teamTasks(user: User) {
  const all = hasRole(user, "admin") || user.approverGroups.includes("it_manager");
  return tasks().filter((t) => OPEN(t) && t.kind !== "project" && (all || (!!t.teamId && isTeamMember(user.id, t.teamId))));
}
export function internalTasks() {
  return tasks().filter((t) => ["internal", "recurring", "project"].includes(t.kind));
}
export function workers() {
  return users().filter((u) => u.status === "active" && can(u, "task.work"));
}

// ---------------------------------------------------------------- datasets
registerDataset({
  key: "worklogs", labelAr: "سجلات الجهد", labelEn: "Worklogs", permission: "reports.view.own",
  columns: [
    { key: "id", labelAr: "المعرف", labelEn: "ID", type: "string" },
    { key: "user", labelAr: "المختص", labelEn: "Specialist", type: "string" },
    { key: "team", labelAr: "الفريق", labelEn: "Team", type: "string" },
    { key: "recordType", labelAr: "نوع السجل", labelEn: "Record type", type: "string" },
    { key: "taskId", labelAr: "المهمة", labelEn: "Task", type: "string" },
    { key: "ticketId", labelAr: "الطلب", labelEn: "Request", type: "string" },
    { key: "minutes", labelAr: "الدقائق", labelEn: "Minutes", type: "number" },
    { key: "startedAt", labelAr: "البدء", labelEn: "Started", type: "date" },
  ],
  rows: (user) => visibleWorklogs(user).map((w) => ({
    id: w.id, user: getUser(w.userId)?.nameEn ?? w.userId, team: getUser(w.userId)?.teamIds[0] ?? "", recordType: w.recordType,
    taskId: w.taskId ?? "", ticketId: w.ticketId ?? "", minutes: w.minutes, startedAt: w.startedAt,
  })),
  link: (r) => (r.taskId ? `/tasks/${r.taskId}` : r.ticketId ? `/tickets/${r.ticketId}` : undefined),
});

// ---------------------------------------------------------------- demo
registerDemo("itasks", () => {
  const mgr = getUser("u-infmgr")!;
  createInternalTask(mgr, {
    title: "Replace UPS batteries – Riyadh server room", description: "استبدال بطاريات UPS", teamId: "TEAM-INF", assigneeId: "u-sp3",
    dueAt: addDays(nowIso(), 5), checklist: ["Schedule downtime window", "Replace batteries", "Run load test"], evidenceRequired: true, projectId: "PRJ-NET27",
  });
  runRecurring("system");
});

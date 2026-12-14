/**
 * Problem management (Module 07, flow 13): group related incidents, root-cause analysis,
 * workaround & known error, permanent fix (optionally via a linked change), corrective actions
 * (tasks with owner & due date) and effectiveness verification before closure (BR-07-01/02).
 */
import { col, find, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can } from "../rbac";
import { fail } from "../errors";
import { notify } from "../notify";
import { getUser, userName } from "../directory";
import { registerDataset } from "../registry";
import { registerAttachmentViewer } from "./attachments";
import type { Level, User } from "../types";
import { createTask, tasks } from "./tasks";
import { getTicket, logEvent } from "./tickets";
import { registerDemo } from "../seed/demo";

export type ProblemStatus = "Open" | "Investigating" | "KnownError" | "FixVerification" | "Closed";
export interface Problem {
  id: string;
  title: string;
  description: string;
  status: ProblemStatus;
  priority: Level;
  ownerId: string;
  teamId?: string;
  incidentIds: string[];
  changeIds: string[];
  kbIds: string[];
  ciIds: string[];
  rootCause?: string;
  workaround?: string;
  permanentFix?: string;
  knownError: boolean;
  fixVerified?: { at: string; byId: string; notes: string };
  verifications: { at: string; byId: string; effective: boolean; notes: string }[];
  history: { at: string; byId: string; action: string; note?: string }[];
  createdAt: string;
  createdById: string;
  updatedAt: string;
  closedAt?: string;
  closeNote?: string;
}

export const problems = () => col<Problem>("problems");
export const getProblem = (id?: string) => find<Problem>("problems", id);
const mustProblem = (id: string) => getProblem(id) ?? fail("المشكلة غير موجودة", "Problem not found");
export const canViewProblems = (u: User) => can(u, "problem.manage") || can(u, "ticket.view.all");
export const correctiveActions = (problemId: string) => tasks().filter((t) => t.problemId === problemId && t.kind === "corrective");

function log(p: Problem, actor: User, action: string, note?: string) {
  p.history.push({ at: nowIso(), byId: actor.id, action, note });
  p.updatedAt = nowIso();
}
function editable(actor: User, p: Problem) {
  assertCan(actor, "problem.manage", "problem", p.id);
  if (p.status === "Closed") fail("المشكلة مغلقة", "Problem is closed");
}

export function createProblem(actor: User, input: { title: string; description: string; priority?: Level; ownerId?: string; teamId?: string; incidentIds?: string[] }) {
  assertCan(actor, "problem.manage", "problem", "new");
  if (!input.title?.trim()) fail("عنوان المشكلة مطلوب", "Problem title is required");
  const owner = getUser(input.ownerId ?? actor.id);
  if (!owner || !can(owner, "problem.manage")) fail("مالك المشكلة يجب أن يكون مخولًا", "Problem owner must be authorized for problem management");
  const now = nowIso();
  const p: Problem = {
    id: nextId("PRB"), title: input.title.trim(), description: input.description?.trim() ?? "", status: "Open", priority: input.priority ?? "Medium",
    ownerId: owner.id, teamId: input.teamId, incidentIds: [], changeIds: [], kbIds: [], ciIds: [], knownError: false, verifications: [], history: [],
    createdAt: now, createdById: actor.id, updatedAt: now,
  };
  problems().push(p);
  log(p, actor, "created");
  audit(actor.id, "problem.create", "problem", p.id, { after: { title: p.title } });
  for (const i of input.incidentIds ?? []) linkIncident(actor, p.id, i);
  persist();
  return p;
}

export function linkIncident(actor: User, id: string, incidentId: string) {
  const p = mustProblem(id);
  editable(actor, p);
  const inc = getTicket(incidentId);
  if (!inc || inc.kind !== "incident") fail("الحادث غير موجود", "Incident not found");
  if (p.incidentIds.includes(inc.id)) return p;
  p.incidentIds.push(inc.id);
  for (const c of inc.incident?.affectedCiIds ?? []) if (!p.ciIds.includes(c)) p.ciIds.push(c);
  if (!inc.links.some((l) => l.type === "problem" && l.id === p.id)) inc.links.push({ type: "problem", id: p.id });
  logEvent(inc.id, actor.id, "linked", { note: `problem:${p.id}` });
  log(p, actor, "incident.linked", inc.id);
  audit(actor.id, "problem.link_incident", "problem", p.id, { after: { incidentId: inc.id } });
  persist();
  return p;
}

export function linkChange(actor: User, id: string, changeId: string) {
  const p = mustProblem(id);
  editable(actor, p);
  const c = getTicket(changeId);
  if (!c || c.kind !== "change") fail("طلب التغيير غير موجود", "Change not found");
  if (!p.changeIds.includes(c.id)) p.changeIds.push(c.id);
  if (!c.links.some((l) => l.type === "problem" && l.id === p.id)) c.links.push({ type: "problem", id: p.id });
  log(p, actor, "change.linked", c.id);
  audit(actor.id, "problem.link_change", "problem", p.id, { after: { changeId: c.id } });
  persist();
}

export function linkKb(actor: User, id: string, articleId: string) {
  const p = mustProblem(id);
  editable(actor, p);
  if (!find("kbArticles", articleId)) fail("المقال غير موجود", "Article not found");
  if (!p.kbIds.includes(articleId)) p.kbIds.push(articleId);
  log(p, actor, "kb.linked", articleId);
  audit(actor.id, "problem.link_kb", "problem", p.id, { after: { articleId } });
  persist();
}

/** Investigation record: root cause, workaround, permanent fix and known-error flag. */
export function updateAnalysis(actor: User, id: string, input: { rootCause?: string; workaround?: string; permanentFix?: string; knownError?: boolean }) {
  const p = mustProblem(id);
  editable(actor, p);
  if (input.knownError && !(input.workaround ?? p.workaround)?.trim()) fail("الخطأ المعروف يتطلب حلًا مؤقتًا موثقًا", "A known error requires a documented workaround");
  if (input.knownError && !(input.rootCause ?? p.rootCause)?.trim()) fail("الخطأ المعروف يتطلب سببًا جذريًا", "A known error requires a root cause");
  const before = { rootCause: p.rootCause, workaround: p.workaround, permanentFix: p.permanentFix, knownError: p.knownError, status: p.status };
  if (input.rootCause !== undefined) p.rootCause = input.rootCause.trim() || undefined;
  if (input.workaround !== undefined) p.workaround = input.workaround.trim() || undefined;
  if (input.permanentFix !== undefined) p.permanentFix = input.permanentFix.trim() || undefined;
  if (input.knownError !== undefined) p.knownError = input.knownError;
  if (p.status === "Open" || p.status === "Investigating" || p.status === "KnownError") p.status = p.knownError ? "KnownError" : "Investigating";
  log(p, actor, "analysis.updated");
  audit(actor.id, "problem.analysis", "problem", p.id, { before, after: { rootCause: p.rootCause, workaround: p.workaround, permanentFix: p.permanentFix, knownError: p.knownError, status: p.status } });
  persist();
  return p;
}

/** BR-07-02: corrective action = task with owner and due date. */
export function addCorrectiveAction(actor: User, id: string, input: { title: string; assigneeId: string; dueAt: string; evidenceRequired?: boolean }) {
  const p = mustProblem(id);
  editable(actor, p);
  if (!input.title?.trim()) fail("عنوان الإجراء مطلوب", "Action title is required");
  const owner = getUser(input.assigneeId);
  if (!owner || owner.status !== "active" || !can(owner, "task.work")) fail("مالك الإجراء يجب أن يكون موظف تقنية نشط", "Action owner must be an active IT staff member");
  if (!input.dueAt || isNaN(new Date(input.dueAt).getTime())) fail("تاريخ الاستحقاق مطلوب", "A due date is required");
  if (new Date(input.dueAt).toISOString() < nowIso()) fail("تاريخ الاستحقاق في الماضي", "Due date is in the past");
  const t = createTask(actor.id, {
    title: input.title.trim(), kind: "corrective", problemId: p.id, assigneeId: owner.id, dueAt: new Date(input.dueAt).toISOString(),
    teamId: owner.teamIds?.[0], evidenceRequired: input.evidenceRequired ?? true, description: `Corrective action for ${p.id}`,
  });
  log(p, actor, "action.added", `${t.id} → ${owner.nameEn}`);
  audit(actor.id, "problem.action.add", "problem", p.id, { after: { taskId: t.id, assigneeId: owner.id, dueAt: t.dueAt } });
  persist();
  return t;
}

export function startVerification(actor: User, id: string) {
  const p = mustProblem(id);
  editable(actor, p);
  if (!p.rootCause) fail("يجب توثيق السبب الجذري أولاً", "Document the root cause first");
  if (!p.permanentFix) fail("يجب توثيق الحل الدائم أولاً", "Document the permanent fix first");
  const open = correctiveActions(p.id).filter((t) => !["Done", "Cancelled"].includes(t.status));
  if (open.length) fail(`لا يمكن التحقق قبل إكمال الإجراءات التصحيحية (${open.length} مفتوحة)`, `Cannot verify before corrective actions are complete (${open.length} open)`);
  const openChanges = p.changeIds.map((c) => getTicket(c)).filter((c) => c && !["Resolved", "Closed"].includes(c.status));
  if (openChanges.length) fail("يوجد طلب تغيير مرتبط لم يكتمل", "A linked change is not completed yet");
  p.status = "FixVerification";
  log(p, actor, "verification.started");
  audit(actor.id, "problem.verification.start", "problem", p.id, { after: { status: p.status } });
  persist();
}

/** Flow 13 "effective? no → back to RCA, yes → close". */
export function verifyFix(actor: User, id: string, effective: boolean, notes: string) {
  const p = mustProblem(id);
  editable(actor, p);
  if (p.status !== "FixVerification") fail("ابدأ التحقق من الحل الدائم أولاً", "Start permanent-fix verification first");
  if (!notes?.trim()) fail("ملاحظات التحقق مطلوبة", "Verification notes are required");
  p.verifications.push({ at: nowIso(), byId: actor.id, effective, notes: notes.trim() });
  if (effective) p.fixVerified = { at: nowIso(), byId: actor.id, notes: notes.trim() };
  else {
    p.fixVerified = undefined;
    p.status = p.knownError ? "KnownError" : "Investigating";
  }
  log(p, actor, effective ? "fix.verified" : "fix.ineffective", notes);
  audit(actor.id, "problem.verify", "problem", p.id, { after: { effective, notes, status: p.status } });
  persist();
}

export function closeProblem(actor: User, id: string, note: string) {
  const p = mustProblem(id);
  editable(actor, p);
  if (!p.fixVerified) fail("لا يمكن إغلاق المشكلة قبل التحقق من فعالية الحل", "The problem cannot be closed before the fix effectiveness is verified");
  const open = correctiveActions(p.id).filter((t) => !["Done", "Cancelled"].includes(t.status));
  if (open.length) fail("توجد إجراءات تصحيحية مفتوحة", "Corrective actions are still open");
  const before = { status: p.status };
  p.status = "Closed";
  p.closedAt = nowIso();
  p.closeNote = note;
  log(p, actor, "closed", note);
  audit(actor.id, "problem.close", "problem", p.id, { before, after: { status: "Closed", note } });
  notify([p.ownerId], "problem.closed", `Problem ${p.id} closed`, p.title, { link: `/problems/${p.id}` });
  persist();
}

export function setOwner(actor: User, id: string, ownerId: string) {
  const p = mustProblem(id);
  editable(actor, p);
  if (!can(actor, "problem.assign") && p.ownerId !== actor.id) fail("تغيير المالك متاح للمدير", "Only a manager can change the owner");
  const o = getUser(ownerId);
  if (!o || !can(o, "problem.manage")) fail("المالك غير مخول", "Owner not authorized");
  const before = { ownerId: p.ownerId };
  p.ownerId = o.id;
  log(p, actor, "owner", o.nameEn);
  audit(actor.id, "problem.owner", "problem", p.id, { before, after: { ownerId: o.id } });
  persist();
}

registerAttachmentViewer("problem", (u) => canViewProblems(u));

registerDataset({
  key: "itsm.problems", labelAr: "المشكلات", labelEn: "Problems", permission: "reports.view.own",
  columns: [
    { key: "id", labelAr: "الرقم", labelEn: "ID", type: "string" }, { key: "title", labelAr: "العنوان", labelEn: "Title", type: "string" },
    { key: "status", labelAr: "الحالة", labelEn: "Status", type: "string" }, { key: "priority", labelAr: "الأولوية", labelEn: "Priority", type: "string" },
    { key: "owner", labelAr: "المالك", labelEn: "Owner", type: "string" }, { key: "incidents", labelAr: "الحوادث المرتبطة", labelEn: "Linked incidents", type: "number" },
    { key: "knownError", labelAr: "خطأ معروف", labelEn: "Known error", type: "boolean" }, { key: "openActions", labelAr: "إجراءات مفتوحة", labelEn: "Open actions", type: "number" },
    { key: "fixVerified", labelAr: "تم التحقق من الحل", labelEn: "Fix verified", type: "boolean" }, { key: "createdAt", labelAr: "تاريخ الإنشاء", labelEn: "Created", type: "date" },
    { key: "closedAt", labelAr: "تاريخ الإغلاق", labelEn: "Closed", type: "date" },
  ],
  rows: (user) => (canViewProblems(user) ? problems().map((p) => ({
    id: p.id, title: p.title, status: p.status, priority: p.priority, owner: userName(p.ownerId, "en"), incidents: p.incidentIds.length, knownError: p.knownError,
    openActions: correctiveActions(p.id).filter((t) => !["Done", "Cancelled"].includes(t.status)).length, fixVerified: !!p.fixVerified, createdAt: p.createdAt, closedAt: p.closedAt ?? "",
  })) : []),
  link: (r) => `/problems/${r.id}`,
});

registerDemo("problems", () => {
  const u = (id: string) => getUser(id)!;
  const net = col<any>("tickets").filter((t) => t.kind === "incident" && (t.subject.includes("internet") || t.subject.includes("VPN")));
  const p = createProblem(u("u-infmgr"), { title: "Recurring branch network outages", description: "Repeated internet/VPN outages traced to the same firewall cluster.", priority: "High", ownerId: "u-sp3", teamId: "TEAM-INF", incidentIds: net.map((t) => t.id) });
  updateAnalysis(u("u-sp3"), p.id, { rootCause: "Firewall HA heartbeat flaps under high session load (firmware bug)", workaround: "Fail over to the secondary node and clear stale sessions", knownError: true });
  addCorrectiveAction(u("u-infmgr"), p.id, { title: "Upgrade firewall firmware to fixed release", assigneeId: "u-sp3", dueAt: new Date(Date.parse(nowIso()) + 7 * 86400000).toISOString() });
});


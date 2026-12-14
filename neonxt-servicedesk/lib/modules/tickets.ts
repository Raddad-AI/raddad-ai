/**
 * Ticket engine (Modules 01, 02, 05 + shared by 06/08/11/13/14):
 * portal submission, lifecycle state machine, assignment control, escalation, terminal-state
 * protection, optimistic concurrency, public vs internal notes, confirm/reopen, queues.
 */
import { col, find, nextId, persist } from "../db";
import { addDays, nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can, hasRole, isStaff } from "../rbac";
import { DomainError, fail } from "../errors";
import { emit, on, registerJob, runGuards } from "../hooks";
import { notify } from "../notify";
import { getTeam, getUser, isTeamMember, teamsManagedBy } from "../directory";
import { getSettings } from "../settings";
import type { Level, Priority, Ticket, TicketComment, TicketEvent, TicketKind, TicketStatus, User } from "../types";
import { NO_ASSIGN_STATUSES, TERMINAL_STATUSES } from "../types";
import { canUseTemplate, getTemplate, getVersion, type TemplateVersion } from "./catalog";
import { evaluateForm, allMatch } from "./forms";
import * as sla from "./sla";
import { matchRule, startApproval } from "./approvals";
import { createTask, recomputeBlocked, ticketTasks } from "./tasks";
import { runAutomation } from "./automation";

export const tickets = () => col<Ticket>("tickets");
export const comments = () => col<TicketComment>("ticketComments");
export const events = () => col<TicketEvent>("ticketEvents");

const PREFIX: Record<TicketKind, string> = { request: "REQ", incident: "INC", change: "CHG" };

export function getTicket(id: string) {
  return find<Ticket>("tickets", id);
}
export function mustTicket(id: string) {
  return getTicket(id) ?? fail("التذكرة غير موجودة", "Ticket not found");
}

export function logEvent(ticketId: string, actorId: string, type: string, extra: Partial<TicketEvent> = {}) {
  col<TicketEvent>("ticketEvents").push({ id: nextId("EVT", 7), ticketId, actorId, type, at: nowIso(), ...extra });
}

function touch(t: Ticket) {
  sla.tick(t);
  t.version += 1;
  t.updatedAt = nowIso();
}

/** Optimistic concurrency (BR-02-04): reject stale writes. */
export function expectVersion(t: Ticket, v: number | undefined) {
  if (v !== undefined && !isNaN(v) && v !== t.version)
    throw new DomainError(
      "تم تعديل هذا السجل من مستخدم آخر. حدّث الصفحة وأعد المحاولة.",
      "This record was changed by another user. Refresh and try again.",
      "CONFLICT",
    );
}

// ---------------------------------------------------------------- visibility
export function canView(user: User, t: Ticket): boolean {
  if (can(user, "ticket.view.all")) return true;
  if (t.requesterId === user.id || t.beneficiaryId === user.id) return true;
  if (can(user, "ticket.view.team")) {
    if (t.assigneeId === user.id) return true;
    if (t.teamId && isTeamMember(user.id, t.teamId)) return true;
    if (ticketTasks(t.id).some((k) => k.assigneeId === user.id || (k.teamId && isTeamMember(user.id, k.teamId)))) return true;
  }
  if (can(user, "approval.decide")) {
    const runs = col<any>("approvalRuns").filter((r) => r.ticketId === t.id);
    if (runs.some((r) => r.stageApprovers.includes(user.id) || r.decisions.some((d: any) => d.approverId === user.id))) return true;
  }
  return false;
}
export function visibleTickets(user: User) {
  return tickets().filter((t) => canView(user, t));
}
export function assertView(user: User, t: Ticket) {
  if (!canView(user, t)) {
    audit(user.id, "ticket.view", "ticket", t.id, { result: "denied" });
    fail("ليس لديك صلاحية على هذه التذكرة", "You are not authorized to view this ticket");
  }
}

/** Manager of the ticket's team (or admin / IT manager group) – BR-02-01. */
export function canAssign(user: User, t: Ticket) {
  if (!can(user, "ticket.assign")) return false;
  if (hasRole(user, "admin")) return true;
  if (user.approverGroups.includes("it_manager")) return true;
  return !!t.teamId && getTeam(t.teamId)?.managerId === user.id;
}
export function canWork(user: User, t: Ticket) {
  if (!can(user, "ticket.work")) return false;
  if (canAssign(user, t)) return true;
  return t.assigneeId === user.id;
}

// ---------------------------------------------------------------- creation
export interface CreateInput {
  templateId: string;
  form: Record<string, any>;
  subject?: string;
  description?: string;
  beneficiaryId?: string;
  impact?: Level;
  urgency?: Level;
  channel?: Ticket["channel"];
  extra?: Partial<Ticket>;
  skipAudienceCheck?: boolean;
}

export function createTicket(actor: User, input: CreateInput): Ticket {
  assertCan(actor, "ticket.create", "ticket", "new");
  const tpl = getTemplate(input.templateId) ?? fail("نوع الخدمة غير موجود", "Service type not found");
  if (!tpl.active || !tpl.currentVersion) fail("نوع الخدمة غير متاح حاليًا", "This service type is not available");
  if (!input.skipAudienceCheck && !canUseTemplate(actor, tpl)) {
    audit(actor.id, "ticket.create", "template", tpl.id, { result: "denied" });
    fail("هذه الخدمة غير متاحة لك", "You are not authorized for this service");
  }
  const ver = getVersion(tpl.id)!;
  // beneficiary: self by default; other only for authorized users (§01 edit table)
  let beneficiary = actor;
  if (input.beneficiaryId && input.beneficiaryId !== actor.id) {
    const b = getUser(input.beneficiaryId) ?? fail("المستفيد غير موجود", "Beneficiary not found");
    const isLineManager = b.managerId === actor.id;
    if (!isStaff(actor) && !isLineManager && !hasRole(actor, "admin")) fail("اختيار مستفيد آخر متاح للمخولين فقط", "Only authorized users can submit on behalf of another employee");
    beneficiary = b;
  }
  const result = evaluateForm(ver.fields, input.form, beneficiary);
  if (result.errors.length)
    throw new DomainError(result.errors.map((e) => e.ar).join(" • "), result.errors.map((e) => e.en).join(" • "), "VALIDATION");

  const impact = (input.impact ?? (result.data.impact as Level) ?? ver.defaultImpact) as Level;
  const urgency = (input.urgency ?? (result.data.urgency as Level) ?? ver.defaultUrgency) as Level;
  const priority = sla.computePriority(impact, urgency);
  const now = nowIso();
  const subject = input.subject?.trim() || result.data.subject || `${tpl.nameEn}`;
  const t: Ticket = {
    id: nextId(PREFIX[tpl.kind]),
    kind: tpl.kind,
    templateId: tpl.id,
    templateVersion: ver.version,
    serviceNameAr: tpl.nameAr,
    serviceNameEn: tpl.nameEn,
    categoryId: tpl.categoryId,
    subject: String(subject).slice(0, 200),
    description: input.description?.trim() || String(result.data.details ?? result.data.description ?? result.data.justification ?? ""),
    requesterId: actor.id,
    beneficiaryId: beneficiary.id,
    requesterSnapshot: { nameAr: beneficiary.nameAr, nameEn: beneficiary.nameEn, employeeNo: beneficiary.employeeNo, departmentId: beneficiary.departmentId, branchId: beneficiary.branchId },
    teamId: ver.teamId,
    status: "New",
    impact, urgency, priority,
    formData: result.data,
    approvalState: "not_required",
    channel: input.channel ?? "portal",
    createdAt: now, updatedAt: now, version: 1,
    reopenCount: 0, resolutionHistory: [], links: [], tags: [],
    ...input.extra,
  };
  (t as any).templateKey = tpl.key;
  if (t.kind === "incident" && !t.incident) t.incident = { detectedAt: (result.data.detectedAt as string) || now, affectedCiIds: [] };
  t.sla = sla.initSla(ver.slaPolicyId, priority);
  runGuards("ticket.create", { ticket: t, version: ver, actor });
  col<Ticket>("tickets").push(t);
  logEvent(t.id, actor.id, "created", { to: "New", note: `${tpl.key} v${ver.version}` });
  audit(actor.id, "ticket.create", "ticket", t.id, { after: { status: t.status, templateVersion: ver.version, priority } });

  runAutomation("created", t);

  // approvals (BR-04-01..03)
  const rule = matchRule(t, tpl.key);
  if (rule) {
    const run = startApproval(t, rule);
    t.approvalState = "pending";
    t.approvalRunId = run.id;
    logEvent(t.id, "system", "approval.started", { note: `${rule.nameEn} v${rule.version}` });
  } else if (ver.requiresApproval) {
    t.approvalState = "no_rule"; // never bypass: held for manager review
    logEvent(t.id, "system", "approval.no_rule");
    const team = getTeam(t.teamId);
    notify([team?.managerId], "approval.no_rule", `No approval rule for ${t.id}`, `Service ${tpl.nameEn} requires approval but no rule matched. Review required.`, { ticketId: t.id });
  } else {
    createFulfillmentTasks(t, ver, actor.id);
  }
  persist();
  notify([t.requesterId], "ticket.created", `Ticket ${t.id} created`, `Your request "${t.subject}" was received. Reference: ${t.id}.`, { ticketId: t.id });
  const team = getTeam(t.teamId);
  if (team) notify([team.managerId], "ticket.new_for_team", `New ticket ${t.id}`, `${t.subject} (${t.priority})`, { ticketId: t.id, channels: ["inapp", "teams"] });
  emit("ticket.created", { ticket: t, actorId: actor.id });
  return t;
}

export function createFulfillmentTasks(t: Ticket, ver: TemplateVersion | undefined, actorId: string) {
  if (!ver || ticketTasks(t.id).length) return;
  const keyToId: Record<string, string> = {};
  const ctx = { ...t.formData, priority: t.priority };
  const list = ver.taskTemplates.filter((tt) => allMatch(tt.showIf, ctx));
  for (const tt of list) keyToId[tt.key] = nextId("TSK");
  for (const tt of list) {
    const task = createTask(actorId, {
      id: keyToId[tt.key], ticketId: t.id, key: tt.key, title: tt.titleEn, description: tt.titleAr,
      kind: t.kind === "change" ? "change" : "fulfillment", teamId: tt.teamId ?? t.teamId,
      dependsOn: (tt.dependsOn ?? []).map((k) => keyToId[k]).filter(Boolean),
      checklist: (tt.checklist ?? []).map((text) => ({ text, done: false })),
      evidenceRequired: !!tt.evidenceRequired,
    } as any);
    // dependencies may be created later in the loop -> make sure they are blocked
    if (task.dependsOn.length) task.status = "Blocked";
  }
  recomputeBlocked();
}

// approval outcomes -----------------------------------------------------------
on("approval.approved", "tickets", ({ ticketId, actorId }) => {
  const t = getTicket(ticketId);
  if (!t) return;
  t.approvalState = "approved";
  touch(t);
  logEvent(t.id, actorId, "approval.approved");
  createFulfillmentTasks(t, getVersion(t.templateId!, t.templateVersion), actorId);
  notify([t.requesterId, getTeam(t.teamId)?.managerId, t.assigneeId], "approval.approved", `${t.id} approved`, `All required approvals for ${t.id} are complete.`, { ticketId: t.id });
  persist();
});
on("approval.rejected", "tickets", ({ ticketId, reason, actorId }) => {
  const t = getTicket(ticketId);
  if (!t) return;
  const from = t.status;
  t.approvalState = "rejected";
  t.status = "Rejected";
  t.closeReason = reason;
  t.closedAt = nowIso();
  sla.tick(t, { notifyThresholds: false });
  touch(t);
  logEvent(t.id, actorId, "status", { from, to: "Rejected", note: `Approval rejected: ${reason}` });
  notify([t.requesterId], "approval.rejected", `${t.id} rejected`, `Your request ${t.id} was rejected. Reason: ${reason}`, { ticketId: t.id });
  persist();
});

/** Manager clears a request that has no matching approval rule (explicit decision, audited). */
export function reviewNoRule(actor: User, id: string, decision: "approve" | "reject", reason: string) {
  const t = mustTicket(id);
  if (!canAssign(actor, t)) fail("المراجعة متاحة لمدير الفريق فقط", "Only the team manager can review");
  if (t.approvalState !== "no_rule") fail("لا توجد مراجعة معلقة", "No pending rule review");
  if (!reason) fail("السبب مطلوب", "A reason is required");
  if (decision === "approve") {
    t.approvalState = "approved";
    logEvent(t.id, actor.id, "approval.manual", { note: reason });
    createFulfillmentTasks(t, getVersion(t.templateId!, t.templateVersion), actor.id);
  } else {
    t.approvalState = "rejected";
    t.status = "Rejected";
    t.closeReason = reason;
    t.closedAt = nowIso();
    notify([t.requesterId], "ticket.rejected", `${t.id} rejected`, `Reason: ${reason}`, { ticketId: t.id });
  }
  touch(t);
  audit(actor.id, "approval.no_rule_review", "ticket", t.id, { after: { decision, reason } });
  persist();
}

// ---------------------------------------------------------------- assignment
export function assign(actor: User, id: string, assigneeId: string, expectedVersion?: number, note?: string) {
  const t = mustTicket(id);
  if (!canAssign(actor, t)) {
    audit(actor.id, "ticket.assign", "ticket", t.id, { result: "denied", detail: `attempted owner ${assigneeId}` });
    fail("الإسناد متاح لمدير الفريق فقط", "Only the team manager can assign tickets");
  }
  if (NO_ASSIGN_STATUSES.includes(t.status)) {
    audit(actor.id, "ticket.assign", "ticket", t.id, { result: "denied", detail: `terminal state ${t.status}` });
    fail("لا يمكن إسناد تذكرة في حالة نهائية", "Tickets in a final state cannot be assigned");
  }
  expectVersion(t, expectedVersion);
  const u = getUser(assigneeId) ?? fail("الموظف غير موجود", "User not found");
  if (u.status !== "active") fail("الموظف غير نشط", "User is not active");
  const allowedTeamIds = hasRole(actor, "admin") || actor.approverGroups.includes("it_manager") ? undefined : teamsManagedBy(actor.id).map((x) => x.id);
  const inTeam = t.teamId ? isTeamMember(u.id, t.teamId) : false;
  const inManagedTeam = allowedTeamIds ? allowedTeamIds.some((tid) => isTeamMember(u.id, tid)) : true;
  if (!(inTeam || u.id === actor.id) || !inManagedTeam) fail("يمكن الإسناد لنفسك أو لموظف مخول ضمن الفريق فقط", "You can only assign to yourself or an authorized member of the team");
  if (!can(u, "ticket.work")) fail("الموظف المختار غير مخول بمعالجة التذاكر", "Selected user is not authorized to work tickets");
  const before = { assigneeId: t.assigneeId, status: t.status };
  t.assigneeId = u.id;
  if (t.status === "New") t.status = "Assigned";
  touch(t);
  logEvent(t.id, actor.id, "assigned", { from: before.assigneeId, to: u.id, note });
  audit(actor.id, "ticket.assign", "ticket", t.id, { before, after: { assigneeId: t.assigneeId, status: t.status } });
  notify([u.id], "ticket.assigned", `Ticket ${t.id} assigned to you`, `${t.subject} (${t.priority})`, { ticketId: t.id });
  persist();
  emit("ticket.updated", { ticket: t });
  return t;
}

/** Specialist escalation (BR-02-03): reason required, manager notified, owner retained. */
export function escalate(actor: User, id: string, reason: string) {
  const t = mustTicket(id);
  assertCan(actor, "ticket.escalate", "ticket", t.id);
  if (t.assigneeId !== actor.id && !canAssign(actor, t)) fail("التصعيد متاح لمالك التذكرة", "Only the ticket owner can escalate");
  if (TERMINAL_STATUSES.includes(t.status)) fail("لا يمكن تصعيد تذكرة مغلقة", "Cannot escalate a closed ticket");
  if (!reason?.trim()) fail("سبب التصعيد إلزامي", "An escalation reason is required");
  t.escalated = { byId: actor.id, reason, at: nowIso() };
  touch(t);
  logEvent(t.id, actor.id, "escalated", { note: reason });
  comments().push({ id: nextId("CMT", 6), ticketId: t.id, authorId: actor.id, visibility: "internal", body: `[Escalation] ${reason}`, createdAt: nowIso(), source: "system" });
  audit(actor.id, "ticket.escalate", "ticket", t.id, { after: { reason } });
  notify([getTeam(t.teamId)?.managerId], "ticket.escalated", `Escalation on ${t.id}`, `Escalated by owner. Reason: ${reason}`, { ticketId: t.id });
  persist();
}

// ---------------------------------------------------------------- status machine
const TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  New: ["Assigned", "Rejected", "Cancelled"],
  Assigned: ["InProgress", "Rejected", "Cancelled"],
  InProgress: ["Pending", "Resolved", "Rejected", "Cancelled"],
  Pending: ["InProgress", "Rejected", "Cancelled"],
  Resolved: ["Closed", "InProgress"],
  Closed: [],
  Rejected: [],
  Cancelled: [],
};

export function allowedTransitions(user: User, t: Ticket): TicketStatus[] {
  return TRANSITIONS[t.status].filter((to) => {
    try {
      checkTransition(user, t, to, { dry: true });
      return true;
    } catch {
      return false;
    }
  });
}

function checkTransition(user: User, t: Ticket, to: TicketStatus, o: { reason?: string; resolution?: string; dry?: boolean }) {
  if (TERMINAL_STATUSES.includes(t.status)) fail("التذكرة في حالة نهائية ولا يمكن تعديلها", "Ticket is in a final state");
  if (!TRANSITIONS[t.status].includes(to)) fail(`انتقال غير مسموح من ${t.status} إلى ${to}`, `Transition ${t.status} → ${to} is not allowed`);
  if (to === "Rejected" && !can(user, "ticket.reject")) fail("الرفض متاح للمدير فقط", "Only managers can reject");
  if (to === "Cancelled") {
    const own = t.requesterId === user.id && ["New", "Assigned"].includes(t.status);
    if (!own && !can(user, "ticket.cancel")) fail("لا يمكنك إلغاء هذه التذكرة", "You cannot cancel this ticket");
  }
  if (["Rejected", "Cancelled", "Pending"].includes(to) && !o.dry && !o.reason?.trim()) fail("السبب إلزامي", "A reason is required");
  if (to === "InProgress" || to === "Pending" || to === "Resolved") {
    if (t.status === "Resolved") fail("استخدم إعادة الفتح", "Use reopen");
    if (!canWork(user, t)) fail("المعالجة متاحة لمالك التذكرة أو مدير الفريق", "Only the owner or team manager can work this ticket");
    if (t.approvalState === "pending" || t.approvalState === "no_rule") fail("لا يمكن التنفيذ قبل اكتمال الموافقات المطلوبة", "Work cannot start before required approvals are complete");
    if (!t.assigneeId) fail("يجب إسناد التذكرة أولاً", "Ticket must be assigned first");
  }
  if (to === "Resolved") {
    const open = ticketTasks(t.id).filter((k) => !["Done", "Cancelled"].includes(k.status));
    if (open.length) fail(`لا يمكن الحل قبل إكمال المهام (${open.length} مفتوحة)`, `Cannot resolve before all tasks are complete (${open.length} open)`);
    if (!o.dry && !o.resolution?.trim()) fail("وصف الحل إلزامي", "A resolution description is required");
    if (t.kind === "incident" && !t.incident?.restoredAt && !o.dry) fail("سجّل وقت استعادة الخدمة قبل الحل", "Record the service restoration time before resolving");
  }
  if (to === "Closed" && !o.dry) {
    // closing directly is only for confirm/timeout/manager
    if (!(t.requesterId === user.id || canAssign(user, t) || user.id === "system")) fail("الإغلاق متاح للمستفيد أو المدير", "Only the requester or manager can close");
  }
  if (!o.dry) runGuards(`ticket.transition`, { ticket: t, to, user, reason: o.reason });
}

export function transition(actor: User, id: string, to: TicketStatus, o: { reason?: string; resolution?: string; expectedVersion?: number } = {}) {
  const t = mustTicket(id);
  assertView(actor, t);
  expectVersion(t, o.expectedVersion);
  checkTransition(actor, t, to, o);
  const from = t.status;
  sla.tick(t);
  if (from === "Pending") sla.resume(t);
  t.status = to;
  if (to === "Pending") {
    t.pendingReason = o.reason;
    sla.pause(t);
  }
  if (to === "InProgress") t.pendingReason = undefined;
  if (to === "Resolved") {
    t.resolvedAt = nowIso();
    t.resolution = o.resolution;
    t.resolutionHistory.push({ resolvedAt: t.resolvedAt, resolution: o.resolution ?? "" });
    if (t.kind !== "incident") sla.stopResolution(t);
    notify([t.requesterId], "ticket.resolved", `${t.id} resolved`, `Your ticket was resolved: ${o.resolution}. Please confirm or request reopening.`, { ticketId: t.id });
  }
  if (TERMINAL_STATUSES.includes(to)) {
    t.closedAt = nowIso();
    t.closeReason = o.reason;
    if (to !== "Closed") notify([t.requesterId], `ticket.${to.toLowerCase()}`, `${t.id} ${to}`, `Reason: ${o.reason}`, { ticketId: t.id });
  }
  touch(t);
  logEvent(t.id, actor.id, "status", { from, to, note: o.reason ?? o.resolution });
  audit(actor.id, "ticket.status", "ticket", t.id, { before: { status: from }, after: { status: to, reason: o.reason, resolution: o.resolution } });
  persist();
  emit("ticket.status", { ticket: t, from, to, actorId: actor.id });
  runAutomation("updated", t);
  return t;
}

/** Requester confirms resolution (flow 02). */
export function confirmResolution(actor: User, id: string) {
  const t = mustTicket(id);
  if (t.requesterId !== actor.id && t.beneficiaryId !== actor.id) fail("التأكيد متاح لمقدم الطلب فقط", "Only the requester can confirm");
  if (t.status !== "Resolved") fail("التذكرة ليست في حالة تم الحل", "Ticket is not resolved");
  runGuards("ticket.transition", { ticket: t, to: "Closed", user: actor });
  t.status = "Closed";
  t.closedAt = nowIso();
  t.closeReason = "confirmed";
  touch(t);
  logEvent(t.id, actor.id, "status", { from: "Resolved", to: "Closed", note: "Confirmed by requester" });
  audit(actor.id, "ticket.confirm", "ticket", t.id, { after: { status: "Closed" } });
  persist();
  emit("ticket.status", { ticket: t, from: "Resolved", to: "Closed", actorId: actor.id });
}

/** Reopen per policy (BR-01-03): window + max count; otherwise manager review. */
export function reopen(actor: User, id: string, reason: string) {
  const t = mustTicket(id);
  const s = getSettings();
  const isRequester = t.requesterId === actor.id || t.beneficiaryId === actor.id;
  const isManager = canAssign(actor, t);
  if (!isRequester && !isManager) fail("إعادة الفتح متاحة لمقدم الطلب", "Only the requester can request reopening");
  if (!reason?.trim()) fail("سبب إعادة الفتح إلزامي", "A reopen reason is required");
  if (t.status !== "Resolved" && !(isManager && t.status === "Closed")) fail("لا يمكن إعادة فتح التذكرة في حالتها الحالية", "Ticket cannot be reopened in its current state");
  const withinWindow = !!t.resolvedAt && addDays(t.resolvedAt, s.reopenWindowDays) >= nowIso();
  const eligible = isManager || (withinWindow && t.reopenCount < s.maxReopens);
  if (!eligible) {
    logEvent(t.id, actor.id, "reopen.rejected", { note: reason });
    audit(actor.id, "ticket.reopen", "ticket", t.id, { result: "denied", detail: "policy" });
    notify([getTeam(t.teamId)?.managerId], "ticket.reopen_review", `Reopen request needs review: ${t.id}`, `Requester asked to reopen: ${reason}`, { ticketId: t.id });
    persist();
    fail("طلب إعادة الفتح خارج السياسة؛ أُحيل لمراجعة المدير", "Reopen not eligible under policy; sent to manager review");
  }
  const from = t.status;
  const last = t.resolutionHistory[t.resolutionHistory.length - 1];
  if (last) {
    last.reopenedAt = nowIso();
    last.reopenReason = reason;
  }
  t.status = "InProgress";
  t.reopenCount += 1;
  t.closedAt = undefined;
  sla.restartResolution(t);
  touch(t);
  logEvent(t.id, actor.id, "reopened", { from, to: "InProgress", note: reason });
  comments().push({ id: nextId("CMT", 6), ticketId: t.id, authorId: actor.id, visibility: "public", body: `[Reopen] ${reason}`, createdAt: nowIso(), source: "portal" });
  audit(actor.id, "ticket.reopen", "ticket", t.id, { before: { status: from }, after: { status: "InProgress", reason } });
  notify([t.assigneeId, getTeam(t.teamId)?.managerId], "ticket.reopened", `${t.id} reopened`, reason, { ticketId: t.id });
  persist();
}

// ---------------------------------------------------------------- comments
export function addComment(actor: User, id: string, body: string, visibility: "public" | "internal", source: TicketComment["source"] = "portal") {
  const t = mustTicket(id);
  assertView(actor, t);
  if (!body?.trim()) fail("لا يمكن إرسال رد فارغ", "Comment cannot be empty");
  if (visibility === "internal") assertCan(actor, "ticket.comment.internal", "ticket", t.id);
  if (TERMINAL_STATUSES.includes(t.status) && !isStaff(actor)) fail("التذكرة مغلقة", "Ticket is closed");
  const c: TicketComment = { id: nextId("CMT", 6), ticketId: t.id, authorId: actor.id, visibility, body: body.trim(), createdAt: nowIso(), source };
  comments().push(c);
  // first human public reply by staff stops the response clock (BR-05-01)
  if (visibility === "public" && isStaff(actor) && actor.id !== t.requesterId) sla.stopResponse(t);
  touch(t);
  logEvent(t.id, actor.id, visibility === "public" ? "reply" : "note");
  audit(actor.id, `ticket.comment.${visibility}`, "ticket", t.id);
  if (visibility === "public") {
    const to = actor.id === t.requesterId ? [t.assigneeId ?? getTeam(t.teamId)?.managerId] : [t.requesterId];
    notify(to, "ticket.reply", `New reply on ${t.id}`, body.trim().slice(0, 500), { ticketId: t.id });
  }
  persist();
  return c;
}
export function visibleComments(user: User, ticketId: string) {
  return comments().filter((c) => c.ticketId === ticketId && (c.visibility === "public" || isStaff(user) || hasRole(user, "auditor")));
}

// ---------------------------------------------------------------- priority
export function overridePriority(actor: User, id: string, priority: Priority, reason: string, expectedVersion?: number) {
  const t = mustTicket(id);
  assertCan(actor, "ticket.priority.override", "ticket", t.id);
  if (!canAssign(actor, t)) fail("تعديل الأولوية متاح لمدير الفريق", "Only the team manager can override priority");
  if (!reason?.trim()) fail("سبب تعديل الأولوية إلزامي", "A reason is required to override priority");
  if (TERMINAL_STATUSES.includes(t.status)) fail("التذكرة مغلقة", "Ticket is closed");
  expectVersion(t, expectedVersion);
  const before = { priority: t.priority };
  t.priorityOverride = { byId: actor.id, reason, at: nowIso(), computed: sla.computePriority(t.impact, t.urgency) };
  t.priority = priority;
  sla.retarget(t);
  touch(t);
  logEvent(t.id, actor.id, "priority", { from: before.priority, to: priority, note: reason });
  audit(actor.id, "ticket.priority.override", "ticket", t.id, { before, after: { priority, reason } });
  persist();
}

export function setImpactUrgency(actor: User, id: string, impact: Level, urgency: Level) {
  const t = mustTicket(id);
  if (!canWork(actor, t)) fail("غير مخول", "Not authorized");
  const before = { impact: t.impact, urgency: t.urgency, priority: t.priority };
  t.impact = impact;
  t.urgency = urgency;
  if (!t.priorityOverride) t.priority = sla.computePriority(impact, urgency);
  sla.retarget(t);
  touch(t);
  audit(actor.id, "ticket.impact_urgency", "ticket", t.id, { before, after: { impact, urgency, priority: t.priority } });
  persist();
}

export function linkRecords(actor: User, id: string, type: string, targetId: string) {
  const t = mustTicket(id);
  if (!isStaff(actor)) fail("غير مخول", "Not authorized");
  if (!t.links.some((l) => l.type === type && l.id === targetId)) t.links.push({ type, id: targetId });
  touch(t);
  logEvent(t.id, actor.id, "linked", { note: `${type}:${targetId}` });
  audit(actor.id, "ticket.link", "ticket", t.id, { after: { type, targetId } });
  persist();
}

// ---------------------------------------------------------------- queues & stats (BR-02-02)
export const isActive = (t: Ticket) => !TERMINAL_STATUSES.includes(t.status) && t.status !== "Resolved";

export function queues(user: User) {
  const vis = visibleTickets(user);
  const managed = teamsManagedBy(user.id).map((x) => x.id);
  const fullScope = hasRole(user, "admin") || user.approverGroups.includes("it_manager");
  return {
    teamQueue: vis.filter((t) => isActive(t) && (fullScope || (t.teamId && managed.includes(t.teamId)))),
    myWork: vis.filter((t) => isActive(t) && t.assigneeId === user.id),
    unassigned: vis.filter((t) => isActive(t) && !t.assigneeId),
    myRequests: tickets().filter((t) => t.requesterId === user.id || t.beneficiaryId === user.id),
  };
}

export function stats(list: Ticket[]) {
  const by = (f: (t: Ticket) => boolean) => list.filter(f).length;
  return {
    total: list.length,
    new: by((t) => t.status === "New"),
    inProgress: by((t) => t.status === "InProgress"),
    pending: by((t) => t.status === "Pending"),
    resolved: by((t) => t.status === "Resolved"),
    closed: by((t) => t.status === "Closed"),
    critical: by((t) => t.priority === "Critical" && isActive(t)),
    high: by((t) => t.priority === "High" && isActive(t)),
    unassigned: by((t) => isActive(t) && !t.assigneeId),
    breached: by((t) => !!t.sla?.breached && isActive(t)),
  };
}

/** CSV export of the user's scope; internal notes are never exported. */
export function exportCsv(user: User, list: Ticket[]) {
  assertCan(user, "export", "ticket", "export");
  const head = ["id", "kind", "service", "subject", "status", "priority", "requester", "team", "assignee", "createdAt", "resolvedAt", "slaBreached"];
  const rows = list.filter((t) => canView(user, t)).map((t) => [
    t.id, t.kind, t.serviceNameEn, t.subject, t.status, t.priority, t.requesterSnapshot.nameEn, getTeam(t.teamId)?.nameEn ?? "",
    getUser(t.assigneeId)?.nameEn ?? "", t.createdAt, t.resolvedAt ?? "", t.sla?.breached ? "yes" : "no",
  ]);
  audit(user.id, "ticket.export", "ticket", "*", { detail: `${rows.length} rows` });
  return toCsv([head, ...rows]);
}
export function toCsv(rows: (string | number | undefined | null)[][]) {
  return "﻿" + rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
}

// ---------------------------------------------------------------- jobs
/** Auto-close resolved tickets after the configured timeout (flow 04 "Confirm / timeout"). */
export function autoCloseResolved() {
  const days = getSettings().autoCloseResolvedDays;
  for (const t of tickets()) {
    if (t.status === "Resolved" && t.resolvedAt && addDays(t.resolvedAt, days) <= nowIso()) {
      try {
        runGuards("ticket.transition", { ticket: t, to: "Closed", user: { id: "system" } });
      } catch {
        continue;
      }
      t.status = "Closed";
      t.closedAt = nowIso();
      t.closeReason = "timeout";
      touch(t);
      logEvent(t.id, "system", "status", { from: "Resolved", to: "Closed", note: "Auto-closed after confirmation timeout" });
      audit("system", "ticket.autoclose", "ticket", t.id);
      emit("ticket.status", { ticket: t, from: "Resolved", to: "Closed", actorId: "system" });
    }
  }
  persist();
}
registerJob("tickets.autoclose", autoCloseResolved);
registerJob("sla.tick", sla.tickAll);
registerJob("automation.timer", () => {
  for (const t of tickets()) if (isActive(t)) runAutomation("timer", t);
});

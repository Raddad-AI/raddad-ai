/**
 * Configurable approval matrix (Module 04, §18): rules matched by service + conditions,
 * ordered by priority, sequential stages with parallel approvers (all / any / N),
 * temporary delegation, deadline escalation (never auto-approve), versioned rules with a
 * snapshot stored on every run.
 */
import { col, find, insert, nextId, persist } from "../db";
import { addMinutes, nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can } from "../rbac";
import { fail } from "../errors";
import { emit, registerJob } from "../hooks";
import { notify } from "../notify";
import { getTeam, getUser, users, usersWithGroup } from "../directory";
import type { Ticket, User } from "../types";
import { allMatch, type Condition } from "./forms";

export type ApproverRef =
  | { type: "line_manager" }
  | { type: "group"; value: string }
  | { type: "user"; value: string }
  | { type: "team_manager" };

export interface ApprovalStage {
  nameAr: string;
  nameEn: string;
  mode: "all" | "any" | "count";
  count?: number;
  approvers: ApproverRef[];
  deadlineHours: number;
  escalateToGroup?: string;
  reminderHours?: number;
}
export interface ApprovalRule {
  id: string;
  nameAr: string;
  nameEn: string;
  order: number; // lower = higher priority when several rules match
  active: boolean;
  version: number;
  templateKeys: string[]; // empty = any service
  conditions: Condition[]; // evaluated on { ...formData, priority, kind, impact, urgency, cost }
  stages: ApprovalStage[];
  history: { version: number; at: string; byId: string; snapshot: any }[];
  updatedAt: string;
}
export interface ApprovalDecision {
  stageIndex: number;
  approverId: string;
  onBehalfOfId?: string;
  decision: "approved" | "rejected";
  reason?: string;
  at: string;
}
export interface ApprovalRun {
  id: string;
  ticketId: string;
  ruleId: string;
  ruleVersion: number;
  ruleSnapshot: ApprovalRule;
  stageIndex: number;
  stageStartedAt: string;
  stageApprovers: string[];
  status: "pending" | "approved" | "rejected";
  decisions: ApprovalDecision[];
  escalatedStages: number[];
  remindedStages: number[];
  createdAt: string;
  completedAt?: string;
}
export interface Delegation { id: string; fromUserId: string; toUserId: string; start: string; end: string; reason: string; createdAt: string }

export const approvalRules = () => col<ApprovalRule>("approvalRules");
export const approvalRuns = () => col<ApprovalRun>("approvalRuns");
export const delegations = () => col<Delegation>("delegations");

export function ruleContext(t: Ticket): Record<string, any> {
  return { ...t.formData, priority: t.priority, kind: t.kind, impact: t.impact, urgency: t.urgency, channel: t.channel };
}

/** Highest-priority active rule that matches (rule order resolves overlaps). */
export function matchRule(t: Ticket, templateKey: string | undefined): ApprovalRule | undefined {
  const ctx = ruleContext(t);
  return approvalRules()
    .filter((r) => r.active && (r.templateKeys.length === 0 || (templateKey && r.templateKeys.includes(templateKey))) && allMatch(r.conditions, ctx))
    .sort((a, b) => a.order - b.order)[0];
}

export function resolveApprovers(stage: ApprovalStage, t: Ticket): string[] {
  const out = new Set<string>();
  for (const a of stage.approvers) {
    if (a.type === "line_manager") {
      const b = getUser(t.beneficiaryId);
      if (b?.managerId) out.add(b.managerId);
    } else if (a.type === "group") usersWithGroup(a.value).forEach((u) => out.add(u.id));
    else if (a.type === "user") out.add(a.value);
    else if (a.type === "team_manager") {
      const m = getTeam(t.teamId)?.managerId;
      if (m) out.add(m);
    }
  }
  // requester can never approve their own request
  out.delete(t.requesterId);
  return Array.from(out).filter((id) => getUser(id)?.status === "active");
}

export function startApproval(t: Ticket, rule: ApprovalRule): ApprovalRun {
  const run: ApprovalRun = {
    id: nextId("APR"), ticketId: t.id, ruleId: rule.id, ruleVersion: rule.version,
    ruleSnapshot: JSON.parse(JSON.stringify({ ...rule, history: [] })),
    stageIndex: 0, stageStartedAt: nowIso(), stageApprovers: [], status: "pending", decisions: [],
    escalatedStages: [], remindedStages: [], createdAt: nowIso(),
  };
  col<ApprovalRun>("approvalRuns").push(run);
  activateStage(run, t);
  persist();
  return run;
}

function activateStage(run: ApprovalRun, t: Ticket) {
  const stage = run.ruleSnapshot.stages[run.stageIndex];
  run.stageStartedAt = nowIso();
  run.stageApprovers = resolveApprovers(stage, t);
  if (!run.stageApprovers.length) {
    // no resolvable approver -> stays pending for IT manager review (never bypass)
    const mgrs = usersWithGroup("it_manager").map((u) => u.id);
    notify(mgrs, "approval.no_approver", `No approver resolved for ${t.id}`, `Stage "${stage.nameEn}" of ${t.id} has no resolvable approver. Manual review required.`, { ticketId: t.id });
    return;
  }
  notify(run.stageApprovers, "approval.requested", `Approval requested: ${t.id}`, `Please review ${t.id} – ${t.subject} (stage: ${stage.nameEn}).`, { ticketId: t.id, link: `/approvals` });
}

/** Users that `user` may currently act for (active delegations). */
export function actingFor(userId: string): string[] {
  const now = nowIso();
  return delegations().filter((d) => d.toUserId === userId && d.start <= now && d.end >= now).map((d) => d.fromUserId);
}

export function pendingFor(user: User): ApprovalRun[] {
  const ids = [user.id, ...actingFor(user.id)];
  return approvalRuns().filter(
    (r) =>
      r.status === "pending" &&
      r.stageApprovers.some(
        (a) => ids.includes(a) && !r.decisions.some((d) => d.stageIndex === r.stageIndex && (d.onBehalfOfId ?? d.approverId) === a),
      ),
  );
}

export function decide(actor: User, runId: string, decision: "approved" | "rejected", reason?: string) {
  assertCan(actor, "approval.decide", "approvalRun", runId);
  const run = find<ApprovalRun>("approvalRuns", runId) ?? fail("طلب الموافقة غير موجود", "Approval not found");
  if (run.status !== "pending") fail("تم البت في هذه الموافقة مسبقًا", "This approval is already decided");
  const t = find<Ticket>("tickets", run.ticketId)!;
  const ids = [actor.id, ...actingFor(actor.id)];
  const asApprover = run.stageApprovers.find((a) => a === actor.id) ?? run.stageApprovers.find((a) => ids.includes(a));
  if (!asApprover) {
    audit(actor.id, "approval.decide", "approvalRun", run.id, { result: "denied", detail: "not an approver of current stage" });
    fail("لست من المعتمدين في هذه المرحلة", "You are not an approver for the current stage");
  }
  if (run.decisions.some((d) => d.stageIndex === run.stageIndex && (d.onBehalfOfId ?? d.approverId) === asApprover)) fail("سبق تسجيل قرارك في هذه المرحلة", "You already decided in this stage");
  if (decision === "rejected" && !reason?.trim()) fail("سبب الرفض إلزامي", "A rejection reason is required");
  run.decisions.push({
    stageIndex: run.stageIndex, approverId: actor.id, onBehalfOfId: asApprover !== actor.id ? asApprover : undefined,
    decision, reason, at: nowIso(),
  });
  audit(actor.id, `approval.${decision}`, "ticket", t.id, { after: { runId: run.id, stage: run.stageIndex, reason, onBehalfOf: asApprover !== actor.id ? asApprover : undefined } });

  if (decision === "rejected") {
    run.status = "rejected";
    run.completedAt = nowIso();
    persist();
    emit("approval.rejected", { ticketId: t.id, runId: run.id, reason, actorId: actor.id });
    return run;
  }
  const stage = run.ruleSnapshot.stages[run.stageIndex];
  const approvals = run.decisions.filter((d) => d.stageIndex === run.stageIndex && d.decision === "approved").length;
  const needed = stage.mode === "all" ? run.stageApprovers.length : stage.mode === "any" ? 1 : Math.min(stage.count ?? 1, run.stageApprovers.length);
  if (approvals >= needed) {
    if (run.stageIndex + 1 < run.ruleSnapshot.stages.length) {
      run.stageIndex += 1;
      activateStage(run, t);
    } else {
      run.status = "approved";
      run.completedAt = nowIso();
      persist();
      emit("approval.approved", { ticketId: t.id, runId: run.id, actorId: actor.id });
      return run;
    }
  }
  persist();
  return run;
}

/** Deadline handling: reminder + escalation to configured group; the request stays pending. */
export function approvalTimers() {
  for (const run of approvalRuns()) {
    if (run.status !== "pending") continue;
    const stage = run.ruleSnapshot.stages[run.stageIndex];
    const now = nowIso();
    if (stage.reminderHours && !run.remindedStages.includes(run.stageIndex) && addMinutes(run.stageStartedAt, stage.reminderHours * 60) <= now) {
      run.remindedStages.push(run.stageIndex);
      notify(run.stageApprovers, "approval.reminder", `Reminder: approval pending for ${run.ticketId}`, `Your approval is still pending.`, { ticketId: run.ticketId, link: "/approvals" });
    }
    if (!run.escalatedStages.includes(run.stageIndex) && addMinutes(run.stageStartedAt, stage.deadlineHours * 60) <= now) {
      run.escalatedStages.push(run.stageIndex);
      const to = [...usersWithGroup(stage.escalateToGroup ?? "it_manager").map((u) => u.id)];
      notify(to, "approval.escalated", `Approval overdue: ${run.ticketId}`, `Stage "${stage.nameEn}" exceeded its deadline. The request remains pending (no auto-approval).`, { ticketId: run.ticketId });
      audit("system", "approval.escalated", "ticket", run.ticketId, { detail: `stage ${run.stageIndex}` });
    }
  }
  persist();
}
registerJob("approvals.deadlines", approvalTimers);

// ---- Rule administration (versioned) ----
export function saveRule(actor: User, input: Omit<ApprovalRule, "id" | "version" | "history" | "updatedAt"> & { id?: string }) {
  assertCan(actor, "approval.rules.manage", "approvalRule", input.id ?? "new");
  if (!input.stages.length) fail("يجب تعريف مرحلة موافقة واحدة على الأقل", "At least one approval stage is required");
  for (const s of input.stages) {
    if (!s.approvers.length) fail(`المرحلة «${s.nameAr}» بلا معتمدين`, `Stage "${s.nameEn}" has no approvers`);
    if (s.mode === "count" && (!s.count || s.count < 1)) fail("حدد عدد المعتمدين المطلوب", "Specify the required approver count");
  }
  if (input.id) {
    const r = find<ApprovalRule>("approvalRules", input.id) ?? fail("القاعدة غير موجودة", "Rule not found");
    const before = JSON.parse(JSON.stringify({ ...r, history: undefined }));
    r.history.push({ version: r.version, at: nowIso(), byId: actor.id, snapshot: before });
    Object.assign(r, input, { version: r.version + 1, updatedAt: nowIso() });
    persist();
    audit(actor.id, "approval.rule.update", "approvalRule", r.id, { before, after: { ...r, history: undefined } });
    return r;
  }
  const r = insert<ApprovalRule>("approvalRules", { ...input, version: 1, history: [], updatedAt: nowIso() } as any, "APRULE");
  audit(actor.id, "approval.rule.create", "approvalRule", r.id, { after: r });
  return r;
}

export function addDelegation(actor: User, input: { fromUserId: string; toUserId: string; start: string; end: string; reason: string }) {
  if (input.fromUserId !== actor.id && !can(actor, "approval.rules.manage")) fail("يمكنك تفويض صلاحياتك فقط", "You can only delegate your own approvals");
  if (!input.reason) fail("سبب التفويض مطلوب", "A delegation reason is required");
  if (input.end <= input.start) fail("تاريخ النهاية يجب أن يكون بعد البداية", "End must be after start");
  if (input.fromUserId === input.toUserId) fail("لا يمكن التفويض لنفس المستخدم", "Cannot delegate to the same user");
  if (!users().some((u) => u.id === input.toUserId)) fail("المستخدم غير موجود", "User not found");
  const d = insert<Delegation>("delegations", { ...input, createdAt: nowIso() }, "DLG");
  audit(actor.id, "approval.delegation.create", "delegation", d.id, { after: d });
  notify([input.toUserId], "approval.delegation", "Approval delegation", `You may act on behalf of ${getUser(input.fromUserId)?.nameEn} until ${input.end.slice(0, 10)}.`);
  return d;
}

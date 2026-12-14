/**
 * Tasks shared by every module: fulfillment tasks, internal/project/recurring IT tasks,
 * corrective actions, onboarding/offboarding, renewals. Dependencies keep tasks Blocked
 * until predecessors are done (flow 06); evidence/checklists gate completion (flow 23).
 */
import { col, find, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { can, hasRole } from "../rbac";
import { fail } from "../errors";
import { emit, runGuards } from "../hooks";
import { notify } from "../notify";
import { isTeamMember, getTeam } from "../directory";
import type { Task, User } from "../types";

export const tasks = () => col<Task>("tasks");

export function createTask(actorId: string, input: Partial<Task> & { title: string; kind: Task["kind"] }): Task {
  const t: Task = {
    id: nextId("TSK"),
    status: "Open",
    dependsOn: [],
    checklist: [],
    evidenceRequired: false,
    createdAt: nowIso(),
    createdById: actorId,
    ...input,
  } as Task;
  if (t.dependsOn.some((d) => find<Task>("tasks", d)?.status !== "Done")) t.status = "Blocked";
  col<Task>("tasks").push(t);
  persist();
  audit(actorId, "task.create", "task", t.id, { after: { title: t.title, ticketId: t.ticketId, kind: t.kind } });
  if (t.assigneeId) notify([t.assigneeId], "task.assigned", `Task assigned: ${t.title}`, `You have been assigned task ${t.id}.`, { link: `/tasks/${t.id}` });
  return t;
}

export function canWorkTask(user: User, t: Task) {
  if (hasRole(user, "admin", "manager")) return true;
  if (!can(user, "task.work")) return false;
  return t.assigneeId === user.id || (!!t.teamId && isTeamMember(user.id, t.teamId)) || (!t.teamId && !t.assigneeId);
}

export function recomputeBlocked() {
  for (const t of tasks()) {
    if (t.status === "Blocked" && t.dependsOn.every((d) => ["Done", "Cancelled"].includes(find<Task>("tasks", d)?.status ?? ""))) {
      t.status = "Open";
      if (t.assigneeId) notify([t.assigneeId], "task.unblocked", `Task ready: ${t.title}`, `Dependencies of ${t.id} are complete.`, { link: `/tasks/${t.id}` });
    }
  }
  persist();
}

export function startTask(actor: User, id: string) {
  const t = find<Task>("tasks", id) ?? fail("المهمة غير موجودة", "Task not found");
  if (!canWorkTask(actor, t)) fail("ليست لديك صلاحية على هذه المهمة", "Not authorized for this task");
  if (t.status === "Blocked") fail("لا يمكن البدء قبل اكتمال المهام السابقة", "Dependencies are not complete yet");
  if (t.status !== "Open") fail("المهمة ليست في حالة تسمح بالبدء", "Task cannot be started in its current state");
  t.status = "InProgress";
  t.assigneeId ??= actor.id;
  persist();
  audit(actor.id, "task.start", "task", t.id);
  emit("task.started", { task: t, actorId: actor.id });
}

export function toggleChecklist(actor: User, id: string, index: number, done: boolean) {
  const t = find<Task>("tasks", id) ?? fail("المهمة غير موجودة", "Task not found");
  if (!canWorkTask(actor, t)) fail("ليست لديك صلاحية على هذه المهمة", "Not authorized for this task");
  if (!t.checklist[index]) fail("بند غير موجود", "Checklist item not found");
  t.checklist[index].done = done;
  persist();
}

export function completeTask(actor: User, id: string, evidence?: string, checklistDone?: boolean[]) {
  const t = find<Task>("tasks", id) ?? fail("المهمة غير موجودة", "Task not found");
  if (!canWorkTask(actor, t)) fail("ليست لديك صلاحية على هذه المهمة", "Not authorized for this task");
  if (t.status === "Blocked") fail("المهمة محجوبة بانتظار مهام سابقة", "Task is blocked by dependencies");
  if (t.status === "Done" || t.status === "Cancelled") fail("المهمة منتهية", "Task already finished");
  runGuards("task.complete", { task: t, actor, evidence });
  if (checklistDone) checklistDone.forEach((d, i) => t.checklist[i] && (t.checklist[i].done = d));
  if (t.checklist.some((c) => !c.done)) fail("يجب إكمال جميع بنود قائمة التحقق", "All checklist items must be completed");
  if (evidence?.trim()) t.evidence = evidence.trim();
  if (t.evidenceRequired && !t.evidence) fail("الدليل إلزامي لإكمال هذه المهمة", "Evidence is required to complete this task");
  const before = { status: t.status };
  t.status = "Done";
  t.completedAt = nowIso();
  t.assigneeId ??= actor.id;
  persist();
  audit(actor.id, "task.complete", "task", t.id, { before, after: { status: "Done", evidence: t.evidence } });
  recomputeBlocked();
  emit("task.completed", { task: t, actorId: actor.id });
}

export function cancelTask(actor: User, id: string, reason: string) {
  const t = find<Task>("tasks", id) ?? fail("المهمة غير موجودة", "Task not found");
  if (!hasRole(actor, "manager", "admin")) fail("الإلغاء متاح للمدير فقط", "Only managers can cancel tasks");
  if (!reason) fail("سبب الإلغاء مطلوب", "Cancellation reason required");
  t.status = "Cancelled";
  t.meta = { ...(t.meta ?? {}), cancelReason: reason };
  persist();
  audit(actor.id, "task.cancel", "task", t.id, { detail: reason });
  recomputeBlocked();
  emit("task.completed", { task: t, actorId: actor.id });
}

export function assignTask(actor: User, id: string, assigneeId: string) {
  const t = find<Task>("tasks", id) ?? fail("المهمة غير موجودة", "Task not found");
  if (!can(actor, "task.assign")) fail("الإسناد متاح للمدير فقط", "Only managers can assign tasks");
  if (t.teamId && !isTeamMember(assigneeId, t.teamId)) fail("الموظف ليس ضمن فريق المهمة", "Assignee is not a member of the task team");
  const before = { assigneeId: t.assigneeId };
  t.assigneeId = assigneeId;
  persist();
  audit(actor.id, "task.assign", "task", t.id, { before, after: { assigneeId } });
  notify([assigneeId], "task.assigned", `Task assigned: ${t.title}`, `You have been assigned task ${t.id}.`, { link: `/tasks/${t.id}` });
}

export function ticketTasks(ticketId: string) {
  return tasks().filter((t) => t.ticketId === ticketId);
}
export function teamName(teamId?: string) {
  return getTeam(teamId)?.nameEn ?? "—";
}

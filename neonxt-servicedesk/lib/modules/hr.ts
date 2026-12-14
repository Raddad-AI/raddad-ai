/**
 * Module 11 – Employee lifecycle. HR is only the SOURCE of hire/termination events (integration);
 * IT executes the onboarding/offboarding requests and HR is notified of the result.
 * BR-11-01 one provisioning request per hire event (idempotent by event id / employee+type+job+department) – flow 21
 * BR-11-02 account / mail / license / device tasks with dependencies + inventory check before custody
 * BR-11-03 termination: disable, revoke licenses, retrieve custody, archive; wipe needs a separate approval
 * BR-11-04 completion gate (flow 22): all tasks done (and custody returned) OR approved exception → notify HR
 */
import { col, find, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can, hasRole } from "../rbac";
import { fail, DomainError } from "../errors";
import { addGuard, on, registerJob, emit } from "../hooks";
import { notify } from "../notify";
import { hasProvider, provide, query, registerDataset, registerProfileSection } from "../registry";
import { getBranch, getDept, getTeam, getUser, users, usersWithGroup } from "../directory";
import { cancelTask, ticketTasks } from "./tasks";
import { createTicket, getTicket, logEvent } from "./tickets";
import * as sla from "./sla";
import { logWork } from "./itasks";
import { registerDemo } from "../seed/demo";
import type { Task, Ticket, User } from "../types";

export interface HrEventPayload {
  eventId: string;
  type: "hire" | "termination";
  employeeNo: string;
  nameAr?: string;
  nameEn?: string;
  email?: string;
  departmentId?: string;
  branchId?: string;
  jobTitle?: string;
  managerId?: string;
  startDate?: string;
  lastDay?: string;
  reason?: string;
}
export interface HrEvent {
  id: string;
  eventId: string;
  type: string;
  employeeNo: string;
  payload: HrEventPayload;
  receivedAt: string;
  receivedById: string;
  status: "processed" | "duplicate" | "failed";
  caseId?: string;
  ticketId?: string;
  userId?: string;
  duplicateOf?: string;
  error?: string;
}
export interface HrCase {
  id: string;
  type: "onboarding" | "offboarding";
  eventId: string;
  dedupeKey: string;
  userId: string;
  ticketId: string;
  profileId?: string;
  profile?: string;
  licenseBundle?: string[];
  deviceType?: string;
  status: "open" | "completed";
  pendingReasons?: string[];
  exception?: { byId: string; reason: string; at: string };
  result?: { outcome: "completed" | "completed_with_exception"; tasksDone: number; tasksCancelled: number; openCustody: number; at: string };
  hrNotifiedAt?: string;
  createdAt: string;
  completedAt?: string;
}
export interface ProvisioningProfile {
  id: string;
  order: number;
  departmentId: string;
  jobPattern: string;
  profile: "Standard" | "Developer" | "Finance" | "Executive";
  licenseBundle: string[];
  deviceType: string;
  active: boolean;
  updatedAt: string;
}

export const hrEvents = () => col<HrEvent>("hrEvents");
export const hrCases = () => col<HrCase>("hrCases");
export const provisioningProfiles = () => col<ProvisioningProfile>("provisioningProfiles").slice().sort((a, b) => a.order - b.order);
export const getCase = (id: string) => find<HrCase>("hrCases", id);
export const caseForTicket = (ticketId?: string) => (ticketId ? hrCases().find((c) => c.ticketId === ticketId) : undefined);
export const casesForUser = (userId: string) => hrCases().filter((c) => c.userId === userId);
const INTEGRATION_USER = "u-hrsys";
const PROFILE_VALUES = ["Standard", "Developer", "Finance", "Executive"];

// ---------------------------------------------------------------- provisioning profile mapping (admin)
export function resolveProfile(departmentId: string, jobTitle: string): ProvisioningProfile | undefined {
  return provisioningProfiles().find((p) => {
    if (!p.active) return false;
    if (p.departmentId && p.departmentId !== departmentId) return false;
    if (p.jobPattern) {
      try {
        if (!new RegExp(p.jobPattern, "i").test(jobTitle ?? "")) return false;
      } catch {
        return false;
      }
    }
    return true;
  });
}
export function saveProfile(actor: User, input: Omit<ProvisioningProfile, "id" | "updatedAt" | "active"> & { id?: string; active?: boolean }) {
  assertCan(actor, "hr.manage", "provisioningProfile", input.id ?? "new");
  if (!PROFILE_VALUES.includes(input.profile)) fail("ملف تجهيز غير صالح", "Invalid provisioning profile");
  if (input.departmentId && !getDept(input.departmentId)) fail("الإدارة غير موجودة", "Department not found");
  try {
    new RegExp(input.jobPattern || "");
  } catch {
    fail("نمط الوظيفة غير صالح", "Invalid job pattern (regular expression)");
  }
  if (!input.deviceType?.trim()) fail("نوع الجهاز إلزامي", "Device type is required");
  const data = {
    order: Number(input.order) || 100, departmentId: input.departmentId || "", jobPattern: input.jobPattern || "", profile: input.profile,
    licenseBundle: input.licenseBundle.map((s) => s.trim()).filter(Boolean), deviceType: input.deviceType.trim(), active: input.active ?? true, updatedAt: nowIso(),
  };
  const ex = input.id ? find<ProvisioningProfile>("provisioningProfiles", input.id) : undefined;
  if (ex) {
    const before = { ...ex };
    Object.assign(ex, data);
    persist();
    audit(actor.id, "hr.profile.update", "provisioningProfile", ex.id, { before, after: ex });
    return ex;
  }
  const p: ProvisioningProfile = { id: nextId("PP", 4), ...data };
  col<ProvisioningProfile>("provisioningProfiles").push(p);
  persist();
  audit(actor.id, "hr.profile.create", "provisioningProfile", p.id, { after: p });
  return p;
}

// ---------------------------------------------------------------- HR event intake (flow 21)
function recordEvent(p: HrEventPayload, actorId: string, extra: Partial<HrEvent>): HrEvent {
  const e: HrEvent = {
    id: nextId("HRE", 5), eventId: String(p?.eventId ?? ""), type: String(p?.type ?? ""), employeeNo: String(p?.employeeNo ?? ""),
    payload: JSON.parse(JSON.stringify(p ?? {})), receivedAt: nowIso(), receivedById: actorId, status: "processed", ...extra,
  };
  hrEvents().push(e);
  persist();
  audit(actorId, `hr.event.${e.status}`, "hrEvent", e.id, { after: { eventId: e.eventId, type: e.type, caseId: e.caseId, error: e.error } });
  return e;
}
const dedupeKeyOf = (p: HrEventPayload) =>
  p.type === "hire" ? `hire:${p.employeeNo}:${p.departmentId ?? ""}:${(p.jobTitle ?? "").trim().toLowerCase()}` : `termination:${p.employeeNo}`;

export function handleHrEvent(payload: HrEventPayload, actorId: string) {
  try {
    if (!payload?.eventId?.trim()) fail("معرّف حدث الموارد البشرية إلزامي", "HR event id is required");
    if (!["hire", "termination"].includes(payload.type)) fail("نوع حدث غير مدعوم", "Unsupported HR event type");
    if (!payload.employeeNo?.trim()) fail("الرقم الوظيفي إلزامي", "Employee number is required");
    // unique event?  no → keep the existing request
    const prior = hrEvents().find((e) => e.eventId === payload.eventId && e.status === "processed");
    const key = dedupeKeyOf(payload);
    const existingCase = prior ? getCase(prior.caseId!) : hrCases().find((c) => c.dedupeKey === key && (c.status === "open" || payload.type === "hire"));
    if (existingCase) {
      const e = recordEvent(payload, actorId, { status: "duplicate", caseId: existingCase.id, ticketId: existingCase.ticketId, userId: existingCase.userId, duplicateOf: prior?.id });
      return { status: "duplicate" as const, event: e, case: existingCase };
    }
    const c = payload.type === "hire" ? onboard(payload, actorId, key) : offboard(payload, actorId, key);
    const e = recordEvent(payload, actorId, { status: "processed", caseId: c.id, ticketId: c.ticketId, userId: c.userId });
    return { status: "processed" as const, event: e, case: c };
  } catch (err: any) {
    recordEvent(payload, actorId, { status: "failed", error: err instanceof DomainError ? err.messageEn : String(err?.message ?? err) });
    throw err;
  }
}
provide("hr.handleEvent", handleHrEvent);

/** Simulate an HR system event from the /hr screen (managers/admin only). */
export function simulateHrEvent(actor: User, payload: HrEventPayload) {
  assertCan(actor, "hr.view", "hrEvent", "simulate");
  if (!hasRole(actor, "manager", "admin")) fail("المحاكاة متاحة للمدير فقط", "Only managers can simulate HR events");
  return handleHrEvent(payload, actor.id);
}

function integrationUser(): User {
  return getUser(INTEGRATION_USER) ?? getUser("u-admin")!;
}

function createLifecycleTicket(templateId: string, employee: User, form: Record<string, any>, subject: string): Ticket {
  const snap = { nameAr: employee.nameAr, nameEn: employee.nameEn, employeeNo: employee.employeeNo, departmentId: employee.departmentId, branchId: employee.branchId };
  return createTicket(integrationUser(), {
    templateId, form, subject, channel: "hr", skipAudienceCheck: true,
    extra: { beneficiaryId: employee.id, requesterSnapshot: snap, tags: ["hr"] },
  });
}

function onboard(p: HrEventPayload, actorId: string, key: string): HrCase {
  if (!p.nameEn?.trim() && !p.nameAr?.trim()) fail("اسم الموظف إلزامي", "Employee name is required");
  if (!p.departmentId || !getDept(p.departmentId)) fail("الإدارة غير موجودة", "Unknown department");
  if (!p.jobTitle?.trim()) fail("المسمى الوظيفي إلزامي", "Job title is required");
  if (!p.startDate || isNaN(new Date(p.startDate).getTime())) fail("تاريخ المباشرة غير صالح", "Invalid start date");
  const dept = getDept(p.departmentId)!;
  // create parent / profile: the employee record (requester role only)
  let emp = users().find((u) => u.employeeNo === p.employeeNo);
  if (!emp) {
    const id = `u-${p.employeeNo.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
    emp = {
      id: getUser(id) ? nextId("USR", 4) : id, username: (p.email?.split("@")[0] || `emp${p.employeeNo}`).toLowerCase(),
      nameAr: p.nameAr?.trim() || p.nameEn!.trim(), nameEn: p.nameEn?.trim() || p.nameAr!.trim(), email: p.email?.trim() || "",
      employeeNo: p.employeeNo, roles: ["requester"], departmentId: dept.id, branchId: getBranch(p.branchId) ? p.branchId! : "BR-RUH", teamIds: [],
      managerId: getUser(p.managerId) ? p.managerId : undefined, jobTitle: p.jobTitle.trim(), costCenter: dept.costCenter, approverGroups: [],
      status: "active", hireDate: p.startDate,
    };
    users().push(emp);
    persist();
    audit(actorId, "user.create.hr", "user", emp.id, { after: { employeeNo: emp.employeeNo, roles: emp.roles, departmentId: emp.departmentId } });
  } else if (emp.status !== "active") {
    const before = { status: emp.status };
    Object.assign(emp, { status: "active", departmentId: dept.id, jobTitle: p.jobTitle.trim(), hireDate: p.startDate });
    persist();
    audit(actorId, "user.rehire.hr", "user", emp.id, { before, after: { status: "active" } });
  }
  const prof = resolveProfile(dept.id, p.jobTitle);
  const ticket = createLifecycleTicket(
    "hr-onboarding", emp,
    { employee: emp.id, job: p.jobTitle, department: dept.nameEn, startDate: p.startDate, profile: prof?.profile ?? "Standard" },
    `Onboarding: ${emp.nameEn} (${emp.employeeNo})`,
  );
  const c: HrCase = {
    id: nextId("HRC", 4), type: "onboarding", eventId: p.eventId, dedupeKey: key, userId: emp.id, ticketId: ticket.id, profileId: prof?.id,
    profile: prof?.profile ?? "Standard", licenseBundle: prof?.licenseBundle ?? [], deviceType: prof?.deviceType ?? "laptop", status: "open", createdAt: nowIso(),
  };
  hrCases().push(c);
  for (const t of ticketTasks(ticket.id)) {
    t.kind = "onboarding";
    t.meta = { ...(t.meta ?? {}), hrCaseId: c.id };
    if (t.key === "license") {
      t.meta.licenseBundle = c.licenseBundle;
      t.description = `${t.description ?? ""} — ${c.licenseBundle!.join(", ")}`;
    }
    if (t.key === "hardware") checkInventory(t, c);
  }
  persist();
  audit(actorId, "hr.case.create", "hrCase", c.id, { after: c });
  return c;
}

function offboard(p: HrEventPayload, actorId: string, key: string): HrCase {
  const emp = users().find((u) => u.employeeNo === p.employeeNo) ?? fail("الموظف غير موجود في النظام", "Employee not found");
  if (emp.status !== "active") fail("الموظف منتهية خدمته مسبقًا", "Employee is already terminated");
  if (!p.lastDay || isNaN(new Date(p.lastDay).getTime())) fail("آخر يوم عمل غير صالح", "Invalid last working day");
  const lic = query<{ id: string; label: string }[]>("licenses.activeAssignments", emp.id) ?? [];
  const ticket = createLifecycleTicket(
    "hr-offboarding", emp,
    { employee: emp.id, lastDay: p.lastDay, accounts: lic.map((l) => l.label).join(", ") || "AD, Email", reason: p.reason?.trim() || "HR termination event" },
    `Offboarding: ${emp.nameEn} (${emp.employeeNo})`,
  );
  const c: HrCase = { id: nextId("HRC", 4), type: "offboarding", eventId: p.eventId, dedupeKey: key, userId: emp.id, ticketId: ticket.id, status: "open", createdAt: nowIso() };
  hrCases().push(c);
  for (const t of ticketTasks(ticket.id)) {
    t.kind = "offboarding";
    t.meta = { ...(t.meta ?? {}), hrCaseId: c.id };
    if (t.key === "licenses") t.meta.revokeOnStart = true;
    if (t.key === "assets") t.meta.custodyGate = true;
    if (t.key === "archive") t.meta.wipeApprovalRequired = true;
  }
  persist();
  audit(actorId, "hr.case.create", "hrCase", c.id, { after: c });
  return c;
}

/** BR-11-02: inventory is checked before custody; result recorded on the hardware task. */
export function checkInventory(t: Task, c: HrCase) {
  const available = query<number>("assets.availableCount", c.deviceType);
  t.meta = { ...(t.meta ?? {}), inventory: { checkedAt: nowIso(), deviceType: c.deviceType, available: available ?? null, provider: hasProvider("assets.availableCount") } };
  if (available === 0) {
    const ticket = getTicket(c.ticketId);
    notify([getTeam(t.teamId)?.managerId], "hr.inventory_shortage", `No stock for ${c.deviceType} (${c.ticketId})`, `Onboarding ${c.ticketId} needs a ${c.deviceType}; inventory shows 0 available.`, { ticketId: ticket?.id });
  }
  persist();
  return available;
}

// ---------------------------------------------------------------- task reactions & guards
on("task.started", "hr.lifecycle", ({ task, actorId }: { task: Task; actorId: string }) => {
  const c = getCase(task.meta?.hrCaseId);
  if (!c) return;
  if (task.meta?.revokeOnStart && !task.meta.revokedAt) {
    const actor = getUser(actorId)!;
    const n = query<number>("licenses.revokeAllForUser", actor, c.userId, `Offboarding ${c.ticketId}`, c.ticketId);
    task.meta.revokedAt = nowIso();
    task.meta.revokedCount = n ?? null;
    logEvent(c.ticketId, actorId, "hr.licenses_revoked", { note: n === undefined ? "licenses module not available" : `${n} license(s) revoked` });
    persist();
  }
  if (task.key === "hardware" && c.type === "onboarding") checkInventory(task, c);
});

addGuard("task.complete", "hr.lifecycle", ({ task }: { task: Task }) => {
  const c = getCase(task.meta?.hrCaseId);
  if (!c) return;
  if (task.meta?.wipeApprovalRequired && !task.meta.wipeApproval)
    fail("مسح الجهاز يتطلب موافقة منفصلة (المعتمد والسبب) قبل الإكمال", "Device wipe requires a separate approval (approver & reason) before completion");
  if (task.meta?.custodyGate) {
    const open = query<number>("assets.openCustodyCount", c.userId) ?? 0;
    if (open > 0) fail(`لم تُسترجع جميع العهد (${open} مفتوحة)؛ يبقى الطلب معلقًا حتى الاسترجاع أو اعتماد استثناء`, `Custody not fully returned (${open} open); request stays pending until returned or an exception is approved`);
  }
  if (task.key === "hardware" && c.type === "onboarding") {
    const avail = checkInventory(task, c);
    if (avail === 0) fail("لا يوجد مخزون متاح لنوع الجهاز المطلوب", "No inventory available for the required device type");
  }
});

/** Separate, explicit permission for device wipe (BR-11-03). Approver must be a manager other than the executor. */
export function approveWipe(actor: User, taskId: string, reason: string) {
  const t = find<Task>("tasks", taskId) ?? fail("المهمة غير موجودة", "Task not found");
  if (!t.meta?.wipeApprovalRequired) fail("هذه المهمة لا تتطلب موافقة مسح", "This task does not require a wipe approval");
  if (!hasRole(actor, "manager", "admin") || !can(actor, "approval.decide")) fail("موافقة المسح متاحة للمدير المخول فقط", "Only an authorized manager can approve a wipe");
  if (t.assigneeId === actor.id) fail("لا يجوز لمنفذ المهمة اعتماد المسح بنفسه", "The task executor cannot approve their own wipe");
  if (!reason?.trim()) fail("سبب الموافقة إلزامي", "An approval reason is required");
  if (t.meta.wipeApproval) fail("تم اعتماد المسح مسبقًا", "Wipe already approved");
  t.meta.wipeApproval = { approverId: actor.id, reason: reason.trim(), at: nowIso() };
  persist();
  audit(actor.id, "hr.wipe.approve", "task", t.id, { after: t.meta.wipeApproval });
  if (t.ticketId) logEvent(t.ticketId, actor.id, "hr.wipe_approved", { note: reason.trim() });
}

// ---------------------------------------------------------------- completion gate (flow 22)
export function gateStatus(c: HrCase) {
  const list = ticketTasks(c.ticketId);
  const notDone = list.filter((t) => t.status !== "Done");
  const openCustody = c.type === "offboarding" ? query<number>("assets.openCustodyCount", c.userId) ?? 0 : 0;
  const reasons: string[] = [];
  if (!list.length) reasons.push("No tasks");
  if (notDone.length) reasons.push(`${notDone.length} task(s) not complete: ${notDone.map((t) => t.key ?? t.id).join(", ")}`);
  if (openCustody > 0) reasons.push(`${openCustody} custody item(s) not returned`);
  return { passes: !!c.exception || reasons.length === 0, reasons, openCustody, tasks: list };
}

export function evaluateGate(caseId: string, actorId = "system") {
  const c = getCase(caseId);
  if (!c || c.status !== "open") return c;
  const g = gateStatus(c);
  if (!g.passes) {
    c.pendingReasons = g.reasons; // incomplete → keep pending
    persist();
    return c;
  }
  c.status = "completed";
  c.completedAt = nowIso();
  c.pendingReasons = [];
  c.result = {
    outcome: c.exception ? "completed_with_exception" : "completed", tasksDone: g.tasks.filter((t) => t.status === "Done").length,
    tasksCancelled: g.tasks.filter((t) => t.status === "Cancelled").length, openCustody: g.openCustody, at: nowIso(),
  };
  const emp = getUser(c.userId);
  if (c.type === "offboarding" && emp && emp.status !== "terminated") {
    emp.status = "terminated";
    audit(actorId, "user.terminate.hr", "user", emp.id, { before: { status: "active" }, after: { status: "terminated" } });
  }
  resolveTicket(c, actorId);
  // update HR: notify the HR group with the result
  const hr = Array.from(new Set([...usersWithGroup("hr").map((u) => u.id), "u-hr"]));
  const label = c.type === "onboarding" ? "Onboarding" : "Offboarding";
  notify(hr, `hr.${c.type}.completed`, `${label} completed: ${emp?.nameEn ?? c.userId}`,
    `${label} request ${c.ticketId} finished (${c.result.outcome}). Tasks done: ${c.result.tasksDone}, cancelled: ${c.result.tasksCancelled}, open custody: ${c.result.openCustody}.${c.exception ? ` Exception: ${c.exception.reason}` : ""}`,
    { ticketId: c.ticketId, link: `/hr/${c.id}` });
  c.hrNotifiedAt = nowIso();
  persist();
  audit(actorId, "hr.case.complete", "hrCase", c.id, { after: c.result });
  emit("hr.case.completed", { case: c });
  return c;
}

function resolveTicket(c: HrCase, actorId: string) {
  const t = getTicket(c.ticketId);
  if (!t || ["Resolved", "Closed", "Rejected", "Cancelled"].includes(t.status)) return;
  if (ticketTasks(t.id).some((k) => !["Done", "Cancelled"].includes(k.status))) return;
  const from = t.status;
  sla.tick(t);
  t.status = "Resolved";
  t.resolvedAt = nowIso();
  t.resolution = c.exception ? `Lifecycle tasks completed with approved exception: ${c.exception.reason}` : "All lifecycle tasks completed; HR notified";
  t.resolutionHistory.push({ resolvedAt: t.resolvedAt, resolution: t.resolution });
  sla.stopResolution(t);
  t.version += 1;
  t.updatedAt = nowIso();
  logEvent(t.id, actorId, "status", { from, to: "Resolved", note: t.resolution });
  audit(actorId, "ticket.status", "ticket", t.id, { before: { status: from }, after: { status: "Resolved", reason: "hr.gate" } });
  persist();
  emit("ticket.status", { ticket: t, from, to: "Resolved", actorId });
}

/** Manager approves an exception (e.g. device not returned) so the request can close and HR be notified. */
export function approveException(actor: User, caseId: string, reason: string) {
  const c = getCase(caseId) ?? fail("الحالة غير موجودة", "Case not found");
  if (!hasRole(actor, "manager", "admin") || !can(actor, "hr.view")) fail("اعتماد الاستثناء متاح للمدير فقط", "Only a manager can approve an exception");
  if (c.status !== "open") fail("الحالة مكتملة", "Case already completed");
  if (!reason?.trim()) fail("سبب الاستثناء إلزامي", "An exception reason is required");
  c.exception = { byId: actor.id, reason: reason.trim(), at: nowIso() };
  persist();
  audit(actor.id, "hr.exception.approve", "hrCase", c.id, { after: c.exception });
  logEvent(c.ticketId, actor.id, "hr.exception_approved", { note: reason.trim() });
  for (const t of ticketTasks(c.ticketId)) if (!["Done", "Cancelled"].includes(t.status)) cancelTask(actor, t.id, `Exception approved: ${reason.trim()}`);
  return evaluateGate(c.id, actor.id);
}

on("task.completed", "hr.gate", ({ task, actorId }: { task: Task; actorId: string }) => {
  const c = caseForTicket(task.ticketId);
  if (c && c.status === "open" && !c.exception) evaluateGate(c.id, actorId);
});
registerJob("hr.gate", () => {
  for (const c of hrCases()) if (c.status === "open") evaluateGate(c.id, "system");
});

// ---------------------------------------------------------------- profile / datasets / demo
registerProfileSection({
  key: "access",
  order: 30,
  title: (lang) => (lang === "ar" ? "التجهيز وإنهاء الخدمة" : "Access lifecycle (onboarding / offboarding)"),
  rows: (userId, viewer, lang) => {
    if (viewer.id !== userId && !can(viewer, "hr.view") && !can(viewer, "ticket.view.all")) return [];
    return casesForUser(userId).map((c) => ({
      label: `${c.type === "onboarding" ? (lang === "ar" ? "تجهيز" : "Onboarding") : lang === "ar" ? "إنهاء خدمة" : "Offboarding"} · ${c.ticketId}`,
      value: `${c.profile ? c.profile + " · " : ""}${c.status === "completed" ? (lang === "ar" ? "مكتمل" : "Completed") : lang === "ar" ? "قيد التنفيذ" : "In progress"}`,
      href: can(viewer, "hr.view") ? `/hr/${c.id}` : `/tickets/${c.ticketId}`,
      status: c.status === "completed" ? "Done" : "Open",
    }));
  },
});

registerDataset({
  key: "hr_events", labelAr: "أحداث الموارد البشرية", labelEn: "HR events", permission: "hr.view",
  columns: [
    { key: "id", labelAr: "المعرف", labelEn: "ID", type: "string" },
    { key: "eventId", labelAr: "معرف الحدث", labelEn: "Event ID", type: "string" },
    { key: "type", labelAr: "النوع", labelEn: "Type", type: "string" },
    { key: "employeeNo", labelAr: "الرقم الوظيفي", labelEn: "Employee no.", type: "string" },
    { key: "status", labelAr: "حالة المعالجة", labelEn: "Processing status", type: "string" },
    { key: "ticketId", labelAr: "الطلب", labelEn: "Request", type: "string" },
    { key: "caseStatus", labelAr: "حالة الإجراء", labelEn: "Case status", type: "string" },
    { key: "receivedAt", labelAr: "تاريخ الاستلام", labelEn: "Received", type: "date" },
  ],
  rows: (user) => (can(user, "hr.view") ? hrEvents().map((e) => ({
    id: e.id, eventId: e.eventId, type: e.type, employeeNo: e.employeeNo, status: e.status, ticketId: e.ticketId ?? "",
    caseStatus: e.caseId ? getCase(e.caseId)?.status ?? "" : "", receivedAt: e.receivedAt,
  })) : []),
  link: (r) => (r.ticketId ? `/tickets/${r.ticketId}` : undefined),
});

registerDemo("hr", () => {
  const r = handleHrEvent({
    eventId: "HR-EVT-1001", type: "hire", employeeNo: "E-2051", nameAr: "فيصل العمري", nameEn: "Faisal Alomari", email: "faisal.alomari@bcare.example",
    departmentId: "D-SALES", branchId: "BR-RUH", jobTitle: "Corporate Sales Executive", managerId: "u-linemgr", startDate: nowIso().slice(0, 10),
  }, "system");
  const sp = getUser("u-sp1")!;
  const list = ticketTasks(r.case.ticketId);
  const ad = list.find((t) => t.key === "ad")!;
  const hw = list.find((t) => t.key === "hardware")!;
  const base = Date.parse(nowIso());
  logWork(sp, { taskId: ad.id, minutes: 30, startedAt: new Date(base - 4 * 3600_000).toISOString(), note: "Created AD account and groups" });
  logWork(sp, { taskId: hw.id, minutes: 45, startedAt: new Date(base - 2 * 3600_000).toISOString(), note: "Checked stock and imaged laptop", evidence: "Imaging log #IMG-77" });
});

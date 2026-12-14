/**
 * Incidents (Module 06): incidents are tickets of kind "incident" with their own detection /
 * restoration times and affected CIs (BR-06-01), major-incident handling with lead, child incidents,
 * stakeholder updates and a mandatory post-incident review before closure (BR-06-02, flow 12),
 * and non-closing links to problems, changes and knowledge (BR-06-03, flow 11).
 */
import { col, persist } from "../db";
import { nowIso, minutesBetween } from "../clock";
import { audit } from "../audit";
import { assertCan, can } from "../rbac";
import { fail } from "../errors";
import { addGuard } from "../hooks";
import { notify } from "../notify";
import { getUser, userName, usersWithGroup } from "../directory";
import { registerDataset } from "../registry";
import type { Ticket, User } from "../types";
import { TERMINAL_STATUSES } from "../types";
import * as sla from "./sla";
import { addComment, assign, canWork, createTicket, getTicket, logEvent, mustTicket, tickets, transition, visibleTickets } from "./tickets";
import { getCi } from "./cmdb";
import { registerDemo } from "../seed/demo";

export const incidents = () => tickets().filter((t) => t.kind === "incident");
export function visibleIncidents(user: User) {
  return visibleTickets(user).filter((t) => t.kind === "incident");
}
export function mustIncident(id: string): Ticket {
  const t = mustTicket(id);
  if (t.kind !== "incident") fail("السجل ليس حادثًا", "Record is not an incident");
  t.incident ??= { detectedAt: t.createdAt, affectedCiIds: [] };
  return t;
}
const isOpen = (t: Ticket) => !TERMINAL_STATUSES.includes(t.status);
function touch(t: Ticket) {
  t.version += 1;
  t.updatedAt = nowIso();
}
function assertIncidentStaff(actor: User, t: Ticket) {
  assertCan(actor, "incident.manage", "ticket", t.id);
  if (!canWork(actor, t) && !can(actor, "incident.major") && t.incident?.majorLeadId !== actor.id) fail("الإجراء متاح لمالك الحادث أو مدير الفريق", "Only the incident owner or team manager can do this");
}

/** Programmatic incident creation (monitoring, integrations, tests). */
export function createIncident(actor: User, input: { subject: string; description: string; category?: string; service?: string; impact?: "High" | "Medium" | "Low"; urgency?: "High" | "Medium" | "Low"; detectedAt?: string; ciIds?: string[]; channel?: Ticket["channel"] }) {
  const impact = input.impact ?? "Medium";
  const urgency = input.urgency ?? "Medium";
  return createTicket(actor, {
    templateId: "support-incident", subject: input.subject, channel: input.channel ?? "portal", skipAudienceCheck: true,
    form: { category: input.category ?? "Software", affectedService: input.service ?? (input.ciIds?.[0] ? getCi(input.ciIds[0])?.name : "") ?? "Service", impact, urgency, description: input.description },
    extra: { incident: { detectedAt: input.detectedAt ?? nowIso(), affectedCiIds: (input.ciIds ?? []).filter((id) => getCi(id)) } },
  });
}

// ------------------------------------------------------------------ BR-06-01
export function setDetectedAt(actor: User, id: string, detectedAt: string) {
  const t = mustIncident(id);
  assertIncidentStaff(actor, t);
  if (isNaN(new Date(detectedAt).getTime())) fail("وقت غير صالح", "Invalid time");
  if (detectedAt > nowIso()) fail("وقت الاكتشاف لا يمكن أن يكون في المستقبل", "Detection time cannot be in the future");
  const before = { detectedAt: t.incident!.detectedAt };
  t.incident!.detectedAt = new Date(detectedAt).toISOString();
  touch(t);
  logEvent(t.id, actor.id, "incident.detected", { note: t.incident!.detectedAt });
  audit(actor.id, "incident.detected_at", "ticket", t.id, { before, after: { detectedAt: t.incident!.detectedAt } });
  persist();
}

export function setAffectedCis(actor: User, id: string, ciIds: string[]) {
  const t = mustIncident(id);
  assertIncidentStaff(actor, t);
  if (!isOpen(t)) fail("الحادث مغلق", "Incident is closed");
  const ids = Array.from(new Set(ciIds.filter(Boolean)));
  for (const c of ids) if (!getCi(c)) fail(`عنصر التكوين ${c} غير موجود`, `CI ${c} not found`);
  const before = { affectedCiIds: t.incident!.affectedCiIds };
  t.incident!.affectedCiIds = ids;
  touch(t);
  logEvent(t.id, actor.id, "incident.cis", { note: ids.join(", ") });
  audit(actor.id, "incident.affected_cis", "ticket", t.id, { before, after: { affectedCiIds: ids } });
  persist();
}

/** Flow 11 "service restored? → record RestoredAt": stops the restore clock (separate from closing). */
export function recordRestoration(actor: User, id: string, restoredAt?: string, note?: string) {
  const t = mustIncident(id);
  assertIncidentStaff(actor, t);
  if (!isOpen(t)) fail("الحادث مغلق", "Incident is closed");
  if (t.incident!.restoredAt) fail("تم تسجيل الاستعادة مسبقًا", "Restoration already recorded");
  const at = restoredAt ? new Date(restoredAt).toISOString() : nowIso();
  if (isNaN(new Date(at).getTime())) fail("وقت غير صالح", "Invalid time");
  if (at > nowIso()) fail("وقت الاستعادة لا يمكن أن يكون في المستقبل", "Restoration time cannot be in the future");
  if (at < t.incident!.detectedAt) fail("وقت الاستعادة قبل وقت الاكتشاف", "Restoration cannot precede detection");
  t.incident!.restoredAt = at;
  sla.stopResolution(t);
  touch(t);
  logEvent(t.id, actor.id, "incident.restored", { note: note ? `${at} – ${note}` : at });
  audit(actor.id, "incident.restore", "ticket", t.id, { after: { restoredAt: at, note } });
  if (t.incident!.isMajor) {
    // children share the outage: propagate restoration to open children without a time yet
    for (const c of childIncidents(t.id)) if (!c.incident!.restoredAt && isOpen(c)) {
      c.incident!.restoredAt = at;
      sla.stopResolution(c);
      touch(c);
      logEvent(c.id, actor.id, "incident.restored", { note: `${at} (from major ${t.id})` });
    }
    notify(stakeholders(t), "incident.major.restored", `Service restored: ${t.id}`, `${t.subject} – service restored at ${at}.`, { ticketId: t.id });
  }
  persist();
  return t;
}

export function mttrMinutes(t: Ticket) {
  return t.incident?.restoredAt ? minutesBetween(t.incident.detectedAt, t.incident.restoredAt) : undefined;
}

// ------------------------------------------------------------------ BR-06-02 major incidents (flow 12)
export function childIncidents(majorId: string) {
  return incidents().filter((t) => t.incident?.parentMajorId === majorId);
}
export function stakeholders(t: Ticket): string[] {
  const ids = new Set<string>([t.requesterId, t.incident?.majorLeadId ?? "", t.assigneeId ?? "", ...usersWithGroup("it_manager").map((u) => u.id), ...usersWithGroup("service_owner").map((u) => u.id)]);
  for (const c of childIncidents(t.id)) ids.add(c.requesterId);
  ids.delete("");
  return Array.from(ids);
}

export function declareMajor(actor: User, id: string, input: { leadId: string; ciIds?: string[]; reason: string }) {
  const t = mustIncident(id);
  assertCan(actor, "incident.major", "ticket", t.id);
  if (!isOpen(t) || t.status === "Resolved") fail("لا يمكن إعلان حادث مغلق أو محلول كحادث رئيسي", "A closed or resolved incident cannot be declared major");
  if (t.incident!.isMajor) fail("الحادث معلن كحادث رئيسي مسبقًا", "Incident is already major");
  if (t.incident!.parentMajorId) fail("الحادث مرتبط بحادث رئيسي آخر", "Incident is a child of another major incident");
  if (!input.reason?.trim()) fail("سبب الإعلان مطلوب", "A declaration reason is required");
  const lead = getUser(input.leadId);
  if (!lead || lead.status !== "active" || !can(lead, "incident.manage")) fail("قائد الحادث يجب أن يكون موظف تقنية مخول", "The lead must be an authorized IT staff member");
  const before = { ...t.incident };
  t.incident!.isMajor = true;
  t.incident!.majorLeadId = lead.id;
  t.incident!.declaredAt = nowIso();
  t.incident!.declaredById = actor.id;
  t.incident!.stakeholderUpdates ??= [];
  if (input.ciIds?.length) {
    for (const c of input.ciIds) if (!getCi(c)) fail(`عنصر التكوين ${c} غير موجود`, `CI ${c} not found`);
    t.incident!.affectedCiIds = Array.from(new Set([...t.incident!.affectedCiIds, ...input.ciIds]));
  }
  if (t.priority !== "Critical") {
    t.priorityOverride = { byId: actor.id, reason: `Major incident: ${input.reason}`, at: nowIso(), computed: t.priority };
    t.priority = "Critical";
    sla.retarget(t);
  }
  if (!t.tags.includes("major")) t.tags.push("major");
  touch(t);
  logEvent(t.id, actor.id, "incident.major", { note: `Lead ${lead.nameEn}: ${input.reason}` });
  audit(actor.id, "incident.major.declare", "ticket", t.id, { before, after: t.incident });
  notify(stakeholders(t), "incident.major.declared", `MAJOR INCIDENT ${t.id}`, `${t.subject}. Lead: ${lead.nameEn}. ${input.reason}`, { ticketId: t.id, channels: ["inapp", "email", "teams"] });
  persist();
  return t;
}

export function linkChild(actor: User, majorId: string, childId: string) {
  const m = mustIncident(majorId);
  assertCan(actor, "incident.manage", "ticket", m.id);
  if (!m.incident!.isMajor) fail("الحادث ليس رئيسيًا", "Parent is not a major incident");
  if (majorId === childId) fail("لا يمكن ربط الحادث بنفسه", "Cannot link an incident to itself");
  const c = mustIncident(childId);
  if (c.incident!.isMajor) fail("لا يمكن ربط حادث رئيسي كفرعي", "A major incident cannot be a child");
  if (c.incident!.parentMajorId && c.incident!.parentMajorId !== majorId) fail("الحادث مرتبط بحادث رئيسي آخر", "Already linked to another major incident");
  if (!isOpen(c)) fail("الحادث الفرعي مغلق", "Child incident is closed");
  c.incident!.parentMajorId = majorId;
  if (!c.links.some((l) => l.type === "major" && l.id === majorId)) c.links.push({ type: "major", id: majorId });
  if (!m.links.some((l) => l.type === "child" && l.id === childId)) m.links.push({ type: "child", id: childId });
  if (m.incident!.restoredAt && !c.incident!.restoredAt) { c.incident!.restoredAt = m.incident!.restoredAt; sla.stopResolution(c); }
  touch(c);
  touch(m);
  logEvent(m.id, actor.id, "incident.child", { note: childId });
  logEvent(c.id, actor.id, "incident.parent", { note: majorId });
  audit(actor.id, "incident.major.link_child", "ticket", m.id, { after: { childId } });
  addComment(actor, c.id, `This incident is part of major incident ${m.id}. Updates will follow.`, "public", "system");
  persist();
}

export function stakeholderUpdate(actor: User, id: string, text: string) {
  const t = mustIncident(id);
  if (!t.incident!.isMajor) fail("التحديثات الدورية للحوادث الرئيسية", "Stakeholder updates are for major incidents");
  if (t.incident!.majorLeadId !== actor.id && !can(actor, "incident.major")) fail("التحديثات متاحة لقائد الحادث أو المدير", "Only the incident lead or a manager can issue updates");
  if (!text?.trim()) fail("نص التحديث مطلوب", "Update text is required");
  if (t.status === "Closed") fail("الحادث مغلق", "Incident is closed");
  const u = { at: nowIso(), byId: actor.id, text: text.trim() };
  (t.incident!.stakeholderUpdates ??= []).push(u);
  touch(t);
  logEvent(t.id, actor.id, "incident.update", { note: u.text });
  audit(actor.id, "incident.major.update", "ticket", t.id, { after: u });
  notify(stakeholders(t), "incident.major.update", `Update on ${t.id}`, u.text, { ticketId: t.id });
  for (const c of childIncidents(t.id)) if (isOpen(c)) addComment(actor, c.id, `[Major incident ${t.id}] ${u.text}`, "public", "system");
  persist();
  return u;
}

export function completePir(actor: User, id: string, input: { summary: string; rootCause: string; actions: string }) {
  const t = mustIncident(id);
  if (!t.incident!.isMajor) fail("المراجعة بعد الحادث مطلوبة للحوادث الرئيسية", "PIR applies to major incidents");
  if (t.incident!.majorLeadId !== actor.id && !can(actor, "incident.major")) fail("المراجعة متاحة لقائد الحادث أو المدير", "Only the incident lead or a manager can complete the PIR");
  if (!t.incident!.restoredAt) fail("لا يمكن إكمال المراجعة قبل استعادة الخدمة", "PIR cannot be completed before the service is restored");
  if (!input.summary?.trim() || !input.rootCause?.trim() || !input.actions?.trim()) fail("الملخص والسبب الجذري والإجراءات مطلوبة", "Summary, root cause and actions are required");
  t.incident!.pir = { completedAt: nowIso(), byId: actor.id, summary: input.summary.trim(), rootCause: input.rootCause.trim(), actions: input.actions.trim() };
  touch(t);
  logEvent(t.id, actor.id, "incident.pir", { note: "Post-incident review completed" });
  audit(actor.id, "incident.pir.complete", "ticket", t.id, { after: t.incident!.pir });
  persist();
}

// closure guard (flow 12: PIR complete? no → block closure)
addGuard("ticket.transition", "incidents.major-pir", ({ ticket, to }: { ticket: Ticket; to: string }) => {
  if (ticket.kind !== "incident" || to !== "Closed") return;
  if (ticket.incident?.isMajor && !ticket.incident.pir?.completedAt) fail("لا يمكن إغلاق حادث رئيسي قبل اكتمال المراجعة بعد الحادث (PIR)", "A major incident cannot be closed before the post-incident review is complete");
  const openChildren = childIncidents(ticket.id).filter((c) => !TERMINAL_STATUSES.includes(c.status) && c.status !== "Resolved");
  if (ticket.incident?.isMajor && openChildren.length) fail(`يوجد ${openChildren.length} حوادث فرعية غير محلولة`, `${openChildren.length} child incident(s) are not resolved yet`);
});

// ------------------------------------------------------------------ BR-06-03 links (never auto-close)
export function linkIncident(actor: User, id: string, type: "problem" | "change" | "kb", targetId: string) {
  const t = mustIncident(id);
  assertCan(actor, "incident.manage", "ticket", t.id);
  if (!targetId?.trim()) fail("المعرف مطلوب", "Target id is required");
  if (type === "change" && getTicket(targetId)?.kind !== "change") fail("طلب التغيير غير موجود", "Change not found");
  if (type === "problem" && !require_("problems").find((p: any) => p.id === targetId)) fail("المشكلة غير موجودة", "Problem not found");
  if (type === "kb" && !require_("kbArticles").find((a: any) => a.id === targetId)) fail("المقال غير موجود", "Article not found");
  if (!t.links.some((l) => l.type === type && l.id === targetId)) t.links.push({ type, id: targetId });
  if (type === "change") {
    const c = getTicket(targetId)!;
    if (!c.links.some((l) => l.type === "incident" && l.id === t.id)) c.links.push({ type: "incident", id: t.id });
  }
  touch(t);
  logEvent(t.id, actor.id, "linked", { note: `${type}:${targetId}` });
  audit(actor.id, "incident.link", "ticket", t.id, { after: { type, targetId } });
  persist();
}
const require_ = (name: string) => col<any>(name);

// ------------------------------------------------------------------ reports
registerDataset({
  key: "itsm.incidents", labelAr: "الحوادث", labelEn: "Incidents", permission: "reports.view.own",
  columns: [
    { key: "id", labelAr: "الرقم", labelEn: "ID", type: "string" }, { key: "subject", labelAr: "الموضوع", labelEn: "Subject", type: "string" },
    { key: "status", labelAr: "الحالة", labelEn: "Status", type: "string" }, { key: "priority", labelAr: "الأولوية", labelEn: "Priority", type: "string" },
    { key: "major", labelAr: "رئيسي", labelEn: "Major", type: "boolean" }, { key: "channel", labelAr: "القناة", labelEn: "Channel", type: "string" },
    { key: "team", labelAr: "الفريق", labelEn: "Team", type: "string" }, { key: "assignee", labelAr: "المسند إليه", labelEn: "Assignee", type: "string" },
    { key: "affectedCis", labelAr: "العناصر المتأثرة", labelEn: "Affected CIs", type: "string" },
    { key: "detectedAt", labelAr: "وقت الاكتشاف", labelEn: "Detected at", type: "date" }, { key: "restoredAt", labelAr: "وقت الاستعادة", labelEn: "Restored at", type: "date" },
    { key: "resolvedAt", labelAr: "وقت الحل", labelEn: "Resolved at", type: "date" }, { key: "closedAt", labelAr: "وقت الإغلاق", labelEn: "Closed at", type: "date" },
    { key: "mttrMin", labelAr: "زمن الاستعادة (دقيقة)", labelEn: "Time to restore (min)", type: "number" }, { key: "slaBreached", labelAr: "تجاوز SLA", labelEn: "SLA breached", type: "boolean" },
    { key: "pirDone", labelAr: "اكتملت المراجعة", labelEn: "PIR done", type: "boolean" },
  ],
  rows: (user) => visibleIncidents(user).map((t) => ({
    id: t.id, subject: t.subject, status: t.status, priority: t.priority, major: !!t.incident?.isMajor, channel: t.channel, team: t.teamId ?? "", assignee: userName(t.assigneeId, "en"),
    affectedCis: (t.incident?.affectedCiIds ?? []).map((c) => getCi(c)?.name ?? c).join("; "),
    detectedAt: t.incident?.detectedAt, restoredAt: t.incident?.restoredAt ?? "", resolvedAt: t.resolvedAt ?? "", closedAt: t.closedAt ?? "",
    mttrMin: mttrMinutes(t) ?? "", slaBreached: !!t.sla?.breached, pirDone: !!t.incident?.pir?.completedAt,
  })),
  link: (r) => `/incidents/${r.id}`,
});

registerDemo("incidents-major", () => {
  const u = (id: string) => getUser(id)!;
  const ci = (ext: string) => col<any>("cis").find((c) => c.externalId === ext)?.id as string | undefined;
  const vpnCi = ci("svc-vpn");
  const major = createIncident(u("u-emp1"), { subject: "VPN outage – remote users cannot connect", description: "All remote users disconnected from corporate VPN", category: "Network", service: "VPN", impact: "High", urgency: "High", ciIds: vpnCi ? [vpnCi] : [] });
  const child = createIncident(u("u-emp2"), { subject: "Cannot connect to VPN from Jeddah", description: "VPN client times out", category: "Network", service: "VPN", impact: "Low", urgency: "High", ciIds: vpnCi ? [vpnCi] : [] });
  assign(u("u-supmgr"), major.id, "u-sp1");
  transition(u("u-sp1"), major.id, "InProgress");
  declareMajor(u("u-itmgr"), major.id, { leadId: "u-sp1", ciIds: [ci("fw-ruh-01")].filter(Boolean) as string[], reason: "Company-wide remote access outage" });
  linkChild(u("u-itmgr"), major.id, child.id);
  stakeholderUpdate(u("u-sp1"), major.id, "Firewall VPN gateway unresponsive; failover in progress. Next update in 30 minutes.");
  addComment(u("u-sp1"), major.id, "Investigating firewall cluster (internal).", "internal");
});

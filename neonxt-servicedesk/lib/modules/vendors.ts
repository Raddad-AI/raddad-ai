/**
 * Module 13 (part 1): vendors, vendor tickets, contracts & renewals, ERP purchase/invoice/payment references.
 * - BR-13-01 vendor tickets linked to internal requests/incidents (last reply + waiting state).
 * - BR-13-02/24 renewal alerts per settings, ONE renewal task per contract cycle, escalation (flow 25).
 * - BR-13-25 renewal review & decision through the approval matrix (lic-renew template), never recorded twice.
 * - BR-13-03/26 ERP references only (PR/PO/invoice/payment + statuses) – no amounts or budget entries here.
 */
import { col, find, nextId, persist } from "../db";
import { addDays, nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can } from "../rbac";
import { fail } from "../errors";
import { addGuard, on, registerJob } from "../hooks";
import { notify } from "../notify";
import { getUser, usersWithGroup } from "../directory";
import { provide, query, registerDataset } from "../registry";
import type { Task, Ticket, User } from "../types";
import { createTicket, getTicket, logEvent, tickets } from "./tickets";
import { createTask } from "./tasks";
import { registerDemo } from "../seed/demo";

// ------------------------------------------------------------------ types
export interface Vendor {
  id: string; name: string; nameAr: string; kind: string; contactName: string; email: string; phone: string;
  active: boolean; createdAt: string; updatedAt: string; history: { at: string; byId: string; before: any }[];
}
export interface ErpRefs {
  prRef?: string; prStatus?: string; poRef?: string; poStatus?: string; invoiceRef?: string; invoiceStatus?: string; paymentRef?: string; paymentStatus?: string; lastSyncAt?: string;
}
export interface RenewalDecision {
  id: string; contractId: string; cycleKey: string; ticketId: string; decision: "renew" | "downsize" | "cancel"; newQuantity?: number; noticeDate: string;
  reason: string; usageSnapshot: any; status: "pending_approval" | "approved" | "rejected"; recordedById: string; recordedAt: string; decidedAt?: string;
}
export interface Contract {
  id: string; vendorId: string; title: string; number: string; ownerId: string; startDate: string; endDate: string; renewalDate: string;
  billingCycle: "monthly" | "annual" | "perpetual"; currency: string; status: "active" | "cancelled_at_term" | "expired";
  alertDays: number[]; autoRenew: boolean; noticeDays: number; erp: ErpRefs; obligations: string;
  notifiedCycles: string[]; escalatedCycles: string[]; renewalTaskIds: string[]; decisions: RenewalDecision[];
  history: { at: string; byId: string; change: string; before: any; after: any }[]; createdAt: string; updatedAt: string;
}
export interface VendorTicket {
  id: string; vendorId: string; externalRef: string; subject: string; status: "open" | "waiting_vendor" | "waiting_internal" | "resolved" | "closed";
  linkedTicketIds: string[]; lastUpdateAt: string; lastReply?: string; lastReplyFrom?: "vendor" | "internal"; ownerId: string; createdAt: string;
  updates: { at: string; byId: string; from: "vendor" | "internal"; text: string; status: string }[];
}
export interface Purchase {
  id: string; kind: "license" | "device" | "service"; description: string; planId?: string; contractId?: string; quantity: number; vendorId?: string;
  ticketId?: string; requestIds: string[]; erp: ErpRefs; status: "pending_approval" | "approved" | "ordered" | "received" | "rejected" | "cancelled";
  receivedQty: number; receipts: { at: string; byId: string; quantity: number; documentRef: string }[]; createdById: string; createdAt: string; updatedAt: string;
}

export const vendors = () => col<Vendor>("vendors");
export const contracts = () => col<Contract>("contracts");
export const vendorTickets = () => col<VendorTicket>("vendorTickets");
export const purchases = () => col<Purchase>("purchases");
export const getVendor = (id?: string) => find<Vendor>("vendors", id);
export const getContract = (id?: string) => find<Contract>("contracts", id);
export const getPurchase = (id?: string) => find<Purchase>("purchases", id);
export const getVendorTicket = (id?: string) => find<VendorTicket>("vendorTickets", id);
/** Shared license/contract settings row (editable from Licenses › Catalog › Settings – BR-13-11). */
export const licSettings = () => col<any>("licSettings")[0] ?? {};

const DAY = 86400000;
export const daysTo = (iso?: string) => (iso ? Math.ceil((new Date(iso).getTime() - new Date(nowIso()).getTime()) / DAY) : Infinity);
const trimOr = (v: any, ar: string, en: string) => (String(v ?? "").trim() ? String(v).trim() : fail(ar, en));

// ------------------------------------------------------------------ vendors (BR-13-09)
export function saveVendor(actor: User, input: Partial<Vendor> & { name: string; nameAr: string }) {
  assertCan(actor, "vendor.manage", "vendor", input.id ?? "new");
  trimOr(input.name, "اسم المورد مطلوب", "Vendor name is required");
  trimOr(input.nameAr, "الاسم العربي مطلوب", "Arabic name is required");
  if (vendors().some((v) => v.id !== input.id && v.name.toLowerCase() === input.name.trim().toLowerCase())) fail("يوجد مورد بنفس الاسم", "A vendor with this name already exists");
  const fields = { name: input.name.trim(), nameAr: input.nameAr.trim(), kind: input.kind || "software", contactName: input.contactName ?? "", email: input.email ?? "", phone: input.phone ?? "" };
  if (input.id) {
    const v = getVendor(input.id) ?? fail("المورد غير موجود", "Vendor not found");
    const before = { ...v, history: undefined };
    v.history.push({ at: nowIso(), byId: actor.id, before });
    Object.assign(v, fields, { updatedAt: nowIso() });
    persist();
    audit(actor.id, "vendor.update", "vendor", v.id, { before, after: fields });
    return v;
  }
  const v: Vendor = { id: nextId("VEN", 4), ...fields, active: true, createdAt: nowIso(), updatedAt: nowIso(), history: [] };
  vendors().push(v);
  persist();
  audit(actor.id, "vendor.create", "vendor", v.id, { after: v });
  return v;
}
/** Vendors with history are never deleted – disabled for new use only (BR-13-12). */
export function setVendorActive(actor: User, id: string, active: boolean) {
  assertCan(actor, "vendor.manage", "vendor", id);
  const v = getVendor(id) ?? fail("المورد غير موجود", "Vendor not found");
  v.active = active;
  v.updatedAt = nowIso();
  persist();
  audit(actor.id, active ? "vendor.enable" : "vendor.disable", "vendor", id);
}

// ------------------------------------------------------------------ vendor tickets (BR-13-01)
export function createVendorTicket(actor: User, input: { vendorId: string; externalRef: string; subject: string; linkedTicketIds?: string[]; waiting?: "vendor" | "internal" }) {
  assertCan(actor, "vendor.ticket", "vendorTicket", "new");
  const v = getVendor(input.vendorId) ?? fail("المورد غير موجود", "Vendor not found");
  if (!v.active) fail("المورد معطل", "Vendor is disabled");
  const ref = trimOr(input.externalRef, "رقم تذكرة المورد مطلوب", "The vendor's ticket number is required");
  trimOr(input.subject, "الموضوع مطلوب", "Subject is required");
  if (vendorTickets().some((x) => x.vendorId === v.id && x.externalRef.toLowerCase() === ref.toLowerCase())) fail("رقم تذكرة المورد مسجل مسبقًا", "This vendor ticket number is already recorded");
  const vt: VendorTicket = {
    id: nextId("VT"), vendorId: v.id, externalRef: ref, subject: input.subject.trim(), status: input.waiting === "internal" ? "waiting_internal" : "waiting_vendor",
    linkedTicketIds: [], lastUpdateAt: nowIso(), ownerId: actor.id, createdAt: nowIso(), updates: [],
  };
  vendorTickets().push(vt);
  for (const tid of input.linkedTicketIds ?? []) linkVendorTicket(actor, vt.id, tid);
  persist();
  audit(actor.id, "vendorTicket.create", "vendorTicket", vt.id, { after: { vendorId: v.id, externalRef: ref, linked: vt.linkedTicketIds } });
  return vt;
}
export function linkVendorTicket(actor: User, id: string, ticketId: string) {
  assertCan(actor, "vendor.ticket", "vendorTicket", id);
  const vt = getVendorTicket(id) ?? fail("تذكرة المورد غير موجودة", "Vendor ticket not found");
  const t = getTicket(ticketId.trim()) ?? fail(`الطلب/الحادث ${ticketId} غير موجود`, `Request/incident ${ticketId} not found`);
  if (!vt.linkedTicketIds.includes(t.id)) vt.linkedTicketIds.push(t.id);
  if (!t.links.some((l) => l.type === "vendorTicket" && l.id === vt.id)) t.links.push({ type: "vendorTicket", id: vt.id });
  logEvent(t.id, actor.id, "linked", { note: `vendorTicket:${vt.id} (${getVendor(vt.vendorId)?.name} #${vt.externalRef})` });
  persist();
  audit(actor.id, "vendorTicket.link", "vendorTicket", vt.id, { after: { ticketId: t.id } });
}
/** Record a reply/update: keeps last reply, last update time and waiting state. */
export function addVendorTicketUpdate(actor: User, id: string, input: { from: "vendor" | "internal"; text: string; status?: VendorTicket["status"] }) {
  assertCan(actor, "vendor.ticket", "vendorTicket", id);
  const vt = getVendorTicket(id) ?? fail("تذكرة المورد غير موجودة", "Vendor ticket not found");
  if (vt.status === "closed") fail("تذكرة المورد مغلقة", "Vendor ticket is closed");
  const text = trimOr(input.text, "نص التحديث مطلوب", "Update text is required");
  const before = { status: vt.status, lastUpdateAt: vt.lastUpdateAt };
  // a reply from the vendor means we are now waiting on our side, and vice versa (unless set explicitly)
  vt.status = input.status ?? (input.from === "vendor" ? "waiting_internal" : "waiting_vendor");
  vt.lastUpdateAt = nowIso();
  vt.lastReply = text;
  vt.lastReplyFrom = input.from;
  vt.updates.push({ at: nowIso(), byId: actor.id, from: input.from, text, status: vt.status });
  for (const tid of vt.linkedTicketIds) logEvent(tid, actor.id, "vendor.update", { note: `${vt.externalRef}: ${vt.status}` });
  persist();
  audit(actor.id, "vendorTicket.update", "vendorTicket", vt.id, { before, after: { status: vt.status, from: input.from } });
  return vt;
}
provide("vendors.ticketsForRecord", (ticketId: string) =>
  vendorTickets().filter((v) => v.linkedTicketIds.includes(ticketId)).map((v) => ({
    id: v.id, label: `${getVendor(v.vendorId)?.name ?? v.vendorId} #${v.externalRef} – ${v.subject}`, status: v.status, lastUpdateAt: v.lastUpdateAt, lastReply: v.lastReply,
  })),
);

// ------------------------------------------------------------------ contracts (BR-13-02/26/28)
export function saveContract(actor: User, input: Partial<Contract> & { vendorId: string; title: string; number: string; ownerId: string; startDate: string; endDate: string }) {
  assertCan(actor, "contract.manage", "contract", input.id ?? "new");
  const v = getVendor(input.vendorId) ?? fail("المورد غير موجود", "Vendor not found");
  trimOr(input.title, "عنوان العقد مطلوب", "Contract title is required");
  trimOr(input.number, "رقم العقد مطلوب", "Contract number is required");
  if (!getUser(input.ownerId)) fail("مالك العقد غير موجود", "Contract owner not found");
  if (!input.startDate || !input.endDate || input.endDate <= input.startDate) fail("تاريخ النهاية يجب أن يكون بعد البداية", "End date must be after start date");
  if (contracts().some((c) => c.id !== input.id && c.number === input.number.trim())) fail("رقم العقد مستخدم", "Contract number already used");
  const fields = {
    vendorId: v.id, title: input.title.trim(), number: input.number.trim(), ownerId: input.ownerId, startDate: input.startDate, endDate: input.endDate,
    renewalDate: input.renewalDate || input.endDate, billingCycle: input.billingCycle ?? "annual", currency: input.currency ?? "SAR",
    alertDays: (input.alertDays ?? []).filter((n) => n > 0), noticeDays: input.noticeDays ?? 30, autoRenew: !!input.autoRenew, obligations: input.obligations ?? "",
  };
  if (input.id) {
    const c = getContract(input.id) ?? fail("العقد غير موجود", "Contract not found");
    const before = Object.fromEntries(Object.keys(fields).map((k) => [k, (c as any)[k]]));
    c.history.push({ at: nowIso(), byId: actor.id, change: "edit", before, after: fields });
    Object.assign(c, fields, { updatedAt: nowIso() });
    persist();
    audit(actor.id, "contract.update", "contract", c.id, { before, after: fields });
    return c;
  }
  const c: Contract = {
    id: nextId("CTR", 4), ...fields, status: "active", erp: {}, notifiedCycles: [], escalatedCycles: [], renewalTaskIds: [], decisions: [], history: [],
    createdAt: nowIso(), updatedAt: nowIso(),
  } as Contract;
  contracts().push(c);
  persist();
  audit(actor.id, "contract.create", "contract", c.id, { after: c });
  query("licenses.refreshTemplates", actor); // renewal request form lists active contracts
  return c;
}
const ERP_KEYS: (keyof ErpRefs)[] = ["prRef", "prStatus", "poRef", "poStatus", "invoiceRef", "invoiceStatus", "paymentRef", "paymentStatus"];
function cleanErp(input: Record<string, any>): ErpRefs {
  const out: ErpRefs = {};
  for (const k of ERP_KEYS) if (input[k] !== undefined && String(input[k]).trim() !== "") (out as any)[k] = String(input[k]).trim();
  // amounts are owned by ERP: refuse any attempt to record financial values here (BR-13-26)
  for (const k of Object.keys(input)) if (/amount|budget|total|price/i.test(k) && input[k] !== undefined && input[k] !== "") fail("المبالغ والمدفوعات مصدرها ERP ولا تُسجل هنا", "Amounts and payments are owned by ERP and cannot be recorded here");
  return out;
}
/** Link contract to ERP references (BR-13-26). */
export function setContractErp(actor: User, id: string, input: Record<string, any>) {
  assertCan(actor, "contract.manage", "contract", id);
  const c = getContract(id) ?? fail("العقد غير موجود", "Contract not found");
  const refs = cleanErp(input);
  const before = { ...c.erp };
  c.erp = { ...c.erp, ...refs, lastSyncAt: nowIso() };
  c.history.push({ at: nowIso(), byId: actor.id, change: "erp", before, after: c.erp });
  persist();
  audit(actor.id, "contract.erp", "contract", c.id, { before, after: c.erp });
  return c;
}
export const cycleKey = (c: Contract) => `${c.id}:${c.renewalDate.slice(0, 10)}`;
export const contractTasks = (c: Contract) => c.renewalTaskIds.map((id) => find<Task>("tasks", id)).filter(Boolean) as Task[];

/** Flow 25: evaluate renewal date → threshold reached → notify owner once → link/create ONE renewal task per cycle → escalate. */
export function renewalJob() {
  const s = licSettings();
  for (const c of contracts()) {
    if (c.status !== "active" || !c.renewalDate) continue;
    const left = daysTo(c.renewalDate);
    const thresholds = c.alertDays?.length ? c.alertDays : s.renewalAlertDays ?? [60, 30, 7];
    if (left > Math.max(...thresholds)) continue;
    const key = cycleKey(c);
    const vendor = getVendor(c.vendorId)?.name ?? "";
    if (!c.notifiedCycles.includes(key)) {
      c.notifiedCycles.push(key);
      notify([c.ownerId], "contract.renewal_due", `Renewal due in ${left} days: ${c.number}`, `${vendor} – ${c.title} renews on ${c.renewalDate.slice(0, 10)}. Review usage and record the renewal decision.`, { link: `/vendors/contracts/${c.id}` });
      audit("system", "contract.renewal.notified", "contract", c.id, { detail: key });
    }
    let task = col<Task>("tasks").find((t) => t.kind === "renewal" && t.cycleKey === key);
    if (!task) {
      task = createTask("system", {
        title: `Renewal: ${vendor} ${c.number}`, description: `مراجعة وتجديد العقد ${c.title}`, kind: "renewal", assigneeId: c.ownerId,
        dueAt: addDays(c.renewalDate, -(c.noticeDays ?? 0)), cycleKey: key, meta: { contractId: c.id },
        checklist: [{ text: "Review usage & unassigned seats", done: false }, { text: "Record renew/downsize/cancel decision", done: false }], evidenceRequired: false,
      });
    }
    if (!c.renewalTaskIds.includes(task.id)) c.renewalTaskIds.push(task.id);
    const escalation = s.escalationDays ?? 7;
    if (left <= escalation && !["Done", "Cancelled"].includes(task.status) && !c.escalatedCycles.includes(key)) {
      c.escalatedCycles.push(key);
      const owner = getUser(c.ownerId);
      notify([...usersWithGroup("it_manager").map((u) => u.id), owner?.managerId], "contract.renewal_escalated", `Renewal overdue risk: ${c.number}`, `Renewal task ${task.id} for ${vendor} ${c.number} is still open with ${left} days left.`, { link: `/vendors/contracts/${c.id}` });
      audit("system", "contract.renewal.escalated", "contract", c.id, { detail: key });
    }
  }
  persist();
}
registerJob("contracts.renewals", renewalJob);

// ------------------------------------------------------------------ renewal review & decision (BR-13-25, flow 39)
export function contractUsage(contractId: string): { planId: string; label: string; valid: number; assigned: number; reserved: number; unassigned: number; unused: number | null; monthlyCost: number }[] {
  return query("licenses.contractUsage", contractId) ?? [];
}
export function openDecision(c: Contract) {
  const key = cycleKey(c);
  return c.decisions.find((d) => d.cycleKey === key && d.status !== "rejected");
}
/** Records the decision as a lic-renew request so the approval matrix applies (one per cycle). */
export function recordRenewalDecision(actor: User, contractId: string, input: { decision: RenewalDecision["decision"]; newQuantity?: number; noticeDate: string; reason: string }) {
  assertCan(actor, "contract.manage", "contract", contractId);
  const c = getContract(contractId) ?? fail("العقد غير موجود", "Contract not found");
  const t = createTicket(actor, {
    templateId: "lic-renew", skipAudienceCheck: true, subject: `Renewal decision ${c.number}: ${input.decision}`,
    form: { contractId: c.id, decision: input.decision, newQuantity: input.newQuantity, noticeDate: input.noticeDate, reason: input.reason },
  });
  return c.decisions.find((d) => d.ticketId === t.id)!;
}
addGuard("ticket.create", "vendors", ({ ticket }: { ticket: Ticket }) => {
  const key = (ticket as any).templateKey;
  const action = licSettings().requestTypes?.[key];
  if (action === "renew") {
    const c = getContract(ticket.formData.contractId) ?? fail("العقد غير موجود", "Contract not found");
    if (c.status !== "active") fail("العقد غير نشط", "Contract is not active");
    if (openDecision(c)) fail("تم تسجيل قرار التجديد لهذه الدورة مسبقًا", "A renewal decision is already recorded for this cycle");
    if (ticket.formData.decision !== "cancel" && !(Number(ticket.formData.newQuantity) >= 0)) fail("الكمية الجديدة مطلوبة", "New quantity is required");
    const usage = contractUsage(c.id);
    if (ticket.formData.decision !== "cancel" && usage[0] && Number(ticket.formData.newQuantity) < usage[0].assigned)
      fail(`لا يمكن خفض الكمية تحت المقاعد المخصصة (${usage[0].assigned})`, `New quantity cannot be below assigned seats (${usage[0].assigned})`);
    ticket.formData.estimatedCost = Math.round(usage.reduce((a, u) => a + u.monthlyCost * 12, 0));
    ticket.formData.unassignedSeats = usage.reduce((a, u) => a + u.unassigned, 0);
  }
  if (action === "purchase") {
    const qty = Number(ticket.formData.quantity);
    if (!(qty >= 1)) fail("عدد المقاعد مطلوب", "Seat quantity is required");
    const est = query<number>("licenses.annualSeatCost", ticket.formData.planId);
    if (est === undefined) fail("الخطة غير موجودة", "Plan not found");
    ticket.formData.estimatedCost = Math.round((est ?? 0) * qty);
  }
});
on("ticket.created", "vendors", ({ ticket, actorId }: { ticket: Ticket; actorId: string }) => {
  const action = licSettings().requestTypes?.[(ticket as any).templateKey];
  if (action === "renew") {
    const c = getContract(ticket.formData.contractId)!;
    const d: RenewalDecision = {
      id: nextId("RND"), contractId: c.id, cycleKey: cycleKey(c), ticketId: ticket.id, decision: ticket.formData.decision,
      newQuantity: ticket.formData.decision === "cancel" ? 0 : Number(ticket.formData.newQuantity), noticeDate: ticket.formData.noticeDate, reason: ticket.formData.reason,
      usageSnapshot: contractUsage(c.id), status: "pending_approval", recordedById: actorId, recordedAt: nowIso(),
    };
    c.decisions.push(d);
    persist();
    audit(actorId, "contract.renewal.decision", "contract", c.id, { after: { decision: d.decision, newQuantity: d.newQuantity, ticketId: ticket.id } });
    if (ticket.approvalState === "approved" || ticket.approvalState === "not_required") applyDecision(d, actorId);
  }
  if (action === "purchase") {
    const p = newPurchase(actorId, { kind: "license", description: `License seats ${ticket.formData.planId}`, planId: ticket.formData.planId, quantity: Number(ticket.formData.quantity), ticketId: ticket.id });
    if (ticket.formData.erpPrRef) p.erp.prRef = ticket.formData.erpPrRef;
    if (ticket.approvalState === "approved" || ticket.approvalState === "not_required") p.status = "approved";
    persist();
  }
});
function applyDecision(d: RenewalDecision, actorId: string) {
  const c = getContract(d.contractId)!;
  d.status = "approved";
  d.decidedAt = nowIso();
  const before = { renewalDate: c.renewalDate, endDate: c.endDate, status: c.status };
  if (d.decision === "cancel") c.status = "cancelled_at_term";
  else {
    const months = c.billingCycle === "monthly" ? 1 : 12;
    const roll = (iso: string) => { const x = new Date(iso); x.setUTCMonth(x.getUTCMonth() + months); return x.toISOString(); };
    c.endDate = roll(c.endDate);
    c.renewalDate = roll(c.renewalDate);
  }
  c.history.push({ at: nowIso(), byId: actorId, change: `renewal:${d.decision}`, before, after: { renewalDate: c.renewalDate, endDate: c.endDate, status: c.status, newQuantity: d.newQuantity } });
  for (const t of contractTasks(c)) if (t.cycleKey === d.cycleKey && !["Done", "Cancelled"].includes(t.status)) {
    t.status = "Done";
    t.completedAt = nowIso();
    t.checklist.forEach((x) => (x.done = true));
    t.evidence = `Decision ${d.id} (${d.decision}) approved via ${d.ticketId}`;
    audit(actorId, "task.complete", "task", t.id, { after: { status: "Done", evidence: t.evidence } });
  }
  persist();
  audit(actorId, "contract.renewal.applied", "contract", c.id, { before, after: { decision: d.decision, renewalDate: c.renewalDate } });
  query("licenses.applyRenewal", { contractId: c.id, decision: d.decision, newQuantity: d.newQuantity, newEndDate: c.endDate, actorId });
  notify([c.ownerId], "contract.renewal_approved", `Renewal decision approved: ${c.number}`, `Decision: ${d.decision}${d.decision !== "cancel" ? `, quantity ${d.newQuantity}` : ""}.`, { link: `/vendors/contracts/${c.id}` });
}
on("approval.approved", "vendors", ({ ticketId, actorId }) => {
  for (const c of contracts()) {
    const d = c.decisions.find((x) => x.ticketId === ticketId && x.status === "pending_approval");
    if (d) applyDecision(d, actorId);
  }
  const p = purchases().find((x) => x.ticketId === ticketId && x.status === "pending_approval");
  if (p) { p.status = "approved"; p.updatedAt = nowIso(); persist(); }
});
on("approval.rejected", "vendors", ({ ticketId, actorId }) => {
  for (const c of contracts()) {
    const d = c.decisions.find((x) => x.ticketId === ticketId && x.status === "pending_approval");
    if (d) { d.status = "rejected"; d.decidedAt = nowIso(); audit(actorId, "contract.renewal.rejected", "contract", c.id); }
  }
  const p = purchases().find((x) => x.ticketId === ticketId && x.status === "pending_approval");
  if (p) p.status = "rejected";
  persist();
});

// ------------------------------------------------------------------ purchases & ERP references (BR-13-03/18/26)
function newPurchase(actorId: string, input: { kind: Purchase["kind"]; description: string; planId?: string; contractId?: string; quantity: number; ticketId?: string; vendorId?: string }) {
  const p: Purchase = {
    id: nextId("PUR"), kind: input.kind, description: input.description, planId: input.planId, contractId: input.contractId, quantity: input.quantity, vendorId: input.vendorId,
    ticketId: input.ticketId, requestIds: [], erp: {}, status: "pending_approval", receivedQty: 0, receipts: [], createdById: actorId, createdAt: nowIso(), updatedAt: nowIso(),
  };
  purchases().push(p);
  if (input.ticketId) {
    const t = getTicket(input.ticketId);
    if (t && !t.links.some((l) => l.type === "purchase" && l.id === p.id)) t.links.push({ type: "purchase", id: p.id });
  }
  persist();
  audit(actorId, "purchase.create", "purchase", p.id, { after: { kind: p.kind, quantity: p.quantity, ticketId: p.ticketId } });
  return p;
}
/** Direct purchase record linked to an internal request (e.g. a laptop that must be bought). Approved by a purchase approver. */
export function createPurchase(actor: User, input: { kind: Purchase["kind"]; description: string; planId?: string; contractId?: string; quantity: number; ticketId?: string; vendorId?: string; erp?: Record<string, any> }) {
  assertCan(actor, "vendor.purchase", "purchase", "new");
  trimOr(input.description, "وصف الشراء مطلوب", "Purchase description is required");
  if (!(input.quantity >= 1)) fail("الكمية يجب أن تكون 1 على الأقل", "Quantity must be at least 1");
  if (input.ticketId && !getTicket(input.ticketId)) fail("الطلب المرتبط غير موجود", "Linked request not found");
  if (input.kind === "license" && query("licenses.annualSeatCost", input.planId) === undefined) fail("الخطة غير موجودة", "Plan not found");
  const erp = input.erp ? cleanErp(input.erp) : {};
  const p = newPurchase(actor.id, input);
  p.erp = { ...erp };
  // a purchase approved in the request's own approval flow carries that approval
  const t = getTicket(input.ticketId ?? "");
  if (t && t.approvalState === "approved") p.status = "approved";
  persist();
  return p;
}
export function approvePurchase(actor: User, id: string) {
  assertCan(actor, "license.purchase.approve", "purchase", id);
  const p = getPurchase(id) ?? fail("الشراء غير موجود", "Purchase not found");
  if (p.status !== "pending_approval") fail("الشراء ليس بانتظار الموافقة", "Purchase is not pending approval");
  if (p.createdById === actor.id && !can(actor, "*")) fail("لا يمكن اعتماد طلب شراء أنشأته بنفسك", "You cannot approve a purchase you created");
  p.status = "approved";
  p.updatedAt = nowIso();
  persist();
  audit(actor.id, "purchase.approve", "purchase", p.id);
}
/** ERP references + statuses only (PR → PO → invoice → payment). Status moves to "ordered" when a PO exists. */
export function setPurchaseErp(actor: User, id: string, input: Record<string, any>) {
  assertCan(actor, "vendor.purchase", "purchase", id);
  const p = getPurchase(id) ?? fail("الشراء غير موجود", "Purchase not found");
  if (["rejected", "cancelled"].includes(p.status)) fail("الشراء مغلق", "Purchase is closed");
  const refs = cleanErp(input);
  if ((refs.poRef || refs.invoiceRef || refs.paymentRef) && p.status === "pending_approval") fail("لا يمكن ربط أمر شراء قبل اعتماد الطلب", "A PO/invoice cannot be linked before the purchase is approved");
  const before = { ...p.erp, status: p.status };
  p.erp = { ...p.erp, ...refs, lastSyncAt: nowIso() };
  if (p.erp.poRef && p.status === "approved") p.status = "ordered";
  p.updatedAt = nowIso();
  persist();
  audit(actor.id, "purchase.erp", "purchase", p.id, { before, after: { ...p.erp, status: p.status } });
  if (p.ticketId) logEvent(p.ticketId, actor.id, "erp.update", { note: ERP_KEYS.filter((k) => (p.erp as any)[k]).map((k) => `${k}=${(p.erp as any)[k]}`).join(", ") });
  return p;
}
/** Receive documented entitlements. The license balance only grows here, with a document reference (BR-13-18). */
export function receivePurchase(actor: User, id: string, input: { quantity: number; documentRef: string }) {
  assertCan(actor, "vendor.purchase", "purchase", id);
  const p = getPurchase(id) ?? fail("الشراء غير موجود", "Purchase not found");
  if (!["approved", "ordered", "received"].includes(p.status)) fail("لا يمكن الاستلام قبل اعتماد الشراء", "Cannot receive before the purchase is approved");
  const doc = trimOr(input.documentRef, "مرجع مستند الاستلام/الاشتراك إلزامي", "A receipt / subscription document reference is required");
  if (!(input.quantity >= 1) || p.receivedQty + input.quantity > p.quantity) fail("الكمية المستلمة غير صحيحة", "Invalid received quantity");
  if (p.kind === "license") query("licenses.receiveEntitlements", actor, { planId: p.planId, quantity: input.quantity, purchaseId: p.id, documentRef: doc, contractId: p.contractId });
  p.receivedQty += input.quantity;
  p.receipts.push({ at: nowIso(), byId: actor.id, quantity: input.quantity, documentRef: doc });
  p.status = "received";
  p.updatedAt = nowIso();
  persist();
  audit(actor.id, "purchase.receive", "purchase", p.id, { after: { quantity: input.quantity, documentRef: doc } });
  return p;
}

// ------------------------------------------------------------------ datasets
registerDataset({
  key: "vendors", labelAr: "الموردون وتذاكر الموردين", labelEn: "Vendors & vendor tickets", permission: "vendor.view",
  columns: [
    { key: "id", labelAr: "الرقم", labelEn: "ID", type: "string" }, { key: "vendor", labelAr: "المورد", labelEn: "Vendor", type: "string" },
    { key: "externalRef", labelAr: "مرجع المورد", labelEn: "Vendor ref", type: "string" }, { key: "status", labelAr: "الحالة", labelEn: "Status", type: "string" },
    { key: "linked", labelAr: "السجلات المرتبطة", labelEn: "Linked records", type: "string" }, { key: "lastUpdateAt", labelAr: "آخر تحديث", labelEn: "Last update", type: "date" },
  ],
  rows: (u) => (can(u, "vendor.view") ? vendorTickets().map((v) => ({ id: v.id, vendor: getVendor(v.vendorId)?.name, externalRef: v.externalRef, status: v.status, linked: v.linkedTicketIds.join(" "), lastUpdateAt: v.lastUpdateAt })) : []),
  link: (r) => `/vendors/tickets/${r.id}`,
});
registerDataset({
  key: "contracts", labelAr: "العقود والتجديدات", labelEn: "Contracts & renewals", permission: "vendor.view",
  columns: [
    { key: "id", labelAr: "الرقم", labelEn: "ID", type: "string" }, { key: "number", labelAr: "رقم العقد", labelEn: "Contract no.", type: "string" },
    { key: "vendor", labelAr: "المورد", labelEn: "Vendor", type: "string" }, { key: "renewalDate", labelAr: "تاريخ التجديد", labelEn: "Renewal date", type: "date" },
    { key: "daysLeft", labelAr: "الأيام المتبقية", labelEn: "Days left", type: "number" }, { key: "status", labelAr: "الحالة", labelEn: "Status", type: "string" },
    { key: "erpPo", labelAr: "أمر الشراء ERP", labelEn: "ERP PO", type: "string" },
  ],
  rows: (u) => (can(u, "vendor.view") ? contracts().map((c) => ({ id: c.id, number: c.number, vendor: getVendor(c.vendorId)?.name, renewalDate: c.renewalDate, daysLeft: daysTo(c.renewalDate), status: c.status, erpPo: c.erp.poRef ?? "" })) : []),
  link: (r) => `/vendors/contracts/${r.id}`,
});

// ------------------------------------------------------------------ demo
registerDemo("vendors", () => {
  const sp3 = getUser("u-sp3")!;
  const inc = tickets().find((t) => t.kind === "incident" && (t as any).templateKey === "support-network") ?? tickets().find((t) => t.kind === "incident");
  const vt = createVendorTicket(sp3, { vendorId: "V-STC", externalRef: "STC-INC-2026-88213", subject: "Jeddah branch internet link down", linkedTicketIds: inc ? [inc.id] : [] });
  addVendorTicketUpdate(sp3, vt.id, { from: "internal", text: "Reported outage on circuit JED-MPLS-02, requested ETA." });
  addVendorTicketUpdate(sp3, vt.id, { from: "vendor", text: "Field engineer dispatched, ETA 4 hours. Please confirm site access contact." });
  const mgr = getUser("u-supmgr")!;
  const laptop = createPurchase(mgr, { kind: "device", description: "Developer laptop (not in stock)", quantity: 1, vendorId: "V-DELL" });
  approvePurchase(getUser("u-itmgr")!, laptop.id);
  setPurchaseErp(mgr, laptop.id, { prRef: "PR-ERP-26-1182", prStatus: "approved", poRef: "PO-ERP-26-0451", poStatus: "issued", invoiceRef: "INV-ERP-60112", invoiceStatus: "received", paymentStatus: "pending" });
  renewalJob();
});

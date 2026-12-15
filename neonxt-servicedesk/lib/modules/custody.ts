/**
 * Module 09 – Custody / handover (BR-09-04, 06, 07, 09–13, 16, 19).
 * One handover record holds several assets; each asset is reserved by exactly one open custody.
 * Confirmation: digital OTP (bound to employee + record + data snapshot hash, hashed at rest) or
 * signed paper verified by IT. Reservation or notification never confirms a custody.
 */
import crypto from "crypto";
import { col, find, nextId, persist } from "../db";
import { nowIso, nowMs, addMinutes } from "../clock";
import { audit } from "../audit";
import { assertCan, can } from "../rbac";
import { fail } from "../errors";
import { notify } from "../notify";
import { registerJob } from "../hooks";
import { provide, registerDataset, registerProfileSection } from "../registry";
import { getSettings } from "../settings";
import { getBranch, getDept, getUser, userName } from "../directory";
import { registerAttachmentViewer, attachmentsOf, saveAttachment } from "./attachments";
import { registerDemo } from "../seed/demo";
import {
  assets, getAsset, getAssetType, isAvailableForHandover, logAsset, mustAsset, typeByKey, openMaintenance, startStocktake, recordScan,
  type Asset, type Condition, CONDITIONS,
} from "./assets";
import type { User } from "../types";

export type CustodyStatus = "Reserved" | "Pending" | "Confirmed" | "Returned" | "Cancelled";
export interface CustodyItem {
  assetId: string; tag: string; typeId: string; description: string; condition: Condition; accessories: string[];
  returnedAt?: string; returnCondition?: Condition; returnAccessories?: string[]; returnNotes?: string; inspectionPassed?: boolean; receivedById?: string;
}
export interface Custody {
  id: string; employeeId: string;
  employeeSnapshot: { employeeNo: string; nameAr: string; nameEn: string; departmentId: string; branchId: string };
  location: string; items: CustodyItem[]; responsibleId: string; createdById: string; createdAt: string; handoverDate: string;
  method: "digital" | "paper"; status: CustodyStatus; ticketId?: string; notes?: string;
  snapshotHash: string;
  otp?: { hash: string; issuedAt: string; expiresAt: string; attempts: number; resends: number; lastSentAt: string; snapshotHash: string; used: boolean; invalidatedReason?: string; demoCode?: string };
  paper?: { attachmentId?: string; uploadedAt?: string; uploadedById?: string; verifiedById?: string; verifiedAt?: string };
  confirmation?: { at: string; method: "digital" | "paper"; actorId: string; receiptNo: string };
  rejection?: { reason: string; at: string; byId: string; handledAt?: string; handledById?: string; resolution?: string };
  reminders: { count: number; lastAt?: string; escalatedAt?: string };
  returnedAt?: string; returnProofs: { no: string; at: string; byId: string; assetIds: string[] }[];
  previousCustodyId?: string; transferredToId?: string; cancelReason?: string;
  log: { at: string; actorId: string; type: string; note?: string }[];
}

export const custodies = () => col<Custody>("custody");
export const getCustody = (id: string) => find<Custody>("custody", id);
const mustCustody = (id: string) => getCustody(id) ?? fail("سجل العهدة غير موجود", "Custody record not found");
const OPEN: CustodyStatus[] = ["Reserved", "Pending", "Confirmed"];
export const isOpen = (c: Custody) => OPEN.includes(c.status);
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

/**
 * Public demo only (no real mail/SMS gateway): keep the issued code so the employee can see it on screen.
 * Off unless SD_DEMO_OTP=1 at build time; production keeps the OTP as a hash only (BR-09-10).
 */
export const demoOtpVisible = () => process.env.SD_DEMO_OTP === "1";

/** Dev-only OTP outbox (never persisted, never shown in production). */
const g = globalThis as any;
g.__sdOtpOutbox ??= [] as { at: string; custodyId: string; userId: string; code: string }[];
export const devOutbox = (): { at: string; custodyId: string; userId: string; code: string }[] => (process.env.NODE_ENV === "production" ? [] : g.__sdOtpOutbox);

function log(c: Custody, actorId: string, type: string, note?: string) {
  c.log.push({ at: nowIso(), actorId, type, note });
}
/** Data snapshot hash: changes whenever the employee/assets/conditions/accessories change (BR-09-11). */
export function computeSnapshot(c: Custody) {
  return sha(JSON.stringify({ e: c.employeeId, id: c.id, loc: c.location, items: c.items.filter((i) => !i.returnedAt).map((i) => [i.assetId, i.condition, i.accessories]) }));
}
const otpHash = (c: Custody, code: string, snapshot: string) => sha(`${c.id}|${c.employeeId}|${snapshot}|${code}`);

export function canViewCustody(u: User, c: Custody) {
  return u.id === c.employeeId || can(u, "custody.manage") || can(u, "asset.view");
}
export function visibleCustodies(u: User) {
  return custodies().filter((c) => canViewCustody(u, c));
}

// ------------------------------------------------------------------ create (BR-09-04/06)
export interface HandoverInput {
  employeeId: string; items: { assetId: string; condition?: Condition; accessories?: string[] }[]; responsibleId?: string;
  handoverDate?: string; method: "digital" | "paper"; location?: string; ticketId?: string; notes?: string; previousCustodyId?: string;
}
export function createHandover(actor: User, input: HandoverInput): Custody {
  assertCan(actor, "custody.manage", "custody", "new");
  const emp = getUser(input.employeeId);
  if (!emp || emp.status !== "active") fail("الموظف غير موجود أو غير نشط", "Employee not found or inactive");
  if (!input.items?.length) fail("اختر أصلًا واحدًا على الأقل", "Select at least one asset");
  if (!["digital", "paper"].includes(input.method)) fail("طريقة التأكيد غير صالحة", "Invalid confirmation method");
  const ids = input.items.map((i) => i.assetId);
  if (new Set(ids).size !== ids.length) fail("الأصل مكرر في نفس السجل", "Duplicate asset in the same handover");
  const resp = getUser(input.responsibleId ?? actor.id);
  if (!resp || !can(resp, "custody.manage")) fail("المسؤول عن التسليم يجب أن يكون مخولًا", "Responsible person must be authorized for custody");
  const list: Asset[] = [];
  for (const it of input.items) {
    const a = mustAsset(it.assetId);
    if (!isAvailableForHandover(a)) {
      const holder = a.custodyId ? getCustody(a.custodyId) : undefined;
      fail(`الأصل ${a.tag} غير متاح للتسليم${holder ? ` (محجوز في ${holder.id})` : ""}`, `Asset ${a.tag} is not available for handover${holder ? ` (held by ${holder.id})` : ""}`);
    }
    if (it.condition && !CONDITIONS.includes(it.condition)) fail("حالة غير صالحة", "Invalid condition");
    list.push(a);
  }
  const c: Custody = {
    id: nextId("CUS"), employeeId: emp.id,
    employeeSnapshot: { employeeNo: emp.employeeNo, nameAr: emp.nameAr, nameEn: emp.nameEn, departmentId: emp.departmentId, branchId: emp.branchId },
    location: input.location || getBranch(emp.branchId)?.nameEn || "", responsibleId: resp.id, createdById: actor.id, createdAt: nowIso(),
    handoverDate: input.handoverDate || nowIso().slice(0, 10), method: input.method, status: "Reserved", ticketId: input.ticketId, notes: input.notes,
    items: list.map((a, i) => ({
      assetId: a.id, tag: a.tag, typeId: a.typeId, description: `${getAssetType(a.typeId)?.nameEn ?? ""} ${a.brand} ${a.model}`.trim(),
      condition: input.items[i].condition ?? a.condition, accessories: input.items[i].accessories ?? getAssetType(a.typeId)?.handoverTemplate.accessories ?? [],
    })),
    snapshotHash: "", reminders: { count: 0 }, returnProofs: [], previousCustodyId: input.previousCustodyId, log: [],
  };
  c.snapshotHash = computeSnapshot(c);
  for (const a of list) {
    a.allocation = "Reserved";
    a.custodyId = c.id;
    a.holderId = emp.id;
    logAsset(a.id, actor.id, "custody.reserved", { ref: c.id, from: "Available", to: "Reserved", note: emp.employeeNo });
  }
  log(c, actor.id, "created", `${c.items.length} assets, ${c.method}`);
  col<Custody>("custody").push(c);
  persist();
  audit(actor.id, "custody.create", "custody", c.id, { after: { employeeId: c.employeeId, items: ids, method: c.method } });
  return c;
}

/** Changing custody data invalidates any outstanding OTP (BR-09-11). */
export function updateItem(actor: User, id: string, assetId: string, patch: { condition?: Condition; accessories?: string[] }) {
  assertCan(actor, "custody.manage", "custody", id);
  const c = mustCustody(id);
  if (c.status !== "Reserved" && c.status !== "Pending") fail("لا يمكن تعديل عهدة مؤكدة أو مغلقة", "Only unconfirmed custody can be edited");
  const it = c.items.find((i) => i.assetId === assetId) ?? fail("الأصل ليس في هذا السجل", "Asset not in this handover");
  const before = { ...it };
  if (patch.condition) { if (!CONDITIONS.includes(patch.condition)) fail("حالة غير صالحة", "Invalid condition"); it.condition = patch.condition; }
  if (patch.accessories) it.accessories = patch.accessories.map((x) => x.trim()).filter(Boolean);
  c.snapshotHash = computeSnapshot(c);
  if (c.otp && !c.otp.used && c.otp.snapshotHash !== c.snapshotHash) {
    c.otp.invalidatedReason = "custody data changed";
    log(c, actor.id, "otp.invalidated", "custody data changed");
  }
  log(c, actor.id, "item.updated", it.tag);
  persist();
  audit(actor.id, "custody.item.update", "custody", id, { before, after: it });
  return c;
}

export function setMethod(actor: User, id: string, method: "digital" | "paper") {
  const c = mustCustody(id);
  if (actor.id !== c.employeeId) assertCan(actor, "custody.manage", "custody", id);
  else assertCan(actor, "custody.confirm.own", "custody", id);
  if (c.status !== "Reserved" && c.status !== "Pending") fail("لا يمكن تغيير الطريقة بعد التأكيد", "Method cannot change after confirmation");
  if (!["digital", "paper"].includes(method)) fail("طريقة غير صالحة", "Invalid method");
  const before = c.method;
  c.method = method;
  if (c.otp && !c.otp.used && method === "paper") c.otp.invalidatedReason = "method changed";
  log(c, actor.id, "method", method);
  persist();
  audit(actor.id, "custody.method", "custody", id, { before: { method: before }, after: { method } });
}

function toPending(c: Custody, actorId: string) {
  if (c.status === "Reserved") {
    c.status = "Pending";
    for (const it of c.items) {
      const a = getAsset(it.assetId);
      if (a && a.allocation === "Reserved") { a.allocation = "Pending"; logAsset(a.id, actorId, "custody.pending", { ref: c.id, from: "Reserved", to: "Pending" }); }
    }
  }
}

// ------------------------------------------------------------------ digital OTP (BR-09-10/11/12)
function issueCode(c: Custody, actorId: string, isResend: boolean): string {
  const s = getSettings().otp;
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  c.snapshotHash = computeSnapshot(c);
  c.otp = {
    hash: otpHash(c, code, c.snapshotHash), issuedAt: nowIso(), expiresAt: addMinutes(nowIso(), s.ttlMinutes), attempts: 0,
    resends: isResend ? (c.otp?.resends ?? 0) + 1 : c.otp?.resends ?? 0, lastSentAt: nowIso(), snapshotHash: c.snapshotHash, used: false,
    // Demo environment only (no real email/SMS gateway): keep the code so the employee can see it on screen.
    ...(demoOtpVisible() ? { demoCode: code } : {}),
  };
  toPending(c, actorId);
  const items = c.items.filter((i) => !i.returnedAt).map((i) => `${i.tag} (${i.description}, ${i.condition}${i.accessories.length ? ", " + i.accessories.join("/") : ""})`).join("; ");
  // Custody details + acknowledgement via in-app/email; the code itself goes only to the trusted channel (simulated dev outbox).
  notify([c.employeeId], "custody.ack", `Custody acknowledgement ${c.id}`, `Please review and acknowledge custody ${c.id}: ${items}. A verification code was sent to your corporate email; it expires in ${s.ttlMinutes} minutes.`, { link: `/custody/${c.id}`, channels: ["inapp", "email"] });
  g.__sdOtpOutbox.unshift({ at: nowIso(), custodyId: c.id, userId: c.employeeId, code });
  g.__sdOtpOutbox.length = Math.min(g.__sdOtpOutbox.length, 50);
  log(c, actorId, isResend ? "otp.resent" : "otp.sent");
  persist();
  return code;
}

/** IT (or the employee choosing digital) starts digital confirmation. Returns the code for the simulated channel/tests only. */
export function sendOtp(actor: User, id: string): string {
  const c = mustCustody(id);
  if (actor.id !== c.employeeId) assertCan(actor, "custody.manage", "custody", id);
  else assertCan(actor, "custody.confirm.own", "custody", id);
  if (c.status !== "Reserved" && c.status !== "Pending") fail("العهدة ليست بانتظار التأكيد", "Custody is not awaiting confirmation");
  if (c.method !== "digital") fail("طريقة التأكيد ليست رقمية", "Confirmation method is not digital");
  if (c.otp && !c.otp.used && !c.otp.invalidatedReason && c.otp.snapshotHash === computeSnapshot(c) && c.otp.expiresAt > nowIso()) {
    fail("تم إرسال رمز صالح بالفعل؛ استخدم إعادة الإرسال", "A valid code was already sent – use resend");
  }
  const code = issueCode(c, actor.id, false);
  audit(actor.id, "custody.otp.send", "custody", id, { detail: "code issued (hash stored)" });
  return code;
}

export function resendOtp(actor: User, id: string): string {
  const c = mustCustody(id);
  if (actor.id !== c.employeeId) assertCan(actor, "custody.manage", "custody", id);
  else assertCan(actor, "custody.confirm.own", "custody", id);
  const s = getSettings().otp;
  if (!c.otp) fail("لم يتم إرسال رمز بعد", "No code has been sent yet");
  if (c.status !== "Pending") fail("العهدة ليست بانتظار التأكيد", "Custody is not awaiting confirmation");
  if (c.otp.resends >= s.maxResends) fail("تم تجاوز الحد الأقصى لإعادة الإرسال", "Resend limit reached");
  const wait = s.resendCooldownSec * 1000 - (nowMs() - new Date(c.otp.lastSentAt).getTime());
  if (wait > 0) fail(`انتظر ${Math.ceil(wait / 1000)} ثانية قبل إعادة الإرسال`, `Wait ${Math.ceil(wait / 1000)}s before resending`);
  const code = issueCode(c, actor.id, true);
  audit(actor.id, "custody.otp.resend", "custody", id, { detail: `resend ${c.otp!.resends}` });
  return code;
}

function confirm(c: Custody, actor: User, method: "digital" | "paper") {
  const before = c.status;
  c.status = "Confirmed";
  c.confirmation = { at: nowIso(), method, actorId: actor.id, receiptNo: nextId("RCPT") };
  c.rejection = undefined;
  for (const it of c.items) {
    if (it.returnedAt) continue;
    const a = getAsset(it.assetId);
    if (a) { const from = a.allocation; a.allocation = "Assigned"; logAsset(a.id, actor.id, "custody.confirmed", { ref: c.id, from, to: "Assigned", note: `${method} ${c.confirmation.receiptNo}` }); }
  }
  log(c, actor.id, "confirmed", `${method} ${c.confirmation.receiptNo}`);
  persist();
  audit(actor.id, "custody.confirm", "custody", c.id, { before: { status: before }, after: { status: c.status, confirmation: c.confirmation } });
  notify([c.employeeId, c.responsibleId], "custody.confirmed", `Custody ${c.id} confirmed`, `Custody ${c.id} was confirmed (${method}). Receipt ${c.confirmation.receiptNo} is available.`, { link: `/custody/${c.id}/receipt`, channels: ["inapp", "email"] });
}

/** Only the employee can verify the code. Expired/invalid codes leave the status unchanged (acceptance BR-09-12). */
export function verifyOtp(actor: User, id: string, code: string) {
  const c = mustCustody(id);
  if (actor.id !== c.employeeId) { audit(actor.id, "custody.otp.verify", "custody", id, { result: "denied", detail: "not the custody employee" }); fail("التأكيد متاح للموظف المستلم فقط", "Only the receiving employee can confirm"); }
  assertCan(actor, "custody.confirm.own", "custody", id);
  if (c.status !== "Pending" || !c.otp) fail("لا يوجد رمز بانتظار التحقق", "No code awaiting verification");
  const o = c.otp;
  const s = getSettings().otp;
  const deny = (ar: string, en: string, detail: string): never => {
    persist();
    audit(actor.id, "custody.otp.verify", "custody", id, { result: "denied", detail });
    fail(ar, en);
  };
  if (o.used) deny("تم استخدام هذا الرمز مسبقًا", "This code was already used", "reused");
  if (o.invalidatedReason) deny("تم إبطال الرمز؛ اطلب رمزًا جديدًا", "The code was invalidated – request a new one", o.invalidatedReason);
  if (o.snapshotHash !== computeSnapshot(c)) { o.invalidatedReason = "custody data changed"; deny("تغيّرت بيانات العهدة؛ اطلب رمزًا جديدًا", "Custody data changed – request a new code", "snapshot mismatch"); }
  if (o.expiresAt <= nowIso()) deny("انتهت صلاحية الرمز", "The code has expired", "expired");
  if (o.attempts >= s.maxAttempts) { o.invalidatedReason = "attempt limit"; deny("تم تجاوز عدد المحاولات", "Attempt limit reached", "attempt limit"); }
  const ok = crypto.timingSafeEqual(Buffer.from(otpHash(c, String(code).trim(), o.snapshotHash)), Buffer.from(o.hash));
  if (!ok) {
    o.attempts += 1;
    if (o.attempts >= s.maxAttempts) o.invalidatedReason = "attempt limit";
    log(c, actor.id, "otp.failed", `attempt ${o.attempts}`);
    deny(`رمز غير صحيح (المحاولات المتبقية ${Math.max(0, s.maxAttempts - o.attempts)})`, `Invalid code (${Math.max(0, s.maxAttempts - o.attempts)} attempts left)`, `wrong code attempt ${o.attempts}`);
  }
  o.used = true;
  delete o.demoCode;
  confirm(c, actor, "digital");
  return c;
}

/** Employee rejects: reason recorded, custody stays pending until IT handles it (BR-09-12). */
export function rejectCustody(actor: User, id: string, reason: string) {
  const c = mustCustody(id);
  if (actor.id !== c.employeeId) fail("الرفض متاح للموظف المستلم فقط", "Only the receiving employee can reject");
  assertCan(actor, "custody.confirm.own", "custody", id);
  if (c.status !== "Reserved" && c.status !== "Pending") fail("لا يمكن رفض عهدة مؤكدة أو مغلقة", "Only unconfirmed custody can be rejected");
  if (!reason?.trim()) fail("سبب الرفض مطلوب", "Rejection reason is required");
  c.rejection = { reason: reason.trim(), at: nowIso(), byId: actor.id };
  if (c.otp && !c.otp.used) c.otp.invalidatedReason = "rejected";
  toPending(c, actor.id);
  log(c, actor.id, "rejected", reason);
  persist();
  audit(actor.id, "custody.reject", "custody", id, { after: c.rejection });
  notify([c.responsibleId], "custody.rejected", `Custody ${c.id} rejected by employee`, `Reason: ${reason}`, { link: `/custody/${c.id}`, channels: ["inapp", "email"] });
}

export function handleRejection(actor: User, id: string, resolution: string) {
  assertCan(actor, "custody.manage", "custody", id);
  const c = mustCustody(id);
  if (!c.rejection || c.rejection.handledAt) fail("لا يوجد رفض بانتظار المعالجة", "No rejection awaiting handling");
  if (!resolution?.trim()) fail("وصف المعالجة مطلوب", "Resolution note is required");
  c.rejection.handledAt = nowIso();
  c.rejection.handledById = actor.id;
  c.rejection.resolution = resolution;
  log(c, actor.id, "rejection.handled", resolution);
  persist();
  audit(actor.id, "custody.rejection.handle", "custody", id, { after: c.rejection });
}

// ------------------------------------------------------------------ paper (BR-09-09)
export function markPaperPrinted(actor: User, id: string) {
  assertCan(actor, "custody.manage", "custody", id);
  const c = mustCustody(id);
  if (c.method !== "paper") fail("طريقة التأكيد ليست ورقية", "Method is not paper");
  if (c.status === "Reserved") { toPending(c, actor.id); log(c, actor.id, "paper.printed"); persist(); audit(actor.id, "custody.paper.print", "custody", id); }
}
export function uploadSigned(actor: User, id: string, file: { name: string; type: string; bytes: Buffer }) {
  assertCan(actor, "custody.manage", "custody", id);
  const c = mustCustody(id);
  if (c.method !== "paper") fail("طريقة التأكيد ليست ورقية", "Method is not paper");
  if (c.status !== "Reserved" && c.status !== "Pending") fail("العهدة ليست بانتظار التأكيد", "Custody is not awaiting confirmation");
  const att = saveAttachment(actor, "custody", c.id, file, { visibility: "public", recordStatus: c.status });
  c.paper = { attachmentId: att.id, uploadedAt: nowIso(), uploadedById: actor.id };
  toPending(c, actor.id);
  log(c, actor.id, "paper.uploaded", att.fileName);
  persist();
  audit(actor.id, "custody.paper.upload", "custody", id, { after: { attachmentId: att.id } });
  return att;
}
/** Authorized IT reviews the signed copy before confirmation. */
export function verifyPaper(actor: User, id: string, approve: boolean, note?: string) {
  assertCan(actor, "custody.manage", "custody", id);
  const c = mustCustody(id);
  if (c.method !== "paper") fail("طريقة التأكيد ليست ورقية", "Method is not paper");
  if (c.status !== "Pending") fail("العهدة ليست بانتظار التأكيد", "Custody is not awaiting confirmation");
  if (!c.paper?.attachmentId) fail("لا يمكن التأكيد دون نسخة موقعة مرفوعة", "A signed copy must be uploaded before confirmation");
  if (!approve) {
    if (!note?.trim()) fail("سبب رفض النسخة مطلوب", "Reason required to reject the signed copy");
    c.paper = { ...c.paper, attachmentId: undefined };
    log(c, actor.id, "paper.rejected", note);
    persist();
    audit(actor.id, "custody.paper.reject", "custody", id, { detail: note });
    return c;
  }
  c.paper.verifiedById = actor.id;
  c.paper.verifiedAt = nowIso();
  confirm(c, actor, "paper");
  return c;
}

// ------------------------------------------------------------------ cancel, return, transfer (BR-09-16)
export function cancelCustody(actor: User, id: string, reason: string) {
  assertCan(actor, "custody.manage", "custody", id);
  const c = mustCustody(id);
  if (c.status !== "Reserved" && c.status !== "Pending") fail("يمكن إلغاء العهدة غير المؤكدة فقط؛ استخدم الاستلام", "Only unconfirmed custody can be cancelled – use return");
  if (!reason?.trim()) fail("سبب الإلغاء مطلوب", "Cancellation reason is required");
  for (const it of c.items) {
    const a = getAsset(it.assetId);
    if (a && a.custodyId === c.id) {
      const from = a.allocation;
      a.allocation = "Available"; a.custodyId = undefined; a.holderId = undefined;
      logAsset(a.id, actor.id, "custody.released", { ref: c.id, from, to: "Available", note: reason });
    }
  }
  if (c.otp && !c.otp.used) c.otp.invalidatedReason = "cancelled";
  if (c.rejection && !c.rejection.handledAt) Object.assign(c.rejection, { handledAt: nowIso(), handledById: actor.id, resolution: `cancelled: ${reason}` });
  c.status = "Cancelled";
  c.cancelReason = reason;
  log(c, actor.id, "cancelled", reason);
  persist();
  audit(actor.id, "custody.cancel", "custody", id, { after: { status: "Cancelled", reason } });
}

export interface ReturnInput { assetId: string; condition: Condition; accessories?: string[]; notes?: string; inspectionPassed: boolean }
/** Records actual receipt + inspection; ready assets go back to Available, others to maintenance (flow 35). */
export function returnItems(actor: User, id: string, items: ReturnInput[]) {
  assertCan(actor, "custody.manage", "custody", id);
  const c = mustCustody(id);
  if (c.status !== "Confirmed") fail("يمكن استلام العهدة المؤكدة فقط", "Only confirmed custody can be returned");
  if (!items.length) fail("اختر أصلًا لاستلامه", "Select at least one asset to receive");
  const proof = { no: nextId("RET"), at: nowIso(), byId: actor.id, assetIds: [] as string[] };
  for (const r of items) {
    const it = c.items.find((i) => i.assetId === r.assetId) ?? fail("الأصل ليس في هذه العهدة", "Asset not in this custody");
    if (it.returnedAt) fail(`الأصل ${it.tag} مستلم مسبقًا`, `Asset ${it.tag} already returned`);
    if (!CONDITIONS.includes(r.condition)) fail("حالة غير صالحة", "Invalid condition");
    Object.assign(it, { returnedAt: nowIso(), returnCondition: r.condition, returnAccessories: r.accessories ?? [], returnNotes: r.notes, inspectionPassed: r.inspectionPassed, receivedById: actor.id });
    const a = mustAsset(r.assetId);
    const before = { allocation: a.allocation, service: a.service, condition: a.condition };
    a.custodyId = undefined; a.holderId = undefined; a.condition = r.condition;
    const ready = r.inspectionPassed && r.condition !== "Damaged";
    a.inspectionPassed = ready;
    if (a.service === "Maintenance" || a.service === "Inspection") {
      a.allocation = "Returned"; // still being serviced: becomes available only after inspection
    } else if (ready) {
      a.allocation = "Available"; a.service = "Ready";
    } else {
      a.allocation = "Returned"; a.service = "Maintenance";
    }
    logAsset(a.id, actor.id, "custody.returned", { ref: c.id, from: before.allocation, to: a.allocation, note: `${r.condition}; inspection ${ready ? "passed" : "failed"}; ${proof.no}` });
    proof.assetIds.push(a.id);
  }
  c.returnProofs.push(proof);
  if (c.items.every((i) => i.returnedAt)) { c.status = "Returned"; c.returnedAt = nowIso(); }
  log(c, actor.id, "returned", `${proof.no}: ${proof.assetIds.length} assets`);
  persist();
  audit(actor.id, "custody.return", "custody", id, { after: { proof, status: c.status } });
  notify([c.employeeId], "custody.returned", `Return proof ${proof.no}`, `IT received ${proof.assetIds.length} asset(s) from custody ${c.id}.`, { link: `/custody/${c.id}/receipt?proof=${proof.no}`, channels: ["inapp", "email"] });
  return proof;
}

/** Transfer = close the previous allocation (return with inspection) and create a new handover. */
export function transferCustody(actor: User, id: string, assetIds: string[], newEmployeeId: string, method: "digital" | "paper") {
  assertCan(actor, "custody.manage", "custody", id);
  const c = mustCustody(id);
  if (newEmployeeId === c.employeeId) fail("لا يمكن النقل لنفس الموظف", "Cannot transfer to the same employee");
  if (!getUser(newEmployeeId)) fail("الموظف غير موجود", "Employee not found");
  const items = c.items.filter((i) => assetIds.includes(i.assetId) && !i.returnedAt);
  if (!items.length) fail("اختر أصولًا للنقل", "Select assets to transfer");
  returnItems(actor, id, items.map((i) => ({ assetId: i.assetId, condition: i.condition, accessories: i.accessories, inspectionPassed: true, notes: `transfer to ${newEmployeeId}` })));
  const n = createHandover(actor, { employeeId: newEmployeeId, items: items.map((i) => ({ assetId: i.assetId, condition: i.condition, accessories: i.accessories })), method, previousCustodyId: c.id });
  c.transferredToId = n.id;
  log(c, actor.id, "transferred", n.id);
  persist();
  return n;
}

// ------------------------------------------------------------------ reminders & escalation (BR-09-13)
export function runCustodyReminders() {
  const hours = getSettings().custodyReminderHours || 24;
  let n = 0;
  for (const c of custodies()) {
    if (c.status !== "Reserved" && c.status !== "Pending") continue; // never auto-confirm
    const last = c.reminders.lastAt ?? c.createdAt;
    if (nowMs() - new Date(last).getTime() < hours * 3600_000) continue;
    c.reminders.count += 1;
    c.reminders.lastAt = nowIso();
    notify([c.employeeId], "custody.reminder", `Reminder: confirm custody ${c.id}`, `Custody ${c.id} is still awaiting your acknowledgement.`, { link: `/custody/${c.id}`, channels: ["inapp", "email"] });
    log(c, "system", "reminder", String(c.reminders.count));
    if (c.reminders.count >= 2 && !c.reminders.escalatedAt) {
      c.reminders.escalatedAt = nowIso();
      const mgr = getUser(c.employeeId)?.managerId;
      notify([c.responsibleId, mgr], "custody.escalation", `Escalation: custody ${c.id} not confirmed`, `Custody ${c.id} for ${c.employeeSnapshot.nameEn} is unconfirmed after ${c.reminders.count} reminders.`, { link: `/custody/${c.id}`, channels: ["inapp", "email"] });
      log(c, "system", "escalated");
      audit("system", "custody.escalate", "custody", c.id);
    }
    n++;
  }
  persist();
  return n;
}
registerJob("custody.reminders", runCustodyReminders);

// ------------------------------------------------------------------ queries & reports (BR-09-07/19)
export function custodyOf(userId: string) {
  return custodies().filter((c) => c.employeeId === userId && c.status !== "Cancelled").sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
/** Previous holders of an asset (BR-09-04). */
export function holdersOf(assetId: string) {
  return custodies().filter((c) => c.items.some((i) => i.assetId === assetId)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
export interface CustodyFilter { status?: string; method?: string; employee?: string; department?: string; branch?: string; location?: string; from?: string; to?: string }
export function filterCustody(u: User, f: CustodyFilter) {
  if (!can(u, "custody.manage") && !can(u, "asset.view")) return custodies().filter((c) => c.employeeId === u.id);
  return custodies().filter((c) =>
    (!f.status || c.status === f.status) && (!f.method || c.method === f.method) && (!f.employee || c.employeeId === f.employee) &&
    (!f.department || c.employeeSnapshot.departmentId === f.department) && (!f.branch || c.employeeSnapshot.branchId === f.branch) &&
    (!f.location || c.location.toLowerCase().includes(f.location.toLowerCase())) && (!f.from || c.handoverDate >= f.from) && (!f.to || c.handoverDate <= f.to),
  ).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
export function custodyRow(c: Custody) {
  return {
    id: c.id, employee: c.employeeSnapshot.nameEn, employeeNo: c.employeeSnapshot.employeeNo, department: getDept(c.employeeSnapshot.departmentId)?.nameEn ?? c.employeeSnapshot.departmentId,
    branch: getBranch(c.employeeSnapshot.branchId)?.nameEn ?? c.employeeSnapshot.branchId, location: c.location, assets: c.items.map((i) => i.tag).join(" "),
    status: c.status, method: c.method, proof: c.confirmation ? `${c.confirmation.method}:${c.confirmation.receiptNo}` : "", handoverDate: c.handoverDate,
    confirmedAt: c.confirmation?.at ?? "", returnedAt: c.returnedAt ?? "", responsible: userName(c.responsibleId, "en"), rejected: c.rejection && !c.rejection.handledAt ? "yes" : "",
  };
}
export function openCustodyCount(userId: string) {
  return custodies().filter((c) => c.employeeId === userId && isOpen(c)).reduce((s, c) => s + c.items.filter((i) => !i.returnedAt).length, 0);
}
export function availableCount(typeKey?: string) {
  const t = typeKey ? typeByKey(typeKey) : undefined;
  if (typeKey && !t) return 0;
  return assets().filter((a) => isAvailableForHandover(a) && (!t || a.typeId === t.id)).length;
}
export function attachmentsForCustody(u: User, id: string) {
  return attachmentsOf("custody", id, u);
}

// ------------------------------------------------------------------ registrations
provide("assets.openCustodyCount", openCustodyCount);
provide("assets.availableCount", availableCount);
registerAttachmentViewer("custody", (u, id) => { const c = getCustody(id); return !!c && canViewCustody(u, c); });
registerProfileSection({
  key: "custody", order: 20,
  title: (lang) => (lang === "ar" ? "العهد والأصول" : "Custody & assets"),
  rows: (userId, viewer, lang) => {
    if (viewer.id !== userId && !can(viewer, "asset.view") && !can(viewer, "custody.manage") && viewer.id !== getUser(userId)?.managerId) return [];
    const L: Record<string, [string, string]> = { Reserved: ["محجوزة", "Reserved"], Pending: ["بانتظار التأكيد", "Pending"], Confirmed: ["مؤكدة", "Confirmed"], Returned: ["مُعادة", "Returned"] };
    return custodyOf(userId).flatMap((c) => c.items.map((i) => ({
      label: `${i.tag} · ${i.description}`,
      value: `${c.id} · ${(L[i.returnedAt ? "Returned" : c.status] ?? [c.status, c.status])[lang === "ar" ? 0 : 1]}${c.rejection && !c.rejection.handledAt ? (lang === "ar" ? " (مرفوضة)" : " (rejected)") : ""}`,
      href: `/custody/${c.id}`,
      status: i.returnedAt ? "Returned" : c.status,
    })));
  },
});
registerDataset({
  key: "custody", labelAr: "العهد", labelEn: "Custody", permission: "asset.view",
  columns: [
    { key: "id", labelAr: "رقم العهدة", labelEn: "Custody no.", type: "string" },
    { key: "employee", labelAr: "الموظف", labelEn: "Employee", type: "string" },
    { key: "employeeNo", labelAr: "الرقم الوظيفي", labelEn: "Employee no.", type: "string" },
    { key: "department", labelAr: "الإدارة", labelEn: "Department", type: "string" },
    { key: "branch", labelAr: "الفرع", labelEn: "Branch", type: "string" },
    { key: "location", labelAr: "الموقع", labelEn: "Location", type: "string" },
    { key: "assets", labelAr: "الأصول", labelEn: "Assets", type: "string" },
    { key: "status", labelAr: "الحالة", labelEn: "Status", type: "string" },
    { key: "method", labelAr: "طريقة الإثبات", labelEn: "Proof method", type: "string" },
    { key: "handoverDate", labelAr: "تاريخ التسليم", labelEn: "Handover date", type: "date" },
    { key: "confirmedAt", labelAr: "تاريخ التأكيد", labelEn: "Confirmed at", type: "date" },
    { key: "returnedAt", labelAr: "تاريخ الإرجاع", labelEn: "Returned at", type: "date" },
  ],
  rows: (u) => (can(u, "asset.view") || can(u, "custody.manage") ? custodies().map(custodyRow) : []),
  link: (r) => `/custody/${r.id}`,
});

// ------------------------------------------------------------------ demo (registerDemo)
registerDemo("assets", () => {
  const u = (id: string) => getUser(id)!;
  const it = u("u-sp1");
  const pick = (typeKey: string, branch = "BR-RUH", skip: string[] = []) => assets().find((a) => a.typeId === typeByKey(typeKey)?.id && a.branchId === branch && isAvailableForHandover(a) && !skip.includes(a.id))!;
  // 1) confirmed digital handover for u-emp1: laptop + monitor + phone in ONE record
  const lap = pick("laptop"), mon = pick("monitor"), mob = pick("mobile");
  const c1 = createHandover(it, { employeeId: "u-emp1", items: [{ assetId: lap.id }, { assetId: mon.id }, { assetId: mob.id }], method: "digital", location: "HQ – Floor 3" });
  const code = sendOtp(it, c1.id);
  verifyOtp(u("u-emp1"), c1.id, code);
  // 2) pending paper handover for u-emp3 (Dammam)
  const c2 = createHandover(u("u-sp2"), { employeeId: "u-emp3", items: [{ assetId: pick("laptop", "BR-DMM").id }], method: "paper", location: "Dammam – Floor 1" });
  markPaperPrinted(u("u-sp2"), c2.id);
  // 3) asset in maintenance
  openMaintenance(it, pick("laptop", "BR-RUH", [lap.id]).id, { kind: "corrective", fault: "Battery swelling", vendor: "Dell Technologies", cost: 450, parts: "Battery 4-cell" });
  // 4) stocktake with a discrepancy (one Riyadh IT-store asset not scanned + one unknown tag)
  const st = startStocktake(u("u-supmgr"), "BR-RUH", "HQ – IT store");
  const inStore = assets().filter((a) => a.branchId === "BR-RUH" && a.location === "HQ – IT store" && a.service !== "Retired" && a.service !== "Lost");
  recordScan(u("u-supmgr"), st.id, [...inStore.slice(1).map((a) => a.tag), "LAP-9999"].join("\n"));
});

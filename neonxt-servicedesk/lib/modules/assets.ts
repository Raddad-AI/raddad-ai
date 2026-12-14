/**
 * Module 09 – Asset register (BR-09-01, 05, 08, 14, 15, 17, 18, 19–22, flows 17 & 35).
 * Allocation status, physical condition and service status are kept separate (BR-09-14).
 * Custody/handover lives in ./custody.ts, consumables in ./inventory.ts.
 */
import { col, find, nextId, persist } from "../db";
import { nowIso, addDays } from "../clock";
import { audit } from "../audit";
import { assertCan, can, hasRole } from "../rbac";
import { fail } from "../errors";
import { notify } from "../notify";
import { registerJob } from "../hooks";
import { registerDataset } from "../registry";
import { getBranch, getUser, users } from "../directory";
import { evaluateForm, validateFields, type FieldDef } from "./forms";
import { registerAttachmentViewer } from "./attachments";
import { getTicket } from "./tickets";
import type { User } from "../types";

// ------------------------------------------------------------------ types
export type Allocation = "Available" | "Reserved" | "Pending" | "Assigned" | "Returned";
export type Condition = "New" | "Good" | "Fair" | "Damaged";
export type Service = "Ready" | "Maintenance" | "Inspection" | "Lost" | "Retired";
export const ALLOCATIONS: Allocation[] = ["Available", "Reserved", "Pending", "Assigned", "Returned"];
export const CONDITIONS: Condition[] = ["New", "Good", "Fair", "Damaged"];
export const SERVICES: Service[] = ["Ready", "Maintenance", "Inspection", "Lost", "Retired"];

export const ASSET_LABELS: Record<string, [string, string]> = {
  Available: ["متاح", "Available"], Reserved: ["محجوز", "Reserved"], Pending: ["بانتظار التأكيد", "Pending"], Assigned: ["مسلَّم", "Assigned"], Returned: ["مُعاد", "Returned"],
  New: ["جديد", "New"], Good: ["جيد", "Good"], Fair: ["مقبول", "Fair"], Damaged: ["تالف", "Damaged"],
  Ready: ["جاهز", "Ready"], Maintenance: ["صيانة", "Maintenance"], Inspection: ["فحص", "Inspection"], Lost: ["مفقود", "Lost"], Retired: ["مُكهَّن", "Retired"],
  Confirmed: ["مؤكدة", "Confirmed"], Cancelled: ["ملغاة", "Cancelled"], Open: ["مفتوح", "Open"], Completed: ["مكتمل", "Completed"], Approved: ["معتمد", "Approved"],
  digital: ["رقمي (رمز تحقق)", "Digital (OTP)"], paper: ["ورقي موقّع", "Signed paper"],
  found: ["مطابق", "Found"], missing: ["مفقود من الجرد", "Missing"], unexpected: ["غير متوقع", "Unexpected"],
  location_mismatch: ["اختلاف الموقع", "Location mismatch"], holder_mismatch: ["اختلاف الحائز", "Holder mismatch"], status_mismatch: ["اختلاف الحالة", "Status mismatch"],
  preventive: ["وقائية", "Preventive"], corrective: ["تصحيحية", "Corrective"],
};
export const al = (k: string | undefined, lang: "ar" | "en") => (k ? (ASSET_LABELS[k]?.[lang === "ar" ? 0 : 1] ?? k) : "—");

export interface SubStatus { key: string; labelAr: string; labelEn: string; active: boolean }
export interface AssetType {
  id: string; key: string; nameAr: string; nameEn: string; prefix: string; active: boolean;
  fields: FieldDef[]; disabledFields: string[]; subStatuses: SubStatus[];
  handoverTemplate: { accessories: string[]; termsAr: string; termsEn: string };
  warrantyAlertDays: number; createdAt: string;
}
export interface Asset {
  id: string; tag: string; barcode: string; serial: string; typeId: string; brand: string; model: string; specs: string;
  vendor: string; cost: number; purchaseDate: string; warrantyEnd: string; branchId: string; location: string;
  allocation: Allocation; condition: Condition; service: Service; inspectionPassed: boolean; subStatus?: string;
  custom: Record<string, any>; holderId?: string; custodyId?: string;
  warrantyAlertedFor?: string; retirementReview?: boolean; retiredAt?: string; retireReason?: string;
  createdAt: string; createdById: string;
}
export interface AssetEvent { id: string; assetId: string; at: string; actorId: string; type: string; note?: string; from?: string; to?: string; ref?: string }
export interface Maintenance {
  id: string; assetId: string; kind: "preventive" | "corrective"; fault: string; scheduledAt?: string; vendor?: string; cost: number;
  parts?: string; underWarranty: boolean; ticketId?: string; status: "Open" | "Completed"; result?: "passed" | "failed"; resultNote?: string;
  openedAt: string; openedById: string; completedAt?: string; prevService: Service;
}
export interface StocktakeLine { tag: string; assetId?: string; result: "found" | "missing" | "unexpected" | "location_mismatch" | "holder_mismatch" | "status_mismatch"; detail?: string }
export interface Stocktake {
  id: string; branchId: string; location?: string; status: "Open" | "Approved"; startedAt: string; startedById: string;
  scanned: string[]; lines: StocktakeLine[]; computedAt?: string;
  settlements: { assetId?: string; tag: string; action: "mark_lost" | "relocate" | "recover" | "exclude" | "none"; reason?: string }[];
  approvedById?: string; approvedAt?: string;
}

export const assetTypes = () => col<AssetType>("assetTypes");
export const assets = () => col<Asset>("assets");
export const assetEvents = () => col<AssetEvent>("assetEvents");
export const maintenanceRecords = () => col<Maintenance>("maintenance");
export const stocktakes = () => col<Stocktake>("stocktakes");
export const assetVendors = () => col<{ id: string; name: string }>("assetVendors");
export const getAsset = (id: string) => find<Asset>("assets", id);
export const getAssetType = (id?: string) => find<AssetType>("assetTypes", id);
export const typeByKey = (key: string) => assetTypes().find((t) => t.key === key);
export const mustAsset = (id: string) => getAsset(id) ?? fail("الأصل غير موجود", "Asset not found");

export function logAsset(assetId: string, actorId: string, type: string, extra: Partial<AssetEvent> = {}) {
  col<AssetEvent>("assetEvents").push({ id: nextId("AEV", 6), assetId, at: nowIso(), actorId, type, ...extra });
  persist();
}
const snap = (a: Asset) => ({ allocation: a.allocation, condition: a.condition, service: a.service, holderId: a.holderId, branchId: a.branchId, location: a.location });

/** BR-09-15: not allocated/reserved, technically ready, inspection passed, not lost/damaged. */
export function isAvailableForHandover(a: Asset) {
  const t = getAssetType(a.typeId);
  return a.allocation === "Available" && !a.custodyId && a.service === "Ready" && a.inspectionPassed && a.condition !== "Damaged" && !!t?.active;
}

// ------------------------------------------------------------------ asset types admin (BR-09-08)
export function saveAssetType(actor: User, input: { id?: string; key: string; nameAr: string; nameEn: string; prefix: string; warrantyAlertDays?: number }) {
  assertCan(actor, "asset.manage", "assetType", input.id ?? "new");
  if (!/^[a-z][a-z0-9_]*$/.test(input.key)) fail("مفتاح النوع غير صالح", "Invalid type key");
  if (!input.nameAr || !input.nameEn || !input.prefix) fail("الاسم بالعربية والإنجليزية والبادئة مطلوبة", "Arabic/English names and prefix are required");
  const dup = assetTypes().find((t) => t.key === input.key && t.id !== input.id);
  if (dup) fail("مفتاح النوع مستخدم", "Type key already exists");
  if (input.id) {
    const t = getAssetType(input.id) ?? fail("النوع غير موجود", "Type not found");
    const before = { ...t, fields: undefined };
    Object.assign(t, { nameAr: input.nameAr, nameEn: input.nameEn, prefix: input.prefix.toUpperCase(), warrantyAlertDays: input.warrantyAlertDays ?? t.warrantyAlertDays });
    persist();
    audit(actor.id, "assetType.update", "assetType", t.id, { before, after: { nameAr: t.nameAr, nameEn: t.nameEn, prefix: t.prefix } });
    return t;
  }
  const t: AssetType = {
    id: nextId("AT"), key: input.key, nameAr: input.nameAr, nameEn: input.nameEn, prefix: input.prefix.toUpperCase(), active: true,
    fields: [], disabledFields: [], subStatuses: [], handoverTemplate: { accessories: [], termsAr: "", termsEn: "" },
    warrantyAlertDays: input.warrantyAlertDays ?? 30, createdAt: nowIso(),
  };
  col<AssetType>("assetTypes").push(t);
  persist();
  audit(actor.id, "assetType.create", "assetType", t.id, { after: t });
  return t;
}

export function typeInUse(typeId: string) {
  return assets().some((a) => a.typeId === typeId);
}

/** Classifications in use are disabled, never deleted (BR-09-08). */
export function setAssetTypeActive(actor: User, id: string, active: boolean) {
  assertCan(actor, "asset.manage", "assetType", id);
  const t = getAssetType(id) ?? fail("النوع غير موجود", "Type not found");
  const before = t.active;
  t.active = active;
  persist();
  audit(actor.id, active ? "assetType.enable" : "assetType.disable", "assetType", id, { before: { active: before }, after: { active } });
}
export function deleteAssetType(actor: User, id: string) {
  assertCan(actor, "asset.manage", "assetType", id);
  const t = getAssetType(id) ?? fail("النوع غير موجود", "Type not found");
  if (typeInUse(id)) fail("لا يمكن حذف تصنيف مستخدم؛ قم بتعطيله بدلًا من ذلك", "A classification in use cannot be deleted – disable it instead");
  const arr = col<AssetType>("assetTypes");
  arr.splice(arr.indexOf(t), 1);
  persist();
  audit(actor.id, "assetType.delete", "assetType", id, { before: t });
}

export function addTypeField(actor: User, typeId: string, f: FieldDef) {
  assertCan(actor, "asset.manage", "assetType", typeId);
  const t = getAssetType(typeId) ?? fail("النوع غير موجود", "Type not found");
  const next = [...t.fields, f];
  const errs = validateFields(next);
  if (errs.length) fail(errs.join("; "));
  t.fields = next;
  persist();
  audit(actor.id, "assetType.field.add", "assetType", typeId, { after: f });
}
/** Removes an unused field; a field with stored values is disabled instead (BR-09-08). */
export function removeTypeField(actor: User, typeId: string, key: string): "deleted" | "disabled" {
  assertCan(actor, "asset.manage", "assetType", typeId);
  const t = getAssetType(typeId) ?? fail("النوع غير موجود", "Type not found");
  const used = assets().some((a) => a.typeId === typeId && a.custom?.[key] !== undefined && a.custom[key] !== "");
  if (used) {
    if (!t.disabledFields.includes(key)) t.disabledFields.push(key);
  } else {
    t.fields = t.fields.filter((f) => f.key !== key);
    t.disabledFields = t.disabledFields.filter((k) => k !== key);
  }
  persist();
  audit(actor.id, used ? "assetType.field.disable" : "assetType.field.delete", "assetType", typeId, { detail: key });
  return used ? "disabled" : "deleted";
}
export function enableTypeField(actor: User, typeId: string, key: string) {
  assertCan(actor, "asset.manage", "assetType", typeId);
  const t = getAssetType(typeId) ?? fail("النوع غير موجود", "Type not found");
  t.disabledFields = t.disabledFields.filter((k) => k !== key);
  persist();
  audit(actor.id, "assetType.field.enable", "assetType", typeId, { detail: key });
}
export const activeFields = (t: AssetType) => t.fields.filter((f) => !t.disabledFields.includes(f.key));

export function addSubStatus(actor: User, typeId: string, s: { key: string; labelAr: string; labelEn: string }) {
  assertCan(actor, "asset.manage", "assetType", typeId);
  const t = getAssetType(typeId) ?? fail("النوع غير موجود", "Type not found");
  if (!/^[a-z][a-z0-9_]*$/.test(s.key) || !s.labelAr || !s.labelEn) fail("بيانات الحالة غير مكتملة", "Status key and labels are required");
  if (t.subStatuses.some((x) => x.key === s.key)) fail("الحالة موجودة", "Status already exists");
  t.subStatuses.push({ ...s, active: true });
  persist();
  audit(actor.id, "assetType.status.add", "assetType", typeId, { after: s });
}
/** Statuses are toggled (never deleted) so history stays readable. */
export function toggleSubStatus(actor: User, typeId: string, key: string) {
  assertCan(actor, "asset.manage", "assetType", typeId);
  const t = getAssetType(typeId) ?? fail("النوع غير موجود", "Type not found");
  const s = t.subStatuses.find((x) => x.key === key) ?? fail("الحالة غير موجودة", "Status not found");
  s.active = !s.active;
  persist();
  audit(actor.id, s.active ? "assetType.status.enable" : "assetType.status.disable", "assetType", typeId, { detail: key });
}
export function saveHandoverTemplate(actor: User, typeId: string, tpl: { accessories: string[]; termsAr: string; termsEn: string }) {
  assertCan(actor, "asset.manage", "assetType", typeId);
  const t = getAssetType(typeId) ?? fail("النوع غير موجود", "Type not found");
  const before = t.handoverTemplate;
  t.handoverTemplate = { accessories: tpl.accessories.map((x) => x.trim()).filter(Boolean), termsAr: tpl.termsAr, termsEn: tpl.termsEn };
  persist();
  audit(actor.id, "assetType.template.update", "assetType", typeId, { before, after: t.handoverTemplate });
}

// ------------------------------------------------------------------ register (BR-09-01/05, flow 17)
export interface AssetInput {
  tag: string; serial: string; barcode?: string; typeId: string; brand?: string; model?: string; specs?: string; vendor?: string;
  cost?: number; purchaseDate?: string; warrantyEnd?: string; branchId: string; location?: string; condition?: Condition; custom?: Record<string, any>;
}
const norm = (s: string) => s.trim().toUpperCase();

function validateAsset(input: AssetInput, selfId?: string) {
  if (!input.tag?.trim()) fail("رقم الأصل مطلوب", "Asset number is required");
  if (!input.serial?.trim()) fail("الرقم التسلسلي مطلوب", "Serial number is required");
  if (assets().some((a) => a.id !== selfId && norm(a.tag) === norm(input.tag))) fail(`رقم الأصل ${input.tag} مكرر`, `Duplicate asset number ${input.tag}`);
  if (assets().some((a) => a.id !== selfId && norm(a.serial) === norm(input.serial))) fail(`الرقم التسلسلي ${input.serial} مكرر`, `Duplicate serial ${input.serial}`);
  if (input.barcode && assets().some((a) => a.id !== selfId && a.barcode && norm(a.barcode) === norm(input.barcode!))) fail(`الباركود ${input.barcode} مكرر`, `Duplicate barcode ${input.barcode}`);
  const t = getAssetType(input.typeId) ?? fail("نوع الأصل غير معروف", "Unknown asset type");
  if (!t.active && !selfId) fail("نوع الأصل معطل", "Asset type is disabled");
  if (!getBranch(input.branchId)) fail("الفرع غير معروف", "Unknown branch");
  if (input.condition && !CONDITIONS.includes(input.condition)) fail("حالة مادية غير صالحة", "Invalid condition");
  if (input.purchaseDate && input.warrantyEnd && input.warrantyEnd < input.purchaseDate) fail("نهاية الضمان قبل تاريخ الشراء", "Warranty end is before purchase date");
  const r = evaluateForm(activeFields(t), input.custom ?? {});
  if (r.errors.length) fail(r.errors.map((e) => e.ar).join("؛ "), r.errors.map((e) => e.en).join("; "));
  return { t, custom: r.data };
}

export function createAsset(actor: User, input: AssetInput): Asset {
  assertCan(actor, "asset.manage", "asset", "new");
  const { custom } = validateAsset(input);
  const a: Asset = {
    id: nextId("AST"), tag: input.tag.trim(), serial: input.serial.trim(), barcode: input.barcode?.trim() || input.tag.trim(),
    typeId: input.typeId, brand: input.brand ?? "", model: input.model ?? "", specs: input.specs ?? "", vendor: input.vendor ?? "",
    cost: Number(input.cost ?? 0) || 0, purchaseDate: input.purchaseDate ?? "", warrantyEnd: input.warrantyEnd ?? "",
    branchId: input.branchId, location: input.location ?? "", allocation: "Available", condition: input.condition ?? "New",
    service: "Ready", inspectionPassed: true, custom, createdAt: nowIso(), createdById: actor.id,
  };
  if (a.condition === "Damaged") { a.service = "Inspection"; a.inspectionPassed = false; }
  col<Asset>("assets").push(a);
  persist();
  logAsset(a.id, actor.id, "registered", { to: a.allocation });
  audit(actor.id, "asset.create", "asset", a.id, { after: a });
  return a;
}

export function updateAsset(actor: User, id: string, patch: Partial<AssetInput> & { subStatus?: string }) {
  assertCan(actor, "asset.manage", "asset", id);
  const a = mustAsset(id);
  if (a.service === "Retired") fail("لا يمكن تعديل أصل مُكهَّن", "Retired assets are read-only");
  const merged: AssetInput = { ...a, ...patch, custom: patch.custom ?? a.custom } as any;
  const { custom } = validateAsset(merged, id);
  const before = { ...a };
  const t = getAssetType(a.typeId)!;
  if (patch.subStatus !== undefined && patch.subStatus !== "" && !t.subStatuses.some((s) => s.key === patch.subStatus && s.active)) fail("حالة فرعية غير مفعلة", "Sub-status is not active");
  Object.assign(a, {
    tag: merged.tag.trim(), serial: merged.serial.trim(), barcode: merged.barcode ?? a.barcode, brand: merged.brand ?? "", model: merged.model ?? "",
    specs: merged.specs ?? "", vendor: merged.vendor ?? "", cost: Number(merged.cost ?? 0) || 0, purchaseDate: merged.purchaseDate ?? "",
    warrantyEnd: merged.warrantyEnd ?? "", branchId: merged.branchId, location: merged.location ?? "", custom: { ...a.custom, ...custom },
    subStatus: patch.subStatus === undefined ? a.subStatus : patch.subStatus || undefined,
  });
  if (before.warrantyEnd !== a.warrantyEnd) a.warrantyAlertedFor = undefined;
  persist();
  if (before.branchId !== a.branchId || before.location !== a.location) logAsset(id, actor.id, "relocated", { from: `${before.branchId}/${before.location}`, to: `${a.branchId}/${a.location}` });
  logAsset(id, actor.id, "updated");
  audit(actor.id, "asset.update", "asset", id, { before, after: a });
  return a;
}

/** Flow 17 import: each row is validated alone; duplicates (tag/serial) are rejected with a reason. */
export function importAssetsCsv(actor: User, text: string) {
  assertCan(actor, "asset.manage", "asset", "import");
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) fail("الملف لا يحتوي على صفوف", "CSV has no data rows");
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  if (!header.includes("tag") || !header.includes("serial") || !header.includes("type")) fail("الأعمدة المطلوبة: tag, serial, type", "Required columns: tag, serial, type");
  const created: Asset[] = [];
  const rejected: { row: number; tag: string; reasonAr: string; reasonEn: string }[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    const r: Record<string, string> = Object.fromEntries(header.map((h, j) => [h, cells[j] ?? ""]));
    const type = typeByKey(r.type.toLowerCase()) ?? assetTypes().find((t) => t.nameEn.toLowerCase() === r.type.toLowerCase());
    const branch = getBranch(r.branch) ?? col<any>("branches").find((b) => b.nameEn.toLowerCase() === (r.branch ?? "").toLowerCase());
    const custom: Record<string, any> = {};
    for (const k of Object.keys(r)) if (k.startsWith("custom.")) custom[k.slice(7)] = r[k];
    try {
      if (!type) fail("نوع غير معروف", `Unknown type "${r.type}"`);
      created.push(createAsset(actor, {
        tag: r.tag, serial: r.serial, barcode: r.barcode, typeId: type.id, brand: r.brand, model: r.model, specs: r.specs, vendor: r.vendor,
        cost: Number(r.cost) || 0, purchaseDate: r.purchasedate, warrantyEnd: r.warrantyend, branchId: branch?.id ?? r.branch, location: r.location,
        condition: (r.condition as Condition) || "New", custom,
      }));
    } catch (e: any) {
      rejected.push({ row: i + 1, tag: r.tag, reasonAr: e.messageAr ?? e.message, reasonEn: e.messageEn ?? e.message });
    }
  }
  audit(actor.id, "asset.import", "asset", "import", { detail: `created=${created.length} rejected=${rejected.length}` });
  return { created, rejected };
}

// ------------------------------------------------------------------ service status, maintenance & inspection (BR-09-17, flow 35)
export function openMaintenance(actor: User, assetId: string, input: { kind: "preventive" | "corrective"; fault: string; scheduledAt?: string; vendor?: string; cost?: number; parts?: string; underWarranty?: boolean; ticketId?: string }) {
  assertCan(actor, "asset.manage", "asset", assetId);
  const a = mustAsset(assetId);
  if (a.service === "Retired" || a.service === "Lost") fail("لا يمكن صيانة أصل مكهن أو مفقود", "Retired or lost assets cannot be maintained");
  if (maintenanceRecords().some((m) => m.assetId === assetId && m.status === "Open")) fail("يوجد سجل صيانة مفتوح لهذا الأصل", "This asset already has an open maintenance record");
  if (!input.fault?.trim()) fail("وصف العطل/العمل مطلوب", "Fault/work description is required");
  if (input.ticketId && !getTicket(input.ticketId)) fail("التذكرة المرتبطة غير موجودة", "Linked ticket not found");
  const m: Maintenance = {
    id: nextId("MNT"), assetId, kind: input.kind, fault: input.fault.trim(), scheduledAt: input.scheduledAt, vendor: input.vendor, cost: Number(input.cost ?? 0) || 0,
    parts: input.parts, underWarranty: input.underWarranty ?? (!!a.warrantyEnd && a.warrantyEnd >= nowIso().slice(0, 10)), ticketId: input.ticketId || undefined,
    status: "Open", openedAt: nowIso(), openedById: actor.id, prevService: a.service,
  };
  col<Maintenance>("maintenance").push(m);
  const before = snap(a);
  a.service = "Maintenance"; // allocation & custody are NOT touched (acceptance BR-09-17)
  persist();
  logAsset(assetId, actor.id, "maintenance.open", { from: before.service, to: "Maintenance", ref: m.id, note: m.fault });
  audit(actor.id, "asset.maintenance.open", "asset", assetId, { before, after: { ...snap(a), maintenanceId: m.id } });
  return m;
}

export function completeMaintenance(actor: User, maintenanceId: string, input: { result: "passed" | "failed"; cost?: number; parts?: string; note?: string }) {
  const m = find<Maintenance>("maintenance", maintenanceId) ?? fail("سجل الصيانة غير موجود", "Maintenance record not found");
  assertCan(actor, "asset.manage", "asset", m.assetId);
  if (m.status !== "Open") fail("سجل الصيانة مغلق", "Maintenance record is already closed");
  const a = mustAsset(m.assetId);
  m.status = "Completed";
  m.result = input.result;
  m.completedAt = nowIso();
  if (input.cost !== undefined && !isNaN(input.cost)) m.cost = Number(input.cost);
  if (input.parts) m.parts = input.parts;
  m.resultNote = input.note;
  const before = snap(a);
  if (input.result === "passed") {
    a.service = "Inspection"; // inspect after repair
    a.inspectionPassed = false;
  } else {
    a.retirementReview = true; // flow 35: repair failed -> retirement review
  }
  persist();
  logAsset(a.id, actor.id, "maintenance.complete", { from: before.service, to: a.service, ref: m.id, note: input.result });
  audit(actor.id, "asset.maintenance.complete", "asset", a.id, { before, after: { ...snap(a), result: input.result } });
  return m;
}

/** Inspection: becomes ready only when passed and not damaged; becomes Available only if unallocated. */
export function inspectAsset(actor: User, assetId: string, input: { passed: boolean; condition: Condition; note?: string }) {
  assertCan(actor, "asset.manage", "asset", assetId);
  const a = mustAsset(assetId);
  if (a.service === "Retired" || a.service === "Lost") fail("لا يمكن فحص أصل مكهن أو مفقود", "Retired or lost assets cannot be inspected");
  if (maintenanceRecords().some((m) => m.assetId === assetId && m.status === "Open")) fail("أغلق سجل الصيانة قبل الفحص", "Close the open maintenance record before inspection");
  if (!CONDITIONS.includes(input.condition)) fail("حالة مادية غير صالحة", "Invalid condition");
  const before = snap(a);
  a.condition = input.condition;
  const ok = input.passed && input.condition !== "Damaged";
  a.inspectionPassed = ok;
  if (ok) {
    a.service = "Ready";
    a.retirementReview = false;
    if ((a.allocation === "Returned" || a.allocation === "Available") && !a.custodyId) a.allocation = "Available";
  } else {
    a.service = "Maintenance"; // flow 35: not ready -> maintenance
  }
  persist();
  logAsset(assetId, actor.id, "inspection", { from: before.service, to: a.service, note: `${ok ? "passed" : "failed"} ${input.note ?? ""}`.trim() });
  audit(actor.id, "asset.inspect", "asset", assetId, { before, after: snap(a) });
  return a;
}

export function markLost(actor: User, assetId: string, reason: string) {
  assertCan(actor, "asset.manage", "asset", assetId);
  const a = mustAsset(assetId);
  if (!reason?.trim()) fail("السبب مطلوب", "Reason is required");
  if (a.service === "Retired") fail("الأصل مكهن", "Asset is retired");
  const before = snap(a);
  a.service = "Lost";
  a.inspectionPassed = false;
  persist();
  logAsset(assetId, actor.id, "lost", { from: before.service, to: "Lost", note: reason });
  audit(actor.id, "asset.lost", "asset", assetId, { before, after: snap(a), detail: reason });
}

/** End of life: only when not held/reserved; history is preserved (nothing deleted). */
export function retireAsset(actor: User, assetId: string, reason: string) {
  assertCan(actor, "asset.manage", "asset", assetId);
  const a = mustAsset(assetId);
  if (!reason?.trim()) fail("سبب التكهين مطلوب", "Retirement reason is required");
  if (a.service === "Retired") fail("الأصل مكهن مسبقًا", "Asset already retired");
  if (a.custodyId || ["Reserved", "Pending", "Assigned"].includes(a.allocation)) fail("لا يمكن تكهين أصل في عهدة؛ استلمه أولًا", "Asset is in custody – receive it back before retiring");
  if (maintenanceRecords().some((m) => m.assetId === assetId && m.status === "Open")) fail("أغلق سجل الصيانة أولًا", "Close the open maintenance record first");
  const before = snap(a);
  a.service = "Retired";
  a.allocation = "Returned";
  a.inspectionPassed = false;
  a.retiredAt = nowIso();
  a.retireReason = reason;
  a.retirementReview = false;
  persist();
  logAsset(assetId, actor.id, "retired", { from: before.service, to: "Retired", note: reason });
  audit(actor.id, "asset.retire", "asset", assetId, { before, after: snap(a), detail: reason });
}

// ------------------------------------------------------------------ warranty job (BR-09-03)
export function runWarrantyAlerts() {
  const today = nowIso().slice(0, 10);
  const managers = users().filter((u) => u.status === "active" && hasRole(u, "manager") && can(u, "asset.manage") && u.departmentId === "D-IT").map((u) => u.id);
  let sent = 0;
  for (const a of assets()) {
    if (!a.warrantyEnd || a.service === "Retired" || a.warrantyEnd < today) continue;
    const days = getAssetType(a.typeId)?.warrantyAlertDays ?? 30;
    if (a.warrantyEnd > addDays(nowIso(), days).slice(0, 10)) continue;
    if (a.warrantyAlertedFor === a.warrantyEnd) continue; // alert once per warranty end
    a.warrantyAlertedFor = a.warrantyEnd;
    notify(managers, "asset.warranty", `Warranty ending: ${a.tag}`, `Warranty of ${a.tag} (${a.brand} ${a.model}) ends on ${a.warrantyEnd}.`, { link: `/assets/${a.id}`, channels: ["inapp", "email"] });
    logAsset(a.id, "system", "warranty.alert", { note: a.warrantyEnd });
    sent++;
  }
  persist();
  return sent;
}
registerJob("assets.warranty", runWarrantyAlerts);

// ------------------------------------------------------------------ stocktake (BR-09-18)
export function startStocktake(actor: User, branchId: string, location?: string) {
  assertCan(actor, "asset.manage", "stocktake", "new");
  if (!getBranch(branchId)) fail("الفرع غير معروف", "Unknown branch");
  if (stocktakes().some((s) => s.status === "Open" && s.branchId === branchId && (s.location ?? "") === (location ?? ""))) fail("يوجد جرد مفتوح لنفس الموقع", "An open stocktake already exists for this location");
  const s: Stocktake = { id: nextId("STK"), branchId, location: location || undefined, status: "Open", startedAt: nowIso(), startedById: actor.id, scanned: [], lines: [], settlements: [] };
  col<Stocktake>("stocktakes").push(s);
  persist();
  audit(actor.id, "stocktake.start", "stocktake", s.id, { after: { branchId, location } });
  return s;
}

const inScope = (s: Stocktake, a: Asset) => a.branchId === s.branchId && (!s.location || a.location === s.location);

/**
 * Scan lines: `TAG` or `TAG,EMPLOYEE_NO` (holder seen). Tags, barcodes and serials are accepted.
 * Results: found, missing, unexpected, location_mismatch, holder_mismatch, status_mismatch.
 */
export function recordScan(actor: User, id: string, text: string) {
  assertCan(actor, "asset.manage", "stocktake", id);
  const s = find<Stocktake>("stocktakes", id) ?? fail("الجرد غير موجود", "Stocktake not found");
  if (s.status !== "Open") fail("الجرد معتمد ولا يمكن تعديله", "Stocktake is approved and locked");
  const scanned = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const lines: StocktakeLine[] = [];
  const seen = new Set<string>();
  for (const raw of scanned) {
    const [code, empNo] = raw.split(/[,;\t]/).map((x) => x.trim());
    const a = assets().find((x) => [x.tag, x.barcode, x.serial].some((v) => v && norm(v) === norm(code)));
    if (!a || a.service === "Retired") { lines.push({ tag: code, assetId: a?.id, result: "unexpected", detail: a ? "retired" : "unknown tag" }); continue; }
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    if (!inScope(s, a)) { lines.push({ tag: a.tag, assetId: a.id, result: "location_mismatch", detail: `${a.branchId}/${a.location}` }); continue; }
    if (empNo) {
      const holder = getUser(a.holderId);
      if ((holder?.employeeNo ?? "") !== empNo) { lines.push({ tag: a.tag, assetId: a.id, result: "holder_mismatch", detail: `register=${holder?.employeeNo ?? "-"} seen=${empNo}` }); continue; }
    }
    if (a.service === "Lost") { lines.push({ tag: a.tag, assetId: a.id, result: "status_mismatch", detail: "registered as Lost" }); continue; }
    lines.push({ tag: a.tag, assetId: a.id, result: "found" });
  }
  for (const a of assets()) if (inScope(s, a) && a.service !== "Retired" && a.service !== "Lost" && !seen.has(a.id)) lines.push({ tag: a.tag, assetId: a.id, result: "missing" });
  s.scanned = scanned;
  s.lines = lines;
  s.computedAt = nowIso();
  persist();
  for (const l of lines) if (l.assetId) logAsset(l.assetId, actor.id, "stocktake.scan", { ref: s.id, note: l.result });
  audit(actor.id, "stocktake.scan", "stocktake", id, { detail: `${scanned.length} scans, ${lines.filter((l) => l.result !== "found").length} discrepancies` });
  return s;
}

/** Approve settlements; exclusion requires a documented reason; every decision is kept in asset history. */
export function approveStocktake(actor: User, id: string, settlements: Stocktake["settlements"]) {
  assertCan(actor, "asset.manage", "stocktake", id);
  if (!hasRole(actor, "manager", "admin")) fail("اعتماد التسويات يتطلب مديرًا", "Settlement approval requires a manager");
  const s = find<Stocktake>("stocktakes", id) ?? fail("الجرد غير موجود", "Stocktake not found");
  if (s.status !== "Open") fail("الجرد معتمد مسبقًا", "Stocktake already approved");
  if (!s.computedAt) fail("سجّل المسح أولًا", "Record the scan first");
  for (const st of settlements) {
    if (st.action === "exclude" && !st.reason?.trim()) fail(`الاستبعاد يتطلب سببًا موثقًا (${st.tag})`, `Exclusion requires a documented reason (${st.tag})`);
  }
  for (const st of settlements) {
    const a = st.assetId ? getAsset(st.assetId) : undefined;
    if (!a || st.action === "none") continue;
    const before = snap(a);
    if (st.action === "mark_lost") { a.service = "Lost"; a.inspectionPassed = false; }
    if (st.action === "relocate") { a.branchId = s.branchId; if (s.location) a.location = s.location; }
    if (st.action === "recover" && a.service === "Lost") { a.service = "Inspection"; }
    logAsset(a.id, actor.id, `stocktake.${st.action}`, { ref: s.id, note: st.reason, from: JSON.stringify(before), to: JSON.stringify(snap(a)) });
    audit(actor.id, `stocktake.settle.${st.action}`, "asset", a.id, { before, after: snap(a), detail: `${s.id} ${st.reason ?? ""}` });
  }
  s.settlements = settlements;
  s.status = "Approved";
  s.approvedById = actor.id;
  s.approvedAt = nowIso();
  persist();
  audit(actor.id, "stocktake.approve", "stocktake", id, { after: { settlements } });
  return s;
}

// ------------------------------------------------------------------ reporting & filters (BR-09-19..22)
export interface AssetFilter {
  q?: string; type?: string; employee?: string; department?: string; branch?: string; from?: string; to?: string;
  allocation?: string; service?: string; condition?: string; vendor?: string; view?: string;
}
/** Predefined KPI views – the dashboard card counts and the list use the SAME predicate (BR-09-21/22). */
export const VIEWS: Record<string, { ar: string; en: string; test: (a: Asset) => boolean }> = {
  all: { ar: "كل الأصول", en: "All assets", test: () => true },
  available: { ar: "متاح للتسليم", en: "Available for handover", test: isAvailableForHandover },
  reserved: { ar: "محجوز / بانتظار التأكيد", en: "Reserved / pending", test: (a) => a.allocation === "Reserved" || a.allocation === "Pending" },
  assigned: { ar: "مسلَّم", en: "Assigned", test: (a) => a.allocation === "Assigned" },
  maintenance: { ar: "تحت الصيانة", en: "Under maintenance", test: (a) => a.service === "Maintenance" },
  inspection: { ar: "تحت الفحص", en: "Under inspection", test: (a) => a.service === "Inspection" },
  damaged: { ar: "تالف", en: "Damaged", test: (a) => a.condition === "Damaged" && a.service !== "Retired" },
  lost: { ar: "مفقود", en: "Lost", test: (a) => a.service === "Lost" },
  retired: { ar: "مكهَّن", en: "Retired", test: (a) => a.service === "Retired" },
  warranty: { ar: "ضمان ينتهي خلال 90 يومًا", en: "Warranty ending ≤ 90 days", test: (a) => !!a.warrantyEnd && a.service !== "Retired" && a.warrantyEnd >= nowIso().slice(0, 10) && a.warrantyEnd <= addDays(nowIso(), 90).slice(0, 10) },
};

export function filterAssets(user: User, f: AssetFilter): Asset[] {
  if (!can(user, "asset.view")) return [];
  const view = VIEWS[f.view ?? "all"] ?? VIEWS.all;
  const q = (f.q ?? "").toLowerCase();
  return assets().filter((a) => {
    if (!view.test(a)) return false;
    if (f.type && a.typeId !== f.type && getAssetType(a.typeId)?.key !== f.type) return false;
    if (f.branch && a.branchId !== f.branch) return false;
    if (f.allocation && a.allocation !== f.allocation) return false;
    if (f.service && a.service !== f.service) return false;
    if (f.condition && a.condition !== f.condition) return false;
    if (f.vendor && a.vendor !== f.vendor) return false;
    if (f.employee && a.holderId !== f.employee) return false;
    if (f.department && getUser(a.holderId)?.departmentId !== f.department) return false;
    if (f.from && (a.purchaseDate || "") < f.from) return false;
    if (f.to && (a.purchaseDate || "9999") > f.to) return false;
    if (q && ![a.tag, a.serial, a.barcode, a.brand, a.model, a.location].some((v) => (v ?? "").toLowerCase().includes(q))) return false;
    return true;
  });
}

export function assetKpis(user: User, f: AssetFilter = {}) {
  return Object.keys(VIEWS).map((k) => ({ key: k, ar: VIEWS[k].ar, en: VIEWS[k].en, count: filterAssets(user, { ...f, view: k }).length }));
}

export function assetRow(a: Asset) {
  const t = getAssetType(a.typeId);
  const h = getUser(a.holderId);
  return {
    id: a.id, tag: a.tag, serial: a.serial, barcode: a.barcode, type: t?.nameEn ?? a.typeId, brand: a.brand, model: a.model, vendor: a.vendor,
    cost: a.cost, purchaseDate: a.purchaseDate, warrantyEnd: a.warrantyEnd, branch: getBranch(a.branchId)?.nameEn ?? a.branchId, location: a.location,
    allocation: a.allocation, condition: a.condition, service: a.service, holder: h?.nameEn ?? "", holderNo: h?.employeeNo ?? "", department: h?.departmentId ?? "",
    custodyId: a.custodyId ?? "",
  };
}

export function assetHistory(assetId: string) {
  return assetEvents().filter((e) => e.assetId === assetId).sort((a, b) => (a.at < b.at ? 1 : -1));
}

export function maintenanceReport(user: User, f: { from?: string; to?: string; branch?: string } = {}) {
  if (!can(user, "asset.view")) return { rows: [], total: 0 };
  const rows = maintenanceRecords().filter((m) => {
    const a = getAsset(m.assetId);
    if (f.branch && a?.branchId !== f.branch) return false;
    if (f.from && m.openedAt.slice(0, 10) < f.from) return false;
    if (f.to && m.openedAt.slice(0, 10) > f.to) return false;
    return true;
  });
  return { rows, total: rows.reduce((s, m) => s + (m.cost || 0), 0) };
}

export function breakdown(list: Asset[], key: "allocation" | "service" | "condition" | "branchId" | "typeId") {
  const out: Record<string, number> = {};
  for (const a of list) out[a[key] as string] = (out[a[key] as string] ?? 0) + 1;
  return out;
}

// ------------------------------------------------------------------ registrations
registerAttachmentViewer("asset", (u) => can(u, "asset.view"));
registerDataset({
  key: "assets", labelAr: "سجل الأصول", labelEn: "Asset register", permission: "asset.view",
  columns: [
    { key: "tag", labelAr: "رقم الأصل", labelEn: "Asset no.", type: "string" },
    { key: "serial", labelAr: "التسلسلي", labelEn: "Serial", type: "string" },
    { key: "type", labelAr: "النوع", labelEn: "Type", type: "string" },
    { key: "brand", labelAr: "الماركة", labelEn: "Brand", type: "string" },
    { key: "model", labelAr: "الطراز", labelEn: "Model", type: "string" },
    { key: "vendor", labelAr: "المورد", labelEn: "Vendor", type: "string" },
    { key: "cost", labelAr: "التكلفة", labelEn: "Cost", type: "number" },
    { key: "purchaseDate", labelAr: "تاريخ الشراء", labelEn: "Purchase date", type: "date" },
    { key: "warrantyEnd", labelAr: "نهاية الضمان", labelEn: "Warranty end", type: "date" },
    { key: "branch", labelAr: "الفرع", labelEn: "Branch", type: "string" },
    { key: "location", labelAr: "الموقع", labelEn: "Location", type: "string" },
    { key: "allocation", labelAr: "حالة التخصيص", labelEn: "Allocation", type: "string" },
    { key: "condition", labelAr: "الحالة المادية", labelEn: "Condition", type: "string" },
    { key: "service", labelAr: "حالة الخدمة", labelEn: "Service status", type: "string" },
    { key: "holder", labelAr: "الحائز", labelEn: "Holder", type: "string" },
  ],
  rows: (u) => filterAssets(u, {}).map(assetRow),
  link: (r) => `/assets/${r.id}`,
});

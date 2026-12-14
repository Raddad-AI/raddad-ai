/**
 * Module 13 (part 2): license register, catalog administration, requests/reservations/allocation,
 * revocation/transfer/plan change, onboarding/offboarding, cost, provider import & reconciliation, reports.
 * Entitlements (purchased) are kept separate from assignments (BR-13-05). Seat balance:
 *   valid = purchased − expired − suspended; available = valid − assigned − reserved − consumed (non-reusable)
 */
import crypto from "crypto";
import { col, find, nextId, persist } from "../db";
import { addDays, nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can, PERMISSIONS } from "../rbac";
import { fail, ForbiddenError } from "../errors";
import { addGuard, on, registerJob } from "../hooks";
import { notify } from "../notify";
import { getDept, getUser, users, usersWithGroup } from "../directory";
import { provide, registerDataset, registerProfileSection } from "../registry";
import type { Task, Ticket, User } from "../types";
import { createTicket, getTicket, logEvent } from "./tickets";
import { createTask } from "./tasks";
import { createTemplate, ensureDraft, getTemplate, getVersion, publishDraft, setAudience, updateDraft } from "./catalog";
import { saveRule } from "./approvals";
import type { FieldDef } from "./forms";
import { contracts, createPurchase, getContract, getPurchase, getVendor, licSettings, vendors } from "./vendors";
import { licenseTemplateFields, type LicAction } from "../seed/licenses";
import { registerDemo } from "../seed/demo";

// ------------------------------------------------------------------ types
export type LicUnit = "per_user" | "per_device" | "enterprise" | "volume" | "concurrent" | "consumption";
export interface LicProduct { id: string; vendorId: string; name: string; nameAr: string; category: string; active: boolean; createdAt: string; history: any[] }
export interface LicPlan {
  id: string; productId: string; name: string; nameAr: string; unit: LicUnit; billingCycle: "monthly" | "annual" | "perpetual"; meteringUnit: string;
  status: "draft" | "published" | "disabled"; version: number; history: { version: number; at: string; byId: string; snapshot: any }[];
  listUnitCost: number; currency: string; eligibility: { subjectTypes: ("employee" | "device")[]; departmentIds: string[]; branchIds: string[] };
  allowMultiple: boolean; conflictsWith: string[]; reusable: boolean; calcRule: string; reorderThreshold: number; createdAt: string; updatedAt: string;
}
export interface Entitlement {
  id: string; planId: string; contractId?: string; subscriptionNo: string; entitlementType: "subscription" | "perpetual" | "consumption"; usageScope: string;
  quantity: number; suspendedQty: number; unitCost: number; currency: string; billingCycle: "monthly" | "annual" | "perpetual"; taxPct: number; discountPct: number;
  startDate: string; endDate?: string; renewalDate?: string; suspended: boolean; hasKey: boolean; invoiceRef?: string; purchaseId?: string; documentRef?: string;
  source: string; lastUpdateAt: string; history: { at: string; byId: string; change: string; before: any; after: any; documentRef?: string }[];
}
export type AssignmentStatus = "reserved" | "pending_verification" | "active" | "revoke_pending" | "revoked" | "released";
export interface Assignment {
  id: string; planId: string; entitlementId?: string; subjectType: "employee" | "device"; userId?: string; employeeNo?: string; assetTag?: string;
  departmentId?: string; branchId?: string; costCenter?: string; status: AssignmentStatus; requestId?: string; ticketId?: string;
  reservedAt?: string; reservationExpiresAt?: string; assignedAt?: string; executedAt?: string; executedById?: string; executionMethod?: string; providerRef?: string;
  verifiedAt?: string; verifiedById?: string; verificationSource?: string; replacesId?: string; transferredFromId?: string;
  revokeRequestedAt?: string; revokeReason?: string; revokeEffectiveDate?: string; revokeTicketId?: string; revokeTaskId?: string; transferToUserId?: string;
  revokedAt?: string; revokeVerifiedById?: string; seatReturned?: boolean; releasedReason?: string;
  failures: { at: string; byId: string; phase: string; error: string }[]; lastActivityAt?: string; activitySource?: string; source: string; lastUpdateAt: string;
  history: { at: string; byId: string; event: string; note?: string }[];
}
export interface LicRequest {
  id: string; ticketId: string; action: LicAction; planId?: string; fromPlanId?: string; subjectType: "employee" | "device"; userId?: string; assetTag?: string;
  reason: string; approved: boolean; status: "pending_approval" | "waiting_supply" | "ready" | "pending_verification" | "completed" | "rejected" | "cancelled" | "expired";
  assignmentId?: string; targetAssignmentId?: string; purchaseIds: string[]; costDelta?: number; requesterId: string; createdAt: string; updatedAt: string;
  history: { at: string; byId: string; event: string; note?: string }[];
}
export interface Discrepancy {
  id: string; key: string; type: "count_mismatch" | "over_allocation" | "expired_in_use" | "departed_user" | "orphaned_provider"; planId: string; assignmentId?: string;
  details: string; internalCount?: number; providerCount?: number; source?: string; status: "open" | "settled"; detectedAt: string; lastSeenAt: string;
  settledAt?: string; settledById?: string; resolution?: string; action?: string;
}
export interface ProviderRecord { id: string; source: string; externalId: string; planId: string; employeeNo?: string; upn?: string; assetTag?: string; assignedAt?: string; lastActivityAt?: string; present: boolean; firstSeenAt: string; lastUpdateAt: string; history: { at: string; changes: Record<string, [any, any]> }[] }
export interface SyncRun { id: string; source: string; at: string; actorId: string; status: "ok" | "failed"; error?: string; received: number; created: number; updated: number; unchanged: number; removed: number }
export interface SourceInfo { id: string; firstSyncAt?: string; lastAttemptAt: string; lastSuccessAt?: string; lastError?: string; trusted: boolean; attempts: number; failures: number }

export const products = () => col<LicProduct>("licProducts");
export const plans = () => col<LicPlan>("licPlans");
export const entitlements = () => col<Entitlement>("licEntitlements");
export const assignments = () => col<Assignment>("licAssignments");
export const licRequests = () => col<LicRequest>("licRequests");
export const discrepancies = () => col<Discrepancy>("licDiscrepancies");
export const providerRecords = () => col<ProviderRecord>("licProviderRecords");
export const syncRuns = () => col<SyncRun>("licSyncRuns");
export const sources = () => col<SourceInfo>("licSources");
export const onboardingTemplates = () => col<any>("licOnboardingTemplates");
export const getPlan = (id?: string) => find<LicPlan>("licPlans", id);
export const getProduct = (id?: string) => find<LicProduct>("licProducts", id);
export const getAssignment = (id?: string) => find<Assignment>("licAssignments", id);
export const getRequest = (id?: string) => find<LicRequest>("licRequests", id);
export const getEntitlement = (id?: string) => find<Entitlement>("licEntitlements", id);
export const planLabel = (id?: string, lang: "ar" | "en" = "en") => {
  const p = getPlan(id);
  const pr = getProduct(p?.productId);
  return p ? (lang === "ar" ? `${pr?.nameAr ?? ""} – ${p.nameAr}` : `${pr?.name ?? ""} – ${p.name}`) : id ?? "—";
};
const hist = (r: { history: any[] }, byId: string, event: string, note?: string) => r.history.push({ at: nowIso(), byId, event, note });
const must = <T,>(v: T | undefined, ar: string, en: string): T => (v === undefined ? fail(ar, en) : v);

/** Permission granted explicitly or by "*" only (role wildcards like "license.*" do not count) – used for activation keys. */
export function canExplicit(user: User | undefined, perm: string) {
  return !!user && user.status === "active" && user.roles.some((r) => PERMISSIONS[r]?.some((p) => p === "*" || p === perm));
}
function assertExplicit(user: User, perm: string, entityType: string, id: string) {
  if (!canExplicit(user, perm)) {
    audit(user.id, perm, entityType, id, { result: "denied" });
    throw new ForbiddenError();
  }
}

// ------------------------------------------------------------------ seat balance (BR-13-07)
export const isExpired = (e: Entitlement) => e.billingCycle !== "perpetual" && !!e.endDate && e.endDate < nowIso();
export interface SeatCounts { purchased: number; expired: number; suspended: number; valid: number; assigned: number; reserved: number; consumed: number; available: number; unassigned: number; pendingRevoke: number }
export function planCounts(planId: string): SeatCounts {
  const ents = entitlements().filter((e) => e.planId === planId);
  const purchased = ents.reduce((a, e) => a + e.quantity, 0);
  const expired = ents.filter(isExpired).reduce((a, e) => a + e.quantity, 0);
  const suspended = ents.filter((e) => !isExpired(e)).reduce((a, e) => a + (e.suspended ? e.quantity : Math.min(e.suspendedQty, e.quantity)), 0);
  const valid = purchased - expired - suspended;
  const as = assignments().filter((a) => a.planId === planId);
  const assigned = as.filter((a) => a.status === "active" || a.status === "revoke_pending").length;
  const pendingRevoke = as.filter((a) => a.status === "revoke_pending").length;
  const reserved = as.filter((a) => a.status === "reserved" || a.status === "pending_verification").length;
  const consumed = as.filter((a) => a.status === "revoked" && a.seatReturned === false).length;
  return { purchased, expired, suspended, valid, assigned, reserved, consumed, pendingRevoke, available: Math.max(0, valid - assigned - reserved - consumed), unassigned: Math.max(0, valid - assigned - consumed) };
}
/** Allocation % = assigned / valid (BR-13-38 example: 120/130 = 92.3%). */
export const allocationPct = (c: SeatCounts) => (c.valid > 0 ? Math.round((c.assigned / c.valid) * 1000) / 10 : 0);
function bestEntitlement(planId: string) {
  return entitlements().filter((e) => e.planId === planId && !isExpired(e) && !e.suspended).sort((a, b) => String(b.endDate ?? "9999").localeCompare(String(a.endDate ?? "9999")))[0];
}

// ------------------------------------------------------------------ cost (BR-13-27/28)
const months = (cycle: string) => (cycle === "monthly" ? 1 : cycle === "annual" ? 12 : 0);
const fx = (cur: string) => Number(licSettings().fxRates?.[cur] ?? 1);
/** Monthly cost in SAR of one entitlement (perpetual = 0 recurring). */
export function entitlementMonthly(e: Entitlement) {
  const m = months(e.billingCycle);
  if (!m) return 0;
  return (e.unitCost * e.quantity * fx(e.currency) * (1 - (e.discountPct || 0) / 100) * (1 + (e.taxPct || 0) / 100)) / m;
}
export function entitlementOneTime(e: Entitlement) {
  return e.billingCycle === "perpetual" ? e.unitCost * e.quantity * fx(e.currency) * (1 - (e.discountPct || 0) / 100) * (1 + (e.taxPct || 0) / 100) : 0;
}
export function planCost(planId: string) {
  const ents = entitlements().filter((e) => e.planId === planId && !isExpired(e));
  const monthly = ents.reduce((a, e) => a + entitlementMonthly(e), 0);
  const actual = ents.filter((e) => e.invoiceRef).reduce((a, e) => a + entitlementMonthly(e), 0);
  const c = planCounts(planId);
  const seatMonthly = c.valid ? monthly / c.valid : 0;
  return { monthly, annual: monthly * 12, actualMonthly: actual, estimatedMonthly: monthly - actual, oneTime: ents.reduce((a, e) => a + entitlementOneTime(e), 0), seatMonthly, basis: actual === monthly ? "actual" : actual === 0 ? "estimated" : "mixed" };
}
/** Annual SAR cost of ONE seat (used by approval matrix conditions and purchases). */
export function annualSeatCost(planId?: string): number | undefined {
  const p = getPlan(planId);
  if (!p) return undefined;
  const e = bestEntitlement(p.id);
  const unit = e ? e.unitCost * fx(e.currency) * (1 - (e.discountPct || 0) / 100) * (1 + (e.taxPct || 0) / 100) : p.listUnitCost * fx(p.currency);
  const m = months(e?.billingCycle ?? p.billingCycle);
  return Math.round((m ? (unit * 12) / m : unit) * 100) / 100;
}
/** Cost distribution by approved rule (per assigned seat or per valid seat, remainder = unallocated). */
export function costDistribution(by: "employee" | "department" | "costCenter") {
  const rule = licSettings().costAllocationRule ?? "per_assigned_seat";
  const out = new Map<string, { key: string; monthly: number; seats: number; basis: Set<string> }>();
  const add = (key: string, v: number, basis: string) => {
    const r = out.get(key) ?? { key, monthly: 0, seats: 0, basis: new Set<string>() };
    r.monthly += v; r.seats += 1; r.basis.add(basis); out.set(key, r);
  };
  for (const p of plans()) {
    const cost = planCost(p.id);
    const c = planCounts(p.id);
    const active = assignments().filter((a) => a.planId === p.id && (a.status === "active" || a.status === "revoke_pending"));
    if (!cost.monthly) continue;
    const per = rule === "per_valid_seat" ? cost.seatMonthly : active.length ? cost.monthly / active.length : 0;
    for (const a of active) {
      const key = by === "employee" ? a.employeeNo ?? a.assetTag ?? a.id : by === "department" ? a.departmentId ?? "—" : a.costCenter ?? "—";
      add(key, per, cost.basis);
    }
    if (rule === "per_valid_seat" && c.valid > active.length) {
      const r = out.get("UNALLOCATED") ?? { key: "UNALLOCATED", monthly: 0, seats: 0, basis: new Set<string>() };
      r.monthly += (c.valid - active.length) * per; r.seats += c.valid - active.length; out.set("UNALLOCATED", r);
    }
  }
  return Array.from(out.values()).map((r) => ({ key: r.key, monthly: r.monthly, annual: r.monthly * 12, seats: r.seats, basis: Array.from(r.basis).join("/") })).sort((a, b) => b.monthly - a.monthly);
}

// ------------------------------------------------------------------ activation keys (BR-13-08)
function cipherKey() {
  return crypto.createHash("sha256").update(process.env.SD_SECRET_KEY || "neonxt-dev-secret-change-me").digest();
}
export function setActivationKey(actor: User, entitlementId: string, value: string) {
  assertExplicit(actor, "license.key.view", "entitlement", entitlementId);
  const e = getEntitlement(entitlementId) ?? fail("الاستحقاق غير موجود", "Entitlement not found");
  if (!value?.trim()) fail("المفتاح مطلوب", "Key value is required");
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", cipherKey(), iv);
  const data = Buffer.concat([c.update(value.trim(), "utf8"), c.final()]);
  const row = { id: e.id, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64"), updatedAt: nowIso() };
  const store = col<any>("licSecrets");
  const i = store.findIndex((x) => x.id === e.id);
  if (i >= 0) store[i] = row; else store.push(row);
  e.hasKey = true;
  persist();
  audit(actor.id, "license.key.stored", "entitlement", e.id); // value never logged
}
export function revealActivationKey(actor: User, entitlementId: string): string {
  assertExplicit(actor, "license.key.view", "entitlement", entitlementId);
  const row = col<any>("licSecrets").find((x) => x.id === entitlementId) ?? fail("لا يوجد مفتاح مخزن", "No key stored");
  const d = crypto.createDecipheriv("aes-256-gcm", cipherKey(), Buffer.from(row.iv, "base64"));
  d.setAuthTag(Buffer.from(row.tag, "base64"));
  const out = Buffer.concat([d.update(Buffer.from(row.data, "base64")), d.final()]).toString("utf8");
  audit(actor.id, "license.key.revealed", "entitlement", entitlementId);
  return out;
}

// ------------------------------------------------------------------ catalog administration (BR-13-09..13, flow 36)
export function saveProduct(actor: User, input: { id?: string; vendorId: string; name: string; nameAr: string; category?: string }) {
  assertCan(actor, "license.catalog.manage", "licProduct", input.id ?? "new");
  const v = getVendor(input.vendorId) ?? fail("المورد غير موجود", "Vendor not found");
  if (!v.active) fail("المورد معطل", "Vendor is disabled");
  if (!input.name?.trim() || !input.nameAr?.trim()) fail("الاسم العربي والإنجليزي مطلوبان", "Arabic and English names are required");
  if (products().some((p) => p.id !== input.id && p.vendorId === v.id && p.name.toLowerCase() === input.name.trim().toLowerCase())) fail("المنتج موجود مسبقًا لهذا المورد", "Product already exists for this vendor");
  if (input.id) {
    const p = getProduct(input.id) ?? fail("المنتج غير موجود", "Product not found");
    const before = { name: p.name, nameAr: p.nameAr, category: p.category, vendorId: p.vendorId };
    p.history.push({ at: nowIso(), byId: actor.id, before });
    Object.assign(p, { vendorId: v.id, name: input.name.trim(), nameAr: input.nameAr.trim(), category: input.category ?? p.category });
    persist();
    audit(actor.id, "license.product.update", "licProduct", p.id, { before, after: input });
    refreshRequestTemplates(actor);
    return p;
  }
  const p: LicProduct = { id: nextId("LP", 4), vendorId: v.id, name: input.name.trim(), nameAr: input.nameAr.trim(), category: input.category ?? "", active: true, createdAt: nowIso(), history: [] };
  products().push(p);
  persist();
  audit(actor.id, "license.product.create", "licProduct", p.id, { after: p });
  return p;
}
export function setProductActive(actor: User, id: string, active: boolean) {
  assertCan(actor, "license.catalog.manage", "licProduct", id);
  const p = getProduct(id) ?? fail("المنتج غير موجود", "Product not found");
  p.active = active;
  persist();
  audit(actor.id, active ? "license.product.enable" : "license.product.disable", "licProduct", id);
  refreshRequestTemplates(actor);
}
const planHasHistory = (id: string) => assignments().some((a) => a.planId === id) || entitlements().some((e) => e.planId === id) || (getPlan(id)?.history.length ?? 0) > 0 || getPlan(id)?.status !== "draft";
/** Products/plans with history are never deleted (BR-13-12). */
export function deleteProduct(actor: User, id: string) {
  assertCan(actor, "license.catalog.manage", "licProduct", id);
  if (plans().some((p) => p.productId === id)) fail("لا يمكن حذف منتج له خطط أو سجل؛ عطّله بدلاً من ذلك", "A product with plans/history cannot be deleted – disable it instead");
  const arr = products();
  arr.splice(arr.findIndex((p) => p.id === id), 1);
  persist();
  audit(actor.id, "license.product.delete", "licProduct", id);
}
export function deletePlan(actor: User, id: string) {
  assertCan(actor, "license.catalog.manage", "licPlan", id);
  getPlan(id) ?? fail("الخطة غير موجودة", "Plan not found");
  if (planHasHistory(id)) fail("لا يمكن حذف خطة لها سجل؛ عطّلها للتخصيص الجديد", "A plan with history cannot be deleted – disable it for new allocation");
  const arr = plans();
  arr.splice(arr.findIndex((p) => p.id === id), 1);
  persist();
  audit(actor.id, "license.plan.delete", "licPlan", id);
}
export type PlanInput = Partial<Omit<LicPlan, "id" | "status" | "version" | "history" | "createdAt" | "updatedAt">> & { id?: string; productId: string; name: string; nameAr: string };
/** Create a draft plan or edit an existing one (each edit of a published plan keeps a versioned snapshot). */
export function savePlan(actor: User, input: PlanInput) {
  assertCan(actor, "license.catalog.manage", "licPlan", input.id ?? "new");
  const pr = getProduct(input.productId) ?? fail("المنتج غير موجود", "Product not found");
  if (!input.name?.trim() || !input.nameAr?.trim()) fail("اسم الخطة مطلوب بالعربية والإنجليزية", "Plan name is required in Arabic and English");
  if (plans().some((p) => p.id !== input.id && p.productId === pr.id && p.name.toLowerCase() === input.name.trim().toLowerCase())) fail("الخطة موجودة مسبقًا", "Plan already exists");
  const s = licSettings();
  const base = {
    productId: pr.id, name: input.name.trim(), nameAr: input.nameAr.trim(), unit: input.unit ?? "per_user", billingCycle: input.billingCycle ?? "annual",
    meteringUnit: input.meteringUnit ?? (input.unit === "per_device" ? "device" : "user"), listUnitCost: Number(input.listUnitCost ?? 0), currency: input.currency ?? "SAR",
    eligibility: input.eligibility ?? { subjectTypes: [input.unit === "per_device" ? "device" : "employee"], departmentIds: [], branchIds: [] },
    allowMultiple: !!input.allowMultiple, conflictsWith: input.conflictsWith ?? [], reusable: input.reusable ?? true, calcRule: input.calcRule ?? "", reorderThreshold: Number(input.reorderThreshold ?? 0),
  } as Omit<LicPlan, "id" | "status" | "version" | "history" | "createdAt" | "updatedAt">;
  if (!(s.units ?? []).some((u: any) => u.key === base.unit)) fail("نموذج الترخيص غير معرف في الإعدادات", "License model is not defined in settings");
  if (input.id) {
    const p = getPlan(input.id) ?? fail("الخطة غير موجودة", "Plan not found");
    const snapshot = JSON.parse(JSON.stringify({ ...p, history: undefined }));
    p.history.push({ version: p.version, at: nowIso(), byId: actor.id, snapshot });
    Object.assign(p, base, { version: p.version + 1, updatedAt: nowIso() });
    persist();
    audit(actor.id, "license.plan.update", "licPlan", p.id, { before: snapshot, after: base });
    if (p.status === "published") refreshRequestTemplates(actor);
    return p;
  }
  const p: LicPlan = { id: nextId("PL", 4), ...base, status: "draft", version: 1, history: [], createdAt: nowIso(), updatedAt: nowIso() };
  plans().push(p);
  persist();
  audit(actor.id, "license.plan.create", "licPlan", p.id, { after: p });
  return p;
}
/** Flow 36 "validate / preview". */
export function validatePlan(p: LicPlan): string[] {
  const s = licSettings();
  const errs: string[] = [];
  const pr = getProduct(p.productId);
  if (!pr?.active) errs.push("Product is not active");
  if (!getVendor(pr?.vendorId)?.active) errs.push("Vendor is not active");
  if (!(s.units ?? []).some((u: any) => u.key === p.unit)) errs.push(`Unknown license model ${p.unit}`);
  if (!(s.billingCycles ?? []).some((b: any) => b.key === p.billingCycle)) errs.push(`Unknown billing cycle ${p.billingCycle}`);
  if (!(s.currencies ?? []).includes(p.currency)) errs.push(`Currency ${p.currency} is not enabled`);
  if (!p.eligibility.subjectTypes.length) errs.push("At least one eligible subject type (employee/device) is required");
  for (const c of p.conflictsWith) if (!getPlan(c)) errs.push(`Conflicting plan ${c} does not exist`);
  if (p.listUnitCost < 0) errs.push("Cost cannot be negative");
  return errs;
}
export function publishPlan(actor: User, id: string) {
  assertCan(actor, "license.catalog.manage", "licPlan", id);
  const p = getPlan(id) ?? fail("الخطة غير موجودة", "Plan not found");
  const errs = validatePlan(p);
  if (errs.length) fail("لا يمكن النشر: " + errs.join(" | "), "Cannot publish: " + errs.join(" | "));
  const before = p.status;
  p.status = "published";
  p.updatedAt = nowIso();
  persist();
  audit(actor.id, "license.plan.publish", "licPlan", p.id, { before: { status: before }, after: { status: "published", version: p.version } });
  refreshRequestTemplates(actor);
  return p;
}
/** Disabled plans stay in history and existing assignments, but are not offered for new allocation (BR-13-12). */
export function disablePlan(actor: User, id: string) {
  assertCan(actor, "license.catalog.manage", "licPlan", id);
  const p = getPlan(id) ?? fail("الخطة غير موجودة", "Plan not found");
  p.status = "disabled";
  persist();
  audit(actor.id, "license.plan.disable", "licPlan", id);
  refreshRequestTemplates(actor);
}
/** Dependent lists for the request form: published plans of active products the subject is eligible for (BR-13-14). */
export function plansForProduct(productId: string, subject?: { user?: User; device?: boolean }) {
  return plans().filter((p) => p.productId === productId && p.status === "published" && getProduct(p.productId)?.active).filter((p) => !subject || eligibilityError(p, subject) === undefined);
}
function catalogForTemplates() {
  return { vendors: vendors(), products: products(), plans: plans(), contracts: contracts(), modelFields: licSettings().modelFields ?? {} };
}
/** Re-publishes license request forms whenever the catalog changes – new plans appear without development. */
export function refreshRequestTemplates(actor: User) {
  if (!can(actor, "catalog.manage")) return;
  const types: Record<string, LicAction> = licSettings().requestTypes ?? {};
  for (const [key, action] of Object.entries(types)) {
    const tpl = getTemplate(key);
    if (!tpl) continue;
    const fields = licenseTemplateFields(action, catalogForTemplates());
    const cur = getVersion(tpl.id);
    if (cur && JSON.stringify(cur.fields) === JSON.stringify(fields)) continue;
    const draft = ensureDraft(actor, tpl.id);
    updateDraft(actor, draft.id, { fields, requiresApproval: true });
    publishDraft(actor, draft.id);
  }
}
/** Admin creates a new license request type linked to a form, an approval matrix and its own path (page 35). */
export function createLicenseRequestType(actor: User, input: { key: string; nameAr: string; nameEn: string; action: LicAction; audienceRoles: string[]; approverGroups: string[]; lineManager: boolean }) {
  assertCan(actor, "license.catalog.manage", "template", input.key);
  if (!["new", "change", "revoke", "purchase", "renew", "reconcile"].includes(input.action)) fail("مسار غير معروف", "Unknown request path");
  const tpl = createTemplate(actor, { key: input.key, kind: "request", categoryId: "CAT-LIC", nameAr: input.nameAr, nameEn: input.nameEn, teamId: "TEAM-SUP", slaPolicyId: "SLA-STD" });
  (tpl as any).module = "13";
  setAudience(actor, tpl.id, input.audienceRoles as any, []);
  const s = licSettings();
  s.requestTypes = { ...(s.requestTypes ?? {}), [tpl.key]: input.action };
  const draft = ensureDraft(actor, tpl.id);
  updateDraft(actor, draft.id, { fields: licenseTemplateFields(input.action, catalogForTemplates()), requiresApproval: true });
  publishDraft(actor, draft.id);
  const approvers = [...(input.lineManager ? [{ type: "line_manager" as const }] : []), ...input.approverGroups.map((g) => ({ type: "group" as const, value: g }))];
  if (approvers.length)
    saveRule(actor, { nameAr: input.nameAr, nameEn: input.nameEn, order: 47, active: true, templateKeys: [tpl.key], conditions: [],
      stages: approvers.map((a) => ({ nameAr: a.type === "line_manager" ? "المدير المباشر" : a.value, nameEn: a.type === "line_manager" ? "Line manager" : a.value, mode: "all" as const, approvers: [a], deadlineHours: 24, escalateToGroup: "it_manager" })) });
  persist();
  audit(actor.id, "license.requestType.create", "template", tpl.id, { after: input });
  return tpl;
}
/** Settings without code: models, cycles, currencies, FX, alert periods, reservation deadline, cost rule… (BR-13-11, versioned). */
export function saveLicSettings(actor: User, patch: Record<string, any>) {
  assertCan(actor, "license.catalog.manage", "licSettings", "licSettings");
  const s = licSettings();
  const allowed = ["units", "billingCycles", "meteringUnits", "currencies", "fxRates", "renewalAlertDays", "escalationDays", "reservationHours", "staleDataHours", "measurementDays", "unusedDays", "costAllocationRule", "modelFields"];
  const before: any = {};
  for (const k of Object.keys(patch)) {
    if (!allowed.includes(k)) fail(`إعداد غير معروف ${k}`, `Unknown setting ${k}`);
    before[k] = s[k];
  }
  if (patch.costAllocationRule && !["per_assigned_seat", "per_valid_seat"].includes(patch.costAllocationRule)) fail("قاعدة توزيع غير صالحة", "Invalid cost allocation rule");
  s.history = [...(s.history ?? []), { version: s.version, at: nowIso(), byId: actor.id, before }];
  Object.assign(s, patch, { version: (s.version ?? 1) + 1, updatedAt: nowIso() });
  persist();
  audit(actor.id, "license.settings.update", "licSettings", "licSettings", { before, after: patch });
  if (patch.modelFields) refreshRequestTemplates(actor);
}
export function saveOnboardingTemplate(actor: User, input: { id?: string; nameAr: string; nameEn: string; departmentId: string; jobTitle: string; planIds: string[]; active?: boolean }) {
  assertCan(actor, "license.catalog.manage", "licOnboardingTemplate", input.id ?? "new");
  for (const p of input.planIds) if (!getPlan(p)) fail("خطة غير موجودة", `Plan ${p} not found`);
  if (input.id) {
    const t = onboardingTemplates().find((x) => x.id === input.id) ?? fail("القالب غير موجود", "Template not found");
    const before = { ...t };
    Object.assign(t, input);
    persist();
    audit(actor.id, "license.onboardingTemplate.update", "licOnboardingTemplate", t.id, { before, after: input });
    return t;
  }
  const t = { ...input, id: nextId("LTPL", 3), active: input.active ?? true };
  onboardingTemplates().push(t);
  persist();
  audit(actor.id, "license.onboardingTemplate.create", "licOnboardingTemplate", t.id, { after: t });
  return t;
}

// ------------------------------------------------------------------ entitlements register (BR-13-04/28)
export function saveEntitlement(actor: User, input: Partial<Entitlement> & { planId: string; subscriptionNo: string; quantity: number; unitCost: number; currency: string; billingCycle: Entitlement["billingCycle"]; startDate: string }) {
  assertCan(actor, "license.manage", "entitlement", input.id ?? "new");
  const p = getPlan(input.planId) ?? fail("الخطة غير موجودة", "Plan not found");
  if (!(input.quantity >= 0)) fail("الكمية غير صحيحة", "Invalid quantity");
  if (input.contractId && !getContract(input.contractId)) fail("العقد غير موجود", "Contract not found");
  if (!(licSettings().currencies ?? []).includes(input.currency)) fail("العملة غير مفعلة", "Currency is not enabled");
  const fields = {
    planId: p.id, contractId: input.contractId || undefined, subscriptionNo: input.subscriptionNo.trim(), quantity: Number(input.quantity), unitCost: Number(input.unitCost),
    currency: input.currency, billingCycle: input.billingCycle, taxPct: Number(input.taxPct ?? 15), discountPct: Number(input.discountPct ?? 0), startDate: input.startDate,
    endDate: input.endDate || undefined, renewalDate: input.renewalDate || input.endDate || undefined, usageScope: input.usageScope ?? "", invoiceRef: input.invoiceRef || undefined,
    entitlementType: (input.billingCycle === "perpetual" ? "perpetual" : input.entitlementType ?? "subscription") as Entitlement["entitlementType"],
  };
  if (input.id) {
    const e = getEntitlement(input.id) ?? fail("الاستحقاق غير موجود", "Entitlement not found");
    const used = planCounts(p.id);
    if (fields.quantity < e.quantity && used.valid - (e.quantity - fields.quantity) < used.assigned + used.reserved + used.consumed) fail("لا يمكن خفض الكمية تحت المقاعد المخصصة والمحجوزة", "Quantity cannot drop below assigned + reserved seats");
    if (fields.quantity > e.quantity && !input.documentRef?.trim()) fail("زيادة الرصيد تتطلب مستند استحقاق موثق", "Increasing the balance requires a documented entitlement reference");
    const before = Object.fromEntries(Object.keys(fields).map((k) => [k, (e as any)[k]]));
    Object.assign(e, fields, { lastUpdateAt: nowIso(), source: "manual" });
    e.history.push({ at: nowIso(), byId: actor.id, change: "edit", before, after: fields, documentRef: input.documentRef });
    persist();
    audit(actor.id, "license.entitlement.update", "entitlement", e.id, { before, after: fields });
    processWaiting(p.id);
    return e;
  }
  if (!input.documentRef?.trim()) fail("مرجع مستند الاستحقاق مطلوب", "An entitlement document reference is required");
  const e: Entitlement = { id: nextId("ENT", 4), ...fields, suspendedQty: 0, suspended: false, hasKey: false, documentRef: input.documentRef, source: "manual", lastUpdateAt: nowIso(), history: [] };
  entitlements().push(e);
  persist();
  audit(actor.id, "license.entitlement.create", "entitlement", e.id, { after: fields });
  processWaiting(p.id);
  return e;
}
export function setSuspended(actor: User, id: string, suspended: boolean, reason: string) {
  assertCan(actor, "license.manage", "entitlement", id);
  const e = getEntitlement(id) ?? fail("الاستحقاق غير موجود", "Entitlement not found");
  if (!reason?.trim()) fail("السبب مطلوب", "Reason required");
  e.history.push({ at: nowIso(), byId: actor.id, change: suspended ? "suspend" : "resume", before: { suspended: e.suspended }, after: { suspended }, documentRef: reason });
  e.suspended = suspended;
  persist();
  audit(actor.id, suspended ? "license.entitlement.suspend" : "license.entitlement.resume", "entitlement", id, { detail: reason });
}
function receiveEntitlements(actor: User, input: { planId: string; quantity: number; purchaseId: string; documentRef: string; contractId?: string }) {
  const p = getPlan(input.planId) ?? fail("الخطة غير موجودة", "Plan not found");
  if (!input.documentRef) fail("مستند الاستلام مطلوب", "Receipt document required");
  let e = entitlements().find((x) => x.planId === p.id && !isExpired(x) && !x.suspended && (!input.contractId || x.contractId === input.contractId));
  if (e) {
    const before = { quantity: e.quantity };
    e.quantity += input.quantity;
    e.lastUpdateAt = nowIso();
    e.history.push({ at: nowIso(), byId: actor.id, change: "received", before, after: { quantity: e.quantity }, documentRef: `${input.documentRef} (${input.purchaseId})` });
  } else {
    e = {
      id: nextId("ENT", 4), planId: p.id, contractId: input.contractId, subscriptionNo: `PUR-${input.purchaseId}`, entitlementType: p.billingCycle === "perpetual" ? "perpetual" : "subscription",
      usageScope: "BCare KSA", quantity: input.quantity, suspendedQty: 0, unitCost: p.listUnitCost, currency: p.currency, billingCycle: p.billingCycle, taxPct: 15, discountPct: 0,
      startDate: nowIso(), endDate: p.billingCycle === "perpetual" ? undefined : addDays(nowIso(), p.billingCycle === "monthly" ? 30 : 365), suspended: false, hasKey: false,
      purchaseId: input.purchaseId, documentRef: input.documentRef, source: "purchase", lastUpdateAt: nowIso(), history: [{ at: nowIso(), byId: actor.id, change: "received", before: null, after: { quantity: input.quantity }, documentRef: input.documentRef }],
    };
    e.renewalDate = e.endDate;
    entitlements().push(e);
  }
  persist();
  audit(actor.id, "license.entitlement.received", "entitlement", e.id, { after: { quantity: input.quantity, purchaseId: input.purchaseId, documentRef: input.documentRef } });
  processWaiting(p.id);
  return e;
}
function applyRenewal(input: { contractId: string; decision: string; newQuantity?: number; newEndDate: string; actorId: string }) {
  if (input.decision === "cancel") return;
  const ents = entitlements().filter((e) => e.contractId === input.contractId && !isExpired(e) && e.billingCycle !== "perpetual").sort((a, b) => b.quantity - a.quantity);
  ents.forEach((e, i) => {
    const before = { quantity: e.quantity, endDate: e.endDate };
    if (i === 0 && input.newQuantity !== undefined && !isNaN(input.newQuantity)) e.quantity = input.newQuantity;
    e.endDate = input.newEndDate;
    e.renewalDate = input.newEndDate;
    e.lastUpdateAt = nowIso();
    e.history.push({ at: nowIso(), byId: input.actorId, change: `renewal:${input.decision}`, before, after: { quantity: e.quantity, endDate: e.endDate } });
  });
  persist();
}
/** Usage per plan of a contract for the renewal review (BR-13-25), primary plan first. */
export function contractUsage(contractId: string) {
  const planIds = Array.from(new Set(entitlements().filter((e) => e.contractId === contractId).map((e) => e.planId)));
  return planIds.map((id) => {
    const c = planCounts(id);
    const u = usageSummary(id);
    return { planId: id, label: planLabel(id), valid: c.valid, assigned: c.assigned, reserved: c.reserved, unassigned: c.unassigned, unused: u.trusted ? u.unused : null, monthlyCost: planCost(id).monthly };
  }).sort((a, b) => b.valid - a.valid);
}

// ------------------------------------------------------------------ eligibility (BR-13-10)
function heldBy(subject: { userId?: string; assetTag?: string }, exceptId?: string) {
  return assignments().filter((a) => a.id !== exceptId && ["reserved", "pending_verification", "active"].includes(a.status) && ((subject.userId && a.userId === subject.userId) || (subject.assetTag && a.assetTag === subject.assetTag)));
}
export function eligibilityError(p: LicPlan, subject: { user?: User; device?: boolean; assetTag?: string }, exceptAssignmentId?: string): string | undefined {
  const isDevice = !!subject.device || !!subject.assetTag;
  if (!p.eligibility.subjectTypes.includes(isDevice ? "device" : "employee")) return isDevice ? "Plan is not eligible for devices" : "Plan is not eligible for employees";
  if (!isDevice && subject.user) {
    if (p.eligibility.departmentIds.length && !p.eligibility.departmentIds.includes(subject.user.departmentId)) return "Employee's department is not eligible";
    if (p.eligibility.branchIds.length && !p.eligibility.branchIds.includes(subject.user.branchId)) return "Employee's branch/location is not eligible";
  }
  const held = heldBy({ userId: subject.user?.id && !isDevice ? subject.user.id : undefined, assetTag: subject.assetTag }, exceptAssignmentId);
  if (!p.allowMultiple && held.some((a) => a.planId === p.id)) return "Already holds or has a pending allocation of this plan";
  const conflict = held.find((a) => p.conflictsWith.includes(a.planId) || getPlan(a.planId)?.conflictsWith.includes(p.id));
  if (conflict) return `Conflicts with existing plan ${planLabel(conflict.planId)} (${conflict.id})`;
  return undefined;
}
function assertEligible(p: LicPlan, subject: { user?: User; assetTag?: string }, exceptId?: string) {
  const e = eligibilityError(p, subject, exceptId);
  if (e) fail(`غير مؤهل: ${e}`, `Not eligible: ${e}`);
}

// ------------------------------------------------------------------ reservations (BR-13-16)
function newAssignment(p: LicPlan, subject: { user?: User; assetTag?: string }, status: AssignmentStatus, byId: string, extra: Partial<Assignment> = {}): Assignment {
  const u = subject.assetTag ? undefined : subject.user;
  const a: Assignment = {
    id: nextId("LAS"), planId: p.id, entitlementId: bestEntitlement(p.id)?.id, subjectType: subject.assetTag ? "device" : "employee", userId: u?.id, employeeNo: u?.employeeNo,
    assetTag: subject.assetTag, departmentId: u?.departmentId ?? subject.user?.departmentId, branchId: u?.branchId ?? subject.user?.branchId, costCenter: u?.costCenter ?? subject.user?.costCenter,
    status, failures: [], source: "neonxt", lastUpdateAt: nowIso(), history: [], ...extra,
  };
  if (status === "reserved") {
    a.reservedAt = nowIso();
    a.reservationExpiresAt = addDays(nowIso(), (licSettings().reservationHours ?? 240) / 24);
  }
  hist(a, byId, status);
  assignments().push(a);
  return a;
}
function subjectOf(r: LicRequest) {
  return { user: getUser(r.userId), assetTag: r.assetTag };
}
/** Reserve one seat if available; otherwise the request waits for supply (no balance is ever created here). */
function tryReserve(r: LicRequest, byId: string) {
  if (r.assignmentId && getAssignment(r.assignmentId)?.status === "reserved") return true;
  const p = getPlan(r.planId)!;
  if (planCounts(p.id).available < 1) {
    hist(r, byId, "waiting_supply", "No available seat – waiting for documented supply");
    return false;
  }
  const a = newAssignment(p, subjectOf(r), "reserved", byId, { requestId: r.id, ticketId: r.ticketId, replacesId: r.targetAssignmentId });
  r.assignmentId = a.id;
  hist(r, byId, "reserved", a.id);
  audit(byId, "license.seat.reserve", "licAssignment", a.id, { after: { planId: p.id, requestId: r.id } });
  return true;
}
function releaseReservation(r: LicRequest, byId: string, reason: string) {
  const a = getAssignment(r.assignmentId);
  if (a && a.status === "reserved") {
    a.status = "released";
    a.releasedReason = reason;
    a.lastUpdateAt = nowIso();
    hist(a, byId, "released", reason);
    audit(byId, "license.seat.release", "licAssignment", a.id, { detail: reason });
  }
}
function recompute(r: LicRequest) {
  if (["completed", "rejected", "cancelled", "expired"].includes(r.status)) return;
  const a = getAssignment(r.assignmentId);
  if (r.action === "revoke") {
    const t = getAssignment(r.targetAssignmentId);
    r.status = !r.approved ? "pending_approval" : t?.status === "revoked" ? "completed" : "pending_verification";
  } else if (a?.status === "active") r.status = "completed";
  else if (a?.status === "pending_verification") r.status = "pending_verification";
  else if (!r.approved) r.status = "pending_approval";
  else r.status = a?.status === "reserved" ? "ready" : "waiting_supply";
  r.updatedAt = nowIso();
  if (r.status === "completed") resolveTicketSystem(r.ticketId, `License request ${r.id} completed and verified`);
}
export const seatState = (r: LicRequest) => (getAssignment(r.assignmentId)?.status === "reserved" ? "reserved" : ["new", "change"].includes(r.action) && !["completed", "rejected", "cancelled", "expired"].includes(r.status) && !getAssignment(r.assignmentId) ? "waiting_supply" : getAssignment(r.assignmentId)?.status ?? "—");
/** After supply is documented, waiting requests reserve seats first-come first-served. */
export function processWaiting(planId: string) {
  for (const r of licRequests().filter((x) => x.planId === planId && ["new", "change"].includes(x.action) && !["completed", "rejected", "cancelled", "expired"].includes(x.status) && !getAssignment(x.assignmentId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (!tryReserve(r, "system")) break;
    recompute(r);
    notify([r.requesterId, r.userId], "license.seat_reserved", `Seat reserved for ${r.id}`, `A ${planLabel(r.planId)} seat is now reserved for your request.`, { ticketId: r.ticketId });
  }
  persist();
}
export function expireReservations() {
  const now = nowIso();
  for (const a of assignments()) {
    if (a.status !== "reserved" || !a.reservationExpiresAt || a.reservationExpiresAt > now) continue;
    a.status = "released";
    a.releasedReason = "reservation deadline expired";
    hist(a, "system", "released", "deadline expired");
    audit("system", "license.seat.expire", "licAssignment", a.id);
    const r = getRequest(a.requestId);
    if (r && !["completed", "rejected", "cancelled"].includes(r.status)) {
      r.status = "expired";
      hist(r, "system", "expired", "Reservation deadline passed");
      notify([r.requesterId], "license.reservation_expired", `Reservation expired: ${r.id}`, `The reserved ${planLabel(r.planId)} seat was released because the deadline passed.`, { ticketId: r.ticketId });
    }
  }
  persist();
}
registerJob("licenses.reservations", expireReservations);
export function retryReservation(actor: User, requestId: string) {
  assertCan(actor, "license.assign", "licRequest", requestId);
  const r = getRequest(requestId) ?? fail("الطلب غير موجود", "Request not found");
  if (r.status !== "expired") fail("الطلب ليس منتهي الحجز", "Request is not expired");
  r.status = "pending_approval";
  r.assignmentId = undefined;
  tryReserve(r, actor.id);
  recompute(r);
  persist();
}

// ------------------------------------------------------------------ requests via ticket engine (BR-13-14/15, flows 37)
const actionOf = (t: Ticket): LicAction | undefined => licSettings().requestTypes?.[(t as any).templateKey];
addGuard("ticket.create", "licenses", ({ ticket }: { ticket: Ticket }) => {
  const action = actionOf(ticket);
  if (!action || ["purchase", "renew"].includes(action)) return;
  const f = ticket.formData;
  const ben = getUser(ticket.beneficiaryId)!;
  if (action === "new" || action === "change") {
    const p = getPlan(f.planId) ?? fail("الخطة غير موجودة", "Plan not found");
    if (p.status !== "published") fail("الخطة غير متاحة للتخصيص الجديد", "This plan is not available for new allocation");
    const device = p.unit === "per_device";
    if (device && !f.assetTag) fail("رقم الأصل مطلوب للتراخيص على الأجهزة", "Asset tag is required for device licenses");
    let except: string | undefined;
    if (action === "change") {
      const cur = assignments().find((a) => a.planId === f.currentPlanId && a.userId === ben.id && a.status === "active") ?? fail("لا يوجد تخصيص نشط للخطة الحالية", "No active allocation of the current plan");
      if (cur.planId === p.id) fail("الخطة الجديدة مطابقة للحالية", "New plan is the same as the current plan");
      except = cur.id;
      f.targetAssignmentId = cur.id;
      f.costDelta = Math.round(((annualSeatCost(p.id) ?? 0) - (annualSeatCost(cur.planId) ?? 0)) * 100) / 100;
    }
    assertEligible(p, { user: ben, assetTag: device ? f.assetTag : undefined }, except);
    f.estimatedCost = annualSeatCost(p.id);
    f.licenseModel = p.unit;
    f.billingCycle = p.billingCycle;
    f.departmentId = ben.departmentId;
    f.availableAtRequest = planCounts(p.id).available;
  }
  if (action === "revoke") {
    const p = getPlan(f.planId) ?? fail("الترخيص غير موجود", "License not found");
    const a = assignments().find((x) => x.planId === p.id && x.status === "active" && (f.assetTag ? x.assetTag === f.assetTag : x.userId === ben.id)) ?? fail("لا يوجد تخصيص نشط لهذا الترخيص", "No active allocation of this license");
    if (f.revokeAction === "transfer") {
      if (!p.reusable) fail("المقعد غير قابل لإعادة الاستخدام ولا يمكن نقله", "This seat is not reusable and cannot be transferred");
      assertEligible(p, { user: getUser(f.transferTo) }, a.id);
    }
    f.targetAssignmentId = a.id;
    f.estimatedCost = 0;
  }
});
on("ticket.created", "licenses", ({ ticket, actorId }: { ticket: Ticket; actorId: string }) => {
  const action = actionOf(ticket);
  if (!action || ["purchase", "renew"].includes(action)) return;
  const f = ticket.formData;
  const p = getPlan(f.planId);
  const r: LicRequest = {
    id: nextId("LRQ"), ticketId: ticket.id, action, planId: f.planId || undefined, fromPlanId: f.currentPlanId, subjectType: p?.unit === "per_device" ? "device" : "employee",
    userId: ticket.beneficiaryId, assetTag: p?.unit === "per_device" || action === "revoke" ? f.assetTag || undefined : undefined, reason: f.reason ?? f.notes ?? "",
    approved: ticket.approvalState === "approved" || ticket.approvalState === "not_required", status: "pending_approval", targetAssignmentId: f.targetAssignmentId,
    purchaseIds: [], costDelta: f.costDelta, requesterId: ticket.requesterId, createdAt: nowIso(), updatedAt: nowIso(), history: [],
  };
  hist(r, actorId, "created", ticket.id);
  licRequests().push(r);
  if (!ticket.links.some((l) => l.type === "licRequest")) ticket.links.push({ type: "licRequest", id: r.id });
  if (action === "new" || action === "change") tryReserve(r, actorId);
  if (r.approved) onApproved(r, actorId);
  recompute(r);
  persist();
  audit(actorId, "license.request.create", "licRequest", r.id, { after: { action, planId: r.planId, ticketId: ticket.id, seat: seatState(r) } });
});
function onApproved(r: LicRequest, actorId: string) {
  r.approved = true;
  hist(r, actorId, "approved");
  if (r.action === "revoke") {
    const t = getTicket(r.ticketId)!;
    startRevokeInternal(getUser(actorId) ?? ({ id: actorId } as User), r.targetAssignmentId!, { reason: r.reason, effectiveDate: t.formData.effectiveDate, ticketId: r.ticketId, transferToUserId: t.formData.revokeAction === "transfer" ? t.formData.transferTo : undefined });
  }
  const team = usersWithGroup("it_manager").map((u) => u.id);
  notify(team, "license.request_approved", `License request approved: ${r.id}`, `${planLabel(r.planId)} – ${r.action}. Seat: ${seatState(r)}.`, { ticketId: r.ticketId, link: `/licenses/requests/${r.id}` });
}
on("approval.approved", "licenses", ({ ticketId, actorId }) => {
  const r = licRequests().find((x) => x.ticketId === ticketId);
  if (!r || r.approved) return;
  onApproved(r, actorId);
  recompute(r);
  persist();
});
function closeRequest(r: LicRequest, status: "rejected" | "cancelled", byId: string, reason: string) {
  if (["completed", "rejected", "cancelled"].includes(r.status)) return;
  releaseReservation(r, byId, `${status}: ${reason}`);
  r.status = status;
  hist(r, byId, status, reason);
  persist();
  audit(byId, `license.request.${status}`, "licRequest", r.id, { detail: reason });
}
on("approval.rejected", "licenses", ({ ticketId, reason, actorId }) => {
  const r = licRequests().find((x) => x.ticketId === ticketId);
  if (r) closeRequest(r, "rejected", actorId, reason ?? "");
});
on("ticket.status", "licenses", ({ ticket, to, actorId }) => {
  const r = licRequests().find((x) => x.ticketId === ticket.id);
  if (r && (to === "Cancelled" || to === "Rejected")) closeRequest(r, to === "Cancelled" ? "cancelled" : "rejected", actorId, ticket.closeReason ?? "");
});
addGuard("ticket.transition", "licenses", ({ ticket, to }) => {
  const r = licRequests().find((x) => x.ticketId === ticket.id);
  if (r && (to === "Resolved" || to === "Closed") && !["completed", "rejected", "cancelled", "expired"].includes(r.status))
    fail("لا يمكن حل طلب الترخيص قبل التحقق من التنفيذ لدى المزود", "A license request cannot be resolved before the provider result is verified");
});
function resolveTicketSystem(ticketId: string, resolution: string) {
  const t = getTicket(ticketId);
  if (!t || ["Resolved", "Closed", "Rejected", "Cancelled"].includes(t.status)) return;
  const from = t.status;
  t.status = "Resolved";
  t.resolvedAt = nowIso();
  t.resolution = resolution;
  t.resolutionHistory.push({ resolvedAt: t.resolvedAt, resolution });
  t.version += 1;
  t.updatedAt = nowIso();
  logEvent(t.id, "system", "status", { from, to: "Resolved", note: resolution });
  notify([t.requesterId], "ticket.resolved", `${t.id} resolved`, resolution, { ticketId: t.id });
}

/** Convenience entry points used by the Licenses pages (all go through createTicket + approval matrix). */
export function requestLicense(actor: User, input: { planId: string; beneficiaryId?: string; assetTag?: string; reason: string; extra?: Record<string, any> }) {
  if (!can(actor, "license.request") && !can(actor, "license.assign")) fail("ليست لديك صلاحية طلب التراخيص", "You are not allowed to request licenses");
  const p = getPlan(input.planId) ?? fail("الخطة غير موجودة", "Plan not found");
  const pr = getProduct(p.productId)!;
  const t = createTicket(actor, {
    templateId: "lic-new", skipAudienceCheck: true, beneficiaryId: input.beneficiaryId, subject: `License: ${planLabel(p.id)}`,
    form: { vendorId: pr.vendorId, productId: pr.id, planId: p.id, assetTag: input.assetTag, reason: input.reason, ...(input.extra ?? {}) },
  });
  return licRequests().find((r) => r.ticketId === t.id)!;
}
export function requestPlanChange(actor: User, input: { assignmentId: string; toPlanId: string; effectiveDate: string; reason: string }) {
  const a = getAssignment(input.assignmentId) ?? fail("التخصيص غير موجود", "Allocation not found");
  const p = getPlan(input.toPlanId) ?? fail("الخطة غير موجودة", "Plan not found");
  const pr = getProduct(p.productId)!;
  const t = createTicket(actor, {
    templateId: "lic-change", skipAudienceCheck: true, beneficiaryId: a.userId, subject: `Plan change: ${planLabel(a.planId)} → ${planLabel(p.id)}`,
    form: { currentPlanId: a.planId, vendorId: pr.vendorId, productId: pr.id, planId: p.id, effectiveDate: input.effectiveDate, reason: input.reason },
  });
  return licRequests().find((r) => r.ticketId === t.id)!;
}
export function requestRevoke(actor: User, input: { assignmentId: string; transferTo?: string; effectiveDate: string; reason: string }) {
  assertCan(actor, "license.assign", "licAssignment", input.assignmentId);
  const a = getAssignment(input.assignmentId) ?? fail("التخصيص غير موجود", "Allocation not found");
  if (!a.userId && !a.assetTag) fail("التخصيص غير مرتبط بموظف أو أصل", "Allocation is not linked to an employee or asset");
  const t = createTicket(actor, {
    templateId: "lic-revoke", skipAudienceCheck: true, beneficiaryId: a.userId ?? actor.id, subject: `${input.transferTo ? "Transfer" : "Revoke"}: ${planLabel(a.planId)}`,
    form: { planId: a.planId, assetTag: a.assetTag, revokeAction: input.transferTo ? "transfer" : "revoke", transferTo: input.transferTo, effectiveDate: input.effectiveDate, reason: input.reason },
  });
  return licRequests().find((r) => r.ticketId === t.id)!;
}

// ------------------------------------------------------------------ supply (BR-13-18)
export function createPurchaseForRequest(actor: User, requestId: string, input: { quantity: number; prRef?: string }) {
  const r = getRequest(requestId) ?? fail("الطلب غير موجود", "Request not found");
  if (seatState(r) !== "waiting_supply") fail("الطلب ليس بانتظار التوريد", "Request is not waiting for supply");
  const p = getPlan(r.planId)!;
  const c = entitlements().find((e) => e.planId === p.id && e.contractId)?.contractId;
  const pur = createPurchase(actor, { kind: "license", description: `${planLabel(p.id)} seats for ${r.id}`, planId: p.id, contractId: c, quantity: input.quantity, ticketId: r.ticketId, vendorId: getProduct(p.productId)?.vendorId, erp: input.prRef ? { prRef: input.prRef } : undefined });
  pur.requestIds.push(r.id);
  r.purchaseIds.push(pur.id);
  hist(r, actor.id, "purchase.linked", pur.id);
  persist();
  return pur;
}
export function linkPurchase(actor: User, requestId: string, purchaseId: string) {
  assertCan(actor, "vendor.purchase", "licRequest", requestId);
  const r = getRequest(requestId) ?? fail("الطلب غير موجود", "Request not found");
  const pur = getPurchase(purchaseId) ?? fail("الشراء غير موجود", "Purchase not found");
  if (pur.planId !== r.planId) fail("الشراء لخطة مختلفة", "Purchase is for a different plan");
  if (!r.purchaseIds.includes(pur.id)) r.purchaseIds.push(pur.id);
  if (!pur.requestIds.includes(r.id)) pur.requestIds.push(r.id);
  hist(r, actor.id, "purchase.linked", pur.id);
  persist();
  audit(actor.id, "license.request.linkPurchase", "licRequest", r.id, { after: { purchaseId } });
}

// ------------------------------------------------------------------ execution & verification (BR-13-17, flow 26)
export function executeAllocation(actor: User, requestId: string, input: { providerRef: string; method?: "manual" | "integration" }) {
  assertCan(actor, "license.assign", "licRequest", requestId);
  const r = getRequest(requestId) ?? fail("الطلب غير موجود", "Request not found");
  if (!r.approved) fail("لا يمكن التنفيذ قبل اكتمال الموافقات المطلوبة", "Execution is not allowed before the required approvals");
  const a = getAssignment(r.assignmentId);
  if (!a || a.status !== "reserved") fail("لا يوجد مقعد محجوز – الطلب بانتظار التوريد", "No reserved seat – the request is waiting for supply");
  if (!input.providerRef?.trim()) fail("مرجع التنفيذ لدى المزود مطلوب", "Provider execution reference is required");
  a.status = "pending_verification";
  a.executedAt = nowIso();
  a.executedById = actor.id;
  a.executionMethod = input.method ?? "manual";
  a.providerRef = input.providerRef.trim();
  a.lastUpdateAt = nowIso();
  hist(a, actor.id, "executed", `${a.executionMethod}: ${a.providerRef}`);
  recompute(r);
  persist();
  audit(actor.id, "license.allocation.execute", "licAssignment", a.id, { after: { providerRef: a.providerRef, method: a.executionMethod } });
  return a;
}
/** Counts as "assigned" only after the result is verified at the provider. */
export function verifyAllocation(actor: User, assignmentId: string, input: { source: string; success: boolean; error?: string }) {
  assertCan(actor, "license.assign", "licAssignment", assignmentId);
  const a = getAssignment(assignmentId) ?? fail("التخصيص غير موجود", "Allocation not found");
  if (a.status !== "pending_verification") fail("التخصيص ليس بانتظار التحقق", "Allocation is not pending verification");
  if (!input.source?.trim()) fail("مصدر التحقق مطلوب", "Verification source is required");
  if (!input.success) {
    a.failures.push({ at: nowIso(), byId: actor.id, phase: "allocation", error: input.error || "verification failed" });
    a.status = "reserved"; // seat stays held, execution can be retried
    hist(a, actor.id, "execution_failed", input.error);
    persist();
    audit(actor.id, "license.allocation.failed", "licAssignment", a.id, { detail: input.error });
    notify(usersWithGroup("it_manager").map((u) => u.id), "license.allocation_failed", `License allocation failed: ${a.id}`, input.error ?? "", { link: `/licenses/register/${a.planId}` });
    return a;
  }
  a.status = "active";
  a.verifiedAt = nowIso();
  a.assignedAt = a.assignedAt ?? nowIso();
  a.verifiedById = actor.id;
  a.verificationSource = input.source.trim();
  a.lastUpdateAt = nowIso();
  hist(a, actor.id, "verified", input.source);
  audit(actor.id, "license.allocation.verify", "licAssignment", a.id, { after: { status: "active", source: input.source } });
  if (a.replacesId) startRevokeInternal(actor, a.replacesId, { reason: `Plan change to ${planLabel(a.planId)}`, ticketId: a.ticketId });
  const r = getRequest(a.requestId);
  if (r) recompute(r);
  persist();
  return a;
}
/** Flow 26 direct allocation by policy (manager): sufficient? no → reject; yes → allocate (pending verification). */
export function allocateDirect(actor: User, input: { planId: string; userId?: string; assetTag?: string; reason: string; providerRef: string }) {
  assertCan(actor, "license.allocate.direct", "licPlan", input.planId);
  const p = getPlan(input.planId) ?? fail("الخطة غير موجودة", "Plan not found");
  if (p.status !== "published") fail("الخطة غير متاحة للتخصيص الجديد", "Plan is not available for new allocation");
  if (!input.reason?.trim()) fail("السبب مطلوب", "Reason is required");
  const user = getUser(input.userId);
  if (!input.assetTag && !user) fail("حدد الموظف أو الأصل", "Select an employee or asset");
  assertEligible(p, { user, assetTag: input.assetTag });
  if (planCounts(p.id).available < 1) fail("لا توجد مقاعد متاحة – أنشئ طلب شراء", "Insufficient seats – create a purchase request");
  const a = newAssignment(p, { user, assetTag: input.assetTag }, "pending_verification", actor.id, { executedAt: nowIso(), executedById: actor.id, providerRef: input.providerRef, executionMethod: "manual" });
  persist();
  audit(actor.id, "license.allocation.direct", "licAssignment", a.id, { after: { planId: p.id, userId: a.userId, assetTag: a.assetTag, reason: input.reason } });
  return a;
}

// ------------------------------------------------------------------ revoke / transfer (BR-13-19/20/23, flow 38)
function startRevokeInternal(actor: User, assignmentId: string, input: { reason: string; effectiveDate?: string; ticketId?: string; transferToUserId?: string }) {
  const a = getAssignment(assignmentId) ?? fail("التخصيص غير موجود", "Allocation not found");
  if (a.status === "reserved") {
    a.status = "released";
    a.releasedReason = input.reason;
    hist(a, actor.id, "released", input.reason);
    persist();
    return a;
  }
  if (!["active", "pending_verification"].includes(a.status)) fail("التخصيص ليس نشطًا", "Allocation is not active");
  if (!input.reason?.trim()) fail("سبب الإلغاء مطلوب", "A revocation reason is required");
  const p = getPlan(a.planId)!;
  if (input.transferToUserId) {
    if (!p.reusable) fail("المقعد غير قابل لإعادة الاستخدام ولا يمكن نقله", "This seat is not reusable and cannot be transferred");
    assertEligible(p, { user: getUser(input.transferToUserId) ?? fail("الموظف غير موجود", "Employee not found") }, a.id);
  }
  a.status = "revoke_pending";
  a.revokeRequestedAt = nowIso();
  a.revokeReason = input.reason;
  a.revokeEffectiveDate = input.effectiveDate;
  a.revokeTicketId = input.ticketId;
  a.transferToUserId = input.transferToUserId;
  const task = createTask(actor.id, {
    title: `Remove ${planLabel(a.planId)} at provider (${a.employeeNo ?? a.assetTag})`, description: `إلغاء الترخيص لدى المزود ثم التحقق`, kind: input.ticketId ? "fulfillment" : "offboarding",
    ticketId: input.ticketId, teamId: "TEAM-SUP", evidenceRequired: true, meta: { assignmentId: a.id }, checklist: [{ text: "Removed at provider", done: false }, { text: "Removal verified", done: false }],
  });
  a.revokeTaskId = task.id;
  hist(a, actor.id, "revoke_started", input.reason);
  persist();
  audit(actor.id, "license.revoke.start", "licAssignment", a.id, { after: { reason: input.reason, transferTo: input.transferToUserId, taskId: task.id } });
  return a;
}
export function startRevoke(actor: User, assignmentId: string, input: { reason: string; effectiveDate?: string; ticketId?: string; transferToUserId?: string }) {
  assertCan(actor, "license.assign", "licAssignment", assignmentId);
  if (!input.ticketId) fail("الإلغاء المباشر يتطلب طلبًا معتمدًا أو تذكرة إنهاء خدمة", "Direct revocation requires an approved request or offboarding ticket");
  return startRevokeInternal(actor, assignmentId, input);
}
/** The seat is released ONLY after removal is verified and reusability confirmed (BR-13-20). */
export function confirmRevoke(actor: User, assignmentId: string, input: { source: string; reusable?: boolean; providerRef?: string }) {
  assertCan(actor, "license.assign", "licAssignment", assignmentId);
  const a = getAssignment(assignmentId) ?? fail("التخصيص غير موجود", "Allocation not found");
  if (a.status !== "revoke_pending") fail("لا يوجد إلغاء قيد التنفيذ", "No revocation in progress");
  if (!input.source?.trim()) fail("مصدر التحقق من الإزالة مطلوب", "Removal verification source is required");
  const p = getPlan(a.planId)!;
  a.status = "revoked";
  a.revokedAt = nowIso();
  a.revokeVerifiedById = actor.id;
  a.seatReturned = p.reusable && input.reusable !== false;
  a.lastUpdateAt = nowIso();
  hist(a, actor.id, "revoked", `${input.source}${a.seatReturned ? " – seat returned to pool" : " – seat not reusable"}`);
  const task = find<Task>("tasks", a.revokeTaskId);
  if (task && !["Done", "Cancelled"].includes(task.status)) {
    task.status = "Done";
    task.completedAt = nowIso();
    task.checklist.forEach((c) => (c.done = true));
    task.evidence = `Removal verified via ${input.source}`;
    audit(actor.id, "task.complete", "task", task.id, { after: { status: "Done", evidence: task.evidence } });
  }
  audit(actor.id, "license.revoke.verify", "licAssignment", a.id, { after: { seatReturned: a.seatReturned, source: input.source } });
  if (a.transferToUserId && a.seatReturned) {
    const to = getUser(a.transferToUserId)!;
    const n = newAssignment(p, { user: to }, "pending_verification", actor.id, { transferredFromId: a.id, executedAt: nowIso(), executedById: actor.id, providerRef: input.providerRef ?? `transfer:${a.id}`, ticketId: a.revokeTicketId });
    audit(actor.id, "license.transfer", "licAssignment", n.id, { after: { from: a.id, to: to.id } });
  }
  for (const r of licRequests().filter((x) => x.targetAssignmentId === a.id)) recompute(r);
  persist();
  if (a.seatReturned) processWaiting(p.id);
  return a;
}
export function failRevoke(actor: User, assignmentId: string, error: string) {
  assertCan(actor, "license.assign", "licAssignment", assignmentId);
  const a = getAssignment(assignmentId) ?? fail("التخصيص غير موجود", "Allocation not found");
  if (a.status !== "revoke_pending") fail("لا يوجد إلغاء قيد التنفيذ", "No revocation in progress");
  a.failures.push({ at: nowIso(), byId: actor.id, phase: "revocation", error: error || "provider error" });
  hist(a, actor.id, "revoke_failed", error);
  persist();
  audit(actor.id, "license.revoke.failed", "licAssignment", a.id, { detail: error });
  notify(usersWithGroup("it_manager").map((u) => u.id), "license.revoke_failed", `License removal failed: ${a.id}`, error, { link: `/licenses/register/${a.planId}` });
}
// task completion alone never releases the seat (BR-13-23) – just note it on the allocation
on("task.completed", "licenses", ({ task, actorId }: { task: Task; actorId: string }) => {
  const a = getAssignment(task.meta?.assignmentId);
  if (a && a.status === "revoke_pending") { hist(a, actorId, "task_done", "Revoke task closed – awaiting verified removal"); persist(); }
});

// ------------------------------------------------------------------ onboarding / offboarding (BR-13-21)
export function activeAssignmentsFor(userId: string) {
  return assignments().filter((a) => a.userId === userId && ["reserved", "pending_verification", "active", "revoke_pending"].includes(a.status));
}
export function revokeAllForUser(actor: User, userId: string, reason: string, ticketId?: string) {
  let n = 0;
  for (const a of activeAssignmentsFor(userId)) {
    if (a.status === "revoke_pending") continue;
    startRevokeInternal(actor, a.id, { reason: reason || "Offboarding", ticketId });
    n += 1;
  }
  audit(actor.id, "license.offboarding", "user", userId, { detail: `${n} revocations started`, after: { ticketId } });
  return n;
}
export function applyOnboardingTemplate(actor: User, userId: string, ticketId?: string) {
  const u = getUser(userId) ?? fail("الموظف غير موجود", "Employee not found");
  const tpls = onboardingTemplates().filter((t) => t.active && (!t.departmentId || t.departmentId === u.departmentId) && (!t.jobTitle || t.jobTitle === u.jobTitle));
  const planIds = Array.from(new Set(tpls.flatMap((t) => t.planIds as string[])));
  const out = { reserved: [] as string[], shortfall: [] as string[], skipped: [] as string[] };
  for (const pid of planIds) {
    const p = getPlan(pid);
    if (!p || p.status !== "published" || eligibilityError(p, { user: u })) { out.skipped.push(pid); continue; }
    if (planCounts(pid).available < 1) { out.shortfall.push(pid); continue; }
    const a = newAssignment(p, { user: u }, "reserved", actor.id, { ticketId });
    out.reserved.push(a.id);
  }
  persist();
  audit(actor.id, "license.onboarding", "user", userId, { after: out });
  if (out.shortfall.length) notify(usersWithGroup("it_manager").map((x) => x.id), "license.onboarding_shortfall", `License shortfall for ${u.nameEn}`, out.shortfall.map((p) => planLabel(p)).join(", "), { ticketId });
  return out;
}

// ------------------------------------------------------------------ provider import & reconciliation (BR-13-29..33, flow 40)
export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const split = (l: string) => l.split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
  const head = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
}
function source(id: string) {
  let s = sources().find((x) => x.id === id);
  if (!s) { s = { id, lastAttemptAt: nowIso(), trusted: true, attempts: 0, failures: 0 }; sources().push(s); }
  return s;
}
/**
 * payload: { source, planId?, trusted?, error?, csv?, records: [{ externalId, planId?, sku?, employeeNo?, upn?, assetTag?, assignedAt?, lastActivityAt? }] }
 * Never changes entitlements and never revokes – it only records provider facts and raises discrepancies.
 */
export function importProviderData(payload: any, actorId: string) {
  const srcName = String(payload?.source ?? "").trim();
  const run: SyncRun = { id: nextId("SYNC"), source: srcName || "unknown", at: nowIso(), actorId, status: "ok", received: 0, created: 0, updated: 0, unchanged: 0, removed: 0 };
  const s = source(run.source);
  s.lastAttemptAt = nowIso();
  s.attempts += 1;
  const failRun = (msg: string) => {
    run.status = "failed";
    run.error = msg.replace(/(key|token|secret|password)=\S+/gi, "$1=***");
    s.failures += 1;
    s.lastError = run.error;
    syncRuns().push(run);
    persist();
    audit(actorId, "license.sync.failed", "licSource", s.id, { detail: run.error });
    return { run, discrepancies: [] as Discrepancy[] };
  };
  if (!srcName) return failRun("Missing source");
  if (payload.error) return failRun(String(payload.error));
  let records: any[] = Array.isArray(payload.records) ? payload.records : [];
  if (payload.csv) records = parseCsv(String(payload.csv));
  const skuMap: Record<string, string> = payload.skuMap ?? {};
  const touched = new Set<string>();
  const seen = new Set<string>();
  for (const raw of records) {
    const externalId = String(raw.externalId ?? raw.id ?? "").trim();
    const planId = raw.planId || skuMap[raw.sku] || payload.planId;
    if (!externalId || !getPlan(planId)) continue; // untrusted rows without a stable external id are ignored (no duplicates)
    run.received += 1;
    touched.add(planId);
    seen.add(externalId);
    const vals = { planId, employeeNo: raw.employeeNo || undefined, upn: raw.upn || undefined, assetTag: raw.assetTag || undefined, assignedAt: raw.assignedAt || undefined, lastActivityAt: raw.lastActivityAt || undefined, present: true };
    let rec = providerRecords().find((r) => r.source === srcName && r.externalId === externalId);
    if (!rec) {
      rec = { id: nextId("LPR", 6), source: srcName, externalId, ...vals, firstSeenAt: nowIso(), lastUpdateAt: nowIso(), history: [] };
      providerRecords().push(rec);
      run.created += 1;
    } else {
      const changes: Record<string, [any, any]> = {};
      for (const [k, v] of Object.entries(vals)) if ((rec as any)[k] !== v) changes[k] = [(rec as any)[k], v];
      if (Object.keys(changes).length) { Object.assign(rec, vals); rec.history.push({ at: nowIso(), changes }); rec.lastUpdateAt = nowIso(); run.updated += 1; }
      else run.unchanged += 1;
    }
    // trusted activity data for usage (BR-13-31)
    const a = assignments().find((x) => x.planId === planId && x.status === "active" && matchesRecord(x, vals));
    if (a && vals.lastActivityAt) { a.lastActivityAt = vals.lastActivityAt; a.activitySource = srcName; a.lastUpdateAt = nowIso(); }
  }
  for (const r of providerRecords()) if (r.source === srcName && touched.has(r.planId) && !seen.has(r.externalId) && r.present) {
    r.present = false; r.lastUpdateAt = nowIso(); r.history.push({ at: nowIso(), changes: { present: [true, false] } }); run.removed += 1;
  }
  s.firstSyncAt ??= nowIso();
  s.lastSuccessAt = nowIso();
  s.lastError = undefined;
  if (payload.trusted !== undefined) s.trusted = !!payload.trusted;
  syncRuns().push(run);
  persist();
  audit(actorId, "license.sync", "licSource", s.id, { after: { runId: run.id, received: run.received, created: run.created, updated: run.updated, removed: run.removed } });
  return { run, discrepancies: reconcile(actorId) };
}
const emailOf = (userId?: string) => getUser(userId)?.email?.toLowerCase();
/** Provider rows are matched by UPN/e-mail first (unique), then employee number or asset tag. */
function matchesRecord(a: Assignment, r: { upn?: string; employeeNo?: string; assetTag?: string }) {
  if (r.upn) return !!a.userId && emailOf(a.userId) === r.upn.toLowerCase();
  return (!!r.employeeNo && a.employeeNo === r.employeeNo) || (!!r.assetTag && a.assetTag === r.assetTag);
}
function raise(d: Omit<Discrepancy, "id" | "status" | "detectedAt" | "lastSeenAt">, out: Discrepancy[]) {
  const ex = discrepancies().find((x) => x.key === d.key && x.status === "open");
  if (ex) { Object.assign(ex, d, { lastSeenAt: nowIso() }); return; }
  const n: Discrepancy = { ...d, id: nextId("LDS"), status: "open", detectedAt: nowIso(), lastSeenAt: nowIso() };
  discrepancies().push(n);
  out.push(n);
}
/** Match entitlements, internal assignments and provider data; detect issues for review (never auto-fix). */
export function reconcile(actorId = "system") {
  const created: Discrepancy[] = [];
  for (const p of plans()) {
    const c = planCounts(p.id);
    const prov = providerRecords().filter((r) => r.planId === p.id && r.present);
    const bySource = new Map<string, ProviderRecord[]>();
    for (const r of prov) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r]);
    for (const [src, recs] of bySource) {
      if (recs.length !== c.assigned) {
        const internal = assignments().filter((a) => a.planId === p.id && ["active", "revoke_pending"].includes(a.status));
        const orphans = recs.filter((r) => !internal.some((a) => matchesRecord(a, r))).map((r) => r.externalId);
        raise({ key: `count:${p.id}:${src}`, type: "count_mismatch", planId: p.id, source: src, internalCount: c.assigned, providerCount: recs.length,
          details: `${src} shows ${recs.length} assigned, Neonxt shows ${c.assigned}.${orphans.length ? ` Not in Neonxt: ${orphans.slice(0, 10).join(", ")}` : ""}` }, created);
      }
    }
    if (c.assigned + c.reserved + c.consumed > c.valid) raise({ key: `over:${p.id}`, type: "over_allocation", planId: p.id, details: `Allocated ${c.assigned + c.reserved + c.consumed} exceeds valid entitlements ${c.valid}` }, created);
    if (c.valid === 0 && c.assigned > 0 && c.expired > 0) raise({ key: `expired:${p.id}`, type: "expired_in_use", planId: p.id, details: `${c.assigned} seats assigned on an expired subscription` }, created);
    for (const a of assignments().filter((x) => x.planId === p.id && ["active", "pending_verification"].includes(x.status) && x.userId && getUser(x.userId)?.status === "terminated"))
      raise({ key: `departed:${a.id}`, type: "departed_user", planId: p.id, assignmentId: a.id, details: `Allocation ${a.id} belongs to a departed employee (${a.employeeNo})` }, created);
  }
  persist();
  if (created.length) audit(actorId, "license.reconcile", "licDiscrepancy", "*", { detail: `${created.length} new discrepancies` });
  return created;
}
registerJob("licenses.reconcile", () => reconcile("system"));
export function settleDiscrepancy(actor: User, id: string, input: { resolution: string; action: "accepted" | "corrected" | "revoke_requested" | "vendor_ticket" }) {
  assertCan(actor, "license.assign", "licDiscrepancy", id);
  const d = discrepancies().find((x) => x.id === id) ?? fail("الفرق غير موجود", "Discrepancy not found");
  if (d.status !== "open") fail("تمت التسوية مسبقًا", "Already settled");
  if (!input.resolution?.trim()) fail("وصف التسوية مطلوب", "Settlement description required");
  Object.assign(d, { status: "settled", settledAt: nowIso(), settledById: actor.id, resolution: input.resolution.trim(), action: input.action });
  persist();
  audit(actor.id, "license.discrepancy.settle", "licDiscrepancy", id, { after: { resolution: d.resolution, action: d.action } });
}
/** Usage class – never "unused" without trusted activity data covering the measurement period (BR-13-31). */
export function usageClass(a: Assignment): "active" | "unused" | "unknown" {
  if (!a.lastActivityAt || !a.activitySource) return "unknown";
  const s = sources().find((x) => x.id === a.activitySource);
  const st = licSettings();
  if (!s?.trusted || !s.firstSyncAt || addDays(s.firstSyncAt, st.measurementDays ?? 30) > nowIso()) return "unknown";
  return addDays(a.lastActivityAt, st.unusedDays ?? 30) < nowIso() ? "unused" : "active";
}
export function usageSummary(planId: string) {
  const act = assignments().filter((a) => a.planId === planId && a.status === "active");
  const cls = act.map(usageClass);
  const known = cls.filter((c) => c !== "unknown").length;
  return { active: cls.filter((c) => c === "active").length, unused: cls.filter((c) => c === "unused").length, unknown: cls.filter((c) => c === "unknown").length, trusted: known > 0 && known === cls.length, usagePct: known && known === cls.length ? Math.round((cls.filter((c) => c === "active").length / known) * 1000) / 10 : null };
}
export const sourceStale = (s: SourceInfo) => !s.lastSuccessAt || addDays(s.lastSuccessAt, (licSettings().staleDataHours ?? 48) / 24) < nowIso();
/** Low-usage revocation needs an approved rule AND an approved revoke request (BR-13-32). */
export function proposeLowUsageRule(actor: User, days: number) {
  assertCan(actor, "license.catalog.manage", "licSettings", "lowUsage");
  const s = licSettings();
  s.lowUsageRevokeRule = { enabled: false, days, proposedById: actor.id, proposedAt: nowIso() };
  persist();
  audit(actor.id, "license.lowUsageRule.propose", "licSettings", "lowUsage", { after: s.lowUsageRevokeRule });
}
export function approveLowUsageRule(actor: User) {
  assertCan(actor, "license.purchase.approve", "licSettings", "lowUsage");
  const s = licSettings();
  if (!s.lowUsageRevokeRule?.proposedById) fail("لا توجد قاعدة مقترحة", "No proposed rule");
  if (s.lowUsageRevokeRule.proposedById === actor.id) fail("يجب أن يعتمد القاعدة شخص آخر", "The rule must be approved by a different person");
  Object.assign(s.lowUsageRevokeRule, { enabled: true, approvedById: actor.id, approvedAt: nowIso() });
  persist();
  audit(actor.id, "license.lowUsageRule.approve", "licSettings", "lowUsage");
}
export function requestLowUsageRevoke(actor: User, assignmentId: string) {
  const rule = licSettings().lowUsageRevokeRule;
  if (!rule?.enabled || !rule.approvedById) fail("لا توجد قاعدة معتمدة لإلغاء التراخيص منخفضة الاستخدام", "No approved low-usage revocation rule");
  const a = getAssignment(assignmentId) ?? fail("التخصيص غير موجود", "Allocation not found");
  if (usageClass(a) !== "unused") fail("لا توجد بيانات نشاط موثوقة تثبت عدم الاستخدام", "No trusted activity data proves this seat is unused");
  return requestRevoke(actor, { assignmentId, effectiveDate: addDays(nowIso(), 7).slice(0, 10), reason: `Low usage per approved rule (${rule.days ?? 30} days)` });
}

// ------------------------------------------------------------------ reports (BR-13-34..38)
export function planRows(filter: { vendorId?: string; unit?: string; productId?: string } = {}) {
  return plans().filter((p) => {
    const pr = getProduct(p.productId);
    return (!filter.vendorId || pr?.vendorId === filter.vendorId) && (!filter.unit || p.unit === filter.unit) && (!filter.productId || p.productId === filter.productId);
  }).map((p) => {
    const pr = getProduct(p.productId)!;
    const c = planCounts(p.id);
    const u = usageSummary(p.id);
    const cost = planCost(p.id);
    const ents = entitlements().filter((e) => e.planId === p.id);
    const lastUpdate = [...ents.map((e) => e.lastUpdateAt), ...providerRecords().filter((r) => r.planId === p.id).map((r) => r.lastUpdateAt)].sort().pop();
    const srcs = Array.from(new Set([...ents.map((e) => e.source), ...providerRecords().filter((r) => r.planId === p.id).map((r) => r.source)]));
    return { plan: p, product: pr, vendor: getVendor(pr.vendorId), counts: c, usage: u, cost, allocationPct: allocationPct(c), lastUpdate, sources: srcs, contracts: Array.from(new Set(ents.map((e) => e.contractId).filter(Boolean))) as string[], belowReorder: p.reorderThreshold > 0 && c.available <= p.reorderThreshold };
  });
}
export function assignmentRows(filter: { planId?: string; departmentId?: string; branchId?: string; status?: string; q?: string } = {}) {
  const q = filter.q?.toLowerCase();
  return assignments().filter((a) => (!filter.planId || a.planId === filter.planId) && (!filter.departmentId || a.departmentId === filter.departmentId) && (!filter.branchId || a.branchId === filter.branchId) && (!filter.status || a.status === filter.status) && (!q || [a.employeeNo, a.assetTag, a.id, getUser(a.userId)?.nameEn].some((x) => x?.toLowerCase().includes(q))));
}
export function departedRows() {
  const departed = new Set(users().filter((u) => u.status === "terminated").map((u) => u.id));
  return assignments().filter((a) => a.userId && departed.has(a.userId) && a.status !== "released");
}
export function upcomingRenewals(days = 120) {
  const lim = addDays(nowIso(), days);
  return contracts().filter((c) => c.status === "active" && c.renewalDate <= lim).sort((a, b) => a.renewalDate.localeCompare(b.renewalDate));
}
/** Potential savings with explicit assumptions (BR-13-37). */
export function savings() {
  return planRows().filter((r) => r.cost.monthly > 0).map((r) => {
    const unassigned = r.counts.unassigned;
    const unused = r.usage.trusted ? r.usage.unused : 0;
    return { planId: r.plan.id, label: planLabel(r.plan.id), unassigned, unused, seatMonthly: r.cost.seatMonthly, annualSaving: (unassigned + unused) * r.cost.seatMonthly * 12, renewal: r.contracts.map((c) => getContract(c)?.renewalDate).sort()[0] };
  }).filter((x) => x.annualSaving > 0);
}

// ------------------------------------------------------------------ providers, profile, datasets
provide("licenses.activeAssignments", (userId: string) => activeAssignmentsFor(userId).map((a) => ({ id: a.id, label: `${planLabel(a.planId)} (${a.status})` })));
provide("licenses.revokeAllForUser", (actor: User, userId: string, reason: string, ticketId?: string) => revokeAllForUser(actor, userId, reason, ticketId));
provide("licenses.importProviderData", (payload: any, actorId: string) => importProviderData(payload, actorId));
provide("licenses.applyOnboardingTemplate", (actor: User, userId: string, ticketId?: string) => applyOnboardingTemplate(actor, userId, ticketId));
provide("licenses.contractUsage", (contractId: string) => contractUsage(contractId));
provide("licenses.annualSeatCost", (planId?: string) => annualSeatCost(planId));
provide("licenses.receiveEntitlements", (actor: User, input: any) => receiveEntitlements(actor, input));
provide("licenses.applyRenewal", (input: any) => applyRenewal(input));
provide("licenses.refreshTemplates", (actor: User) => refreshRequestTemplates(actor));

const STATUS_AR: Record<string, string> = { reserved: "محجوز", pending_verification: "بانتظار التحقق", active: "نشط", revoke_pending: "قيد الإلغاء", revoked: "ملغى", released: "محرر" };
registerProfileSection({
  key: "licenses", order: 30,
  title: (lang) => (lang === "ar" ? "التراخيص (الترخيص ليس دليلًا على الوصول)" : "Licenses (a license is not proof of access)"),
  rows: (userId, viewer, lang) => {
    if (viewer.id !== userId && !can(viewer, "license.view") && !can(viewer, "hr.view")) return [];
    return assignments().filter((a) => a.userId === userId && a.status !== "released").sort((a, b) => (b.lastUpdateAt ?? "").localeCompare(a.lastUpdateAt ?? "")).map((a) => ({
      label: planLabel(a.planId, lang),
      value: `${lang === "ar" ? STATUS_AR[a.status] ?? a.status : a.status}${a.verifiedAt ? ` · ${a.verifiedAt.slice(0, 10)}` : ""}${a.revokedAt ? ` → ${a.revokedAt.slice(0, 10)}` : ""}`,
      status: a.status, href: can(viewer, "license.view") ? `/licenses/register/${a.planId}` : undefined,
    }));
  },
});
registerDataset({
  key: "licenses", labelAr: "سجل التراخيص والمقاعد", labelEn: "License register & seats", permission: "license.view",
  columns: [
    { key: "planId", labelAr: "الخطة", labelEn: "Plan", type: "string" }, { key: "vendor", labelAr: "المورد", labelEn: "Vendor", type: "string" },
    { key: "product", labelAr: "المنتج", labelEn: "Product", type: "string" }, { key: "model", labelAr: "النموذج", labelEn: "Model", type: "string" },
    { key: "purchased", labelAr: "المشتراة", labelEn: "Purchased", type: "number" }, { key: "valid", labelAr: "السارية", labelEn: "Valid", type: "number" },
    { key: "assigned", labelAr: "المخصصة", labelEn: "Assigned", type: "number" }, { key: "reserved", labelAr: "المحجوزة", labelEn: "Reserved", type: "number" },
    { key: "available", labelAr: "المتاحة", labelEn: "Available", type: "number" }, { key: "expired", labelAr: "المنتهية", labelEn: "Expired", type: "number" },
    { key: "allocationPct", labelAr: "نسبة التخصيص", labelEn: "Allocation %", type: "number" }, { key: "monthlyCost", labelAr: "التكلفة الشهرية", labelEn: "Monthly cost (SAR)", type: "number" },
  ],
  rows: (u) => (can(u, "license.view") ? planRows().map((r) => ({
    planId: r.plan.id, vendor: r.vendor?.name, product: r.product.name, model: `${r.plan.unit}/${r.plan.billingCycle}`, purchased: r.counts.purchased, valid: r.counts.valid,
    assigned: r.counts.assigned, reserved: r.counts.reserved, available: r.counts.available, expired: r.counts.expired, allocationPct: r.allocationPct,
    monthlyCost: can(u, "license.cost.view") ? Math.round(r.cost.monthly) : null,
  })) : []),
  link: (r) => `/licenses/register/${r.planId}`,
});
registerDataset({
  key: "license_assignments", labelAr: "تخصيصات التراخيص", labelEn: "License assignments", permission: "license.view",
  columns: [
    { key: "id", labelAr: "الرقم", labelEn: "ID", type: "string" }, { key: "plan", labelAr: "الترخيص", labelEn: "License", type: "string" },
    { key: "subject", labelAr: "الموظف/الأصل", labelEn: "Employee/asset", type: "string" }, { key: "department", labelAr: "الإدارة", labelEn: "Department", type: "string" },
    { key: "status", labelAr: "الحالة", labelEn: "Status", type: "string" }, { key: "verifiedAt", labelAr: "تاريخ التحقق", labelEn: "Verified", type: "date" },
    { key: "revokedAt", labelAr: "تاريخ الإلغاء", labelEn: "Revoked", type: "date" }, { key: "usage", labelAr: "الاستخدام", labelEn: "Usage", type: "string" },
  ],
  rows: (u) => (can(u, "license.view") ? assignments().map((a) => ({ id: a.id, plan: planLabel(a.planId), subject: a.employeeNo ?? a.assetTag, department: getDept(a.departmentId)?.nameEn ?? "", status: a.status, verifiedAt: a.verifiedAt, revokedAt: a.revokedAt, usage: a.status === "active" ? usageClass(a) : "" })) : []),
  link: (r) => `/licenses/register/${getAssignment(r.id)?.planId}`,
});

// ------------------------------------------------------------------ demo
registerDemo("licenses", () => {
  const u = (id: string) => getUser(id)!;
  setActivationKey(u("u-admin"), "ENT-FCT", "FCT-EMS-7Q2K-99XL-ACTV-2026");
  // employee requests Visio Plan 2 – no seats: waits for supply, linked ERP purchase request
  const r = requestLicense(u("u-emp2"), { planId: "PL-VISIO-2", reason: "Process mapping for claims workflow redesign" });
  createPurchaseForRequest(u("u-supmgr"), r.id, { quantity: 2, prRef: "PR-ERP-26-1207" });
  // provider sync: Microsoft 365 shows 121 assigned while Neonxt has 120 → one discrepancy for review
  const bp = assignments().filter((a) => a.planId === "PL-M365-BP" && a.status === "active");
  importProviderData({ source: "Microsoft 365", planId: "PL-M365-BP", records: [...bp.map((a, i) => ({ externalId: `m365-${a.id}`, employeeNo: a.userId ? undefined : a.employeeNo, upn: a.userId ? getUser(a.userId)?.email : undefined, lastActivityAt: addDays(nowIso(), -(i % 45)) })), { externalId: "m365-ext-guest", upn: "contractor@bcare.example" }] }, "u-admin");
  importProviderData({ source: "FortiClient EMS", error: "HTTP 401 from EMS API (token=*** expired)" }, "system");
});

/**
 * Module 09 – Inventory & consumables (BR-09-02, BR-09-03, flow 18).
 * Receipt/issue movements, no negative balance, reorder alert + ERP purchase request without duplicates.
 * Finance stays in the ERP: we only keep the ERP reference (ERP-PR-xxxxx).
 */
import { col, find, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can, hasRole } from "../rbac";
import { fail } from "../errors";
import { notify } from "../notify";
import { registerDataset } from "../registry";
import { getBranch, getUser, users } from "../directory";
import { registerDemo } from "../seed/demo";
import type { User } from "../types";

export interface InventoryItem {
  id: string; sku: string; nameAr: string; nameEn: string; unit: string; branchId: string; balance: number;
  reorderThreshold: number; reorderQty: number; active: boolean; createdAt: string;
}
export interface Movement {
  id: string; itemId: string; type: "receipt" | "issue"; qty: number; balanceBefore: number; balanceAfter: number; at: string; actorId: string;
  ref?: string; issuedToId?: string; ticketId?: string; note?: string;
}
export interface ErpRequest { id: string; itemId: string; qty: number; status: "Open" | "Received" | "Cancelled"; createdAt: string; createdById: string; closedAt?: string; movementId?: string }
export interface StockAlert { id: string; itemId: string; at: string; balance: number; threshold: number; erpRef: string; newRequest: boolean }

export const items = () => col<InventoryItem>("inventoryItems");
export const movements = () => col<Movement>("inventoryMovements");
export const erpRequests = () => col<ErpRequest>("erpRequests");
export const stockAlerts = () => col<StockAlert>("stockAlerts");
export const getItem = (id: string) => find<InventoryItem>("inventoryItems", id);
const mustItem = (id: string) => getItem(id) ?? fail("الصنف غير موجود", "Item not found");
export const openErpFor = (itemId: string) => erpRequests().find((r) => r.itemId === itemId && r.status === "Open");
export const itemMovements = (itemId: string) => movements().filter((m) => m.itemId === itemId).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));

export function createItem(actor: User, input: { sku: string; nameAr: string; nameEn: string; unit?: string; branchId: string; reorderThreshold: number; reorderQty: number }) {
  assertCan(actor, "inventory.manage", "inventory", "new");
  if (!input.sku || !input.nameAr || !input.nameEn) fail("الرمز والاسم مطلوبان", "SKU and names are required");
  if (!getBranch(input.branchId)) fail("الفرع غير معروف", "Unknown branch");
  if (items().some((i) => i.sku === input.sku && i.branchId === input.branchId)) fail("الصنف موجود لهذا الفرع", "Item already exists for this branch");
  if (input.reorderThreshold < 0 || input.reorderQty <= 0) fail("حد إعادة الطلب وكميته غير صالحة", "Invalid reorder threshold/quantity");
  const it: InventoryItem = { id: nextId("INV"), sku: input.sku, nameAr: input.nameAr, nameEn: input.nameEn, unit: input.unit || "pcs", branchId: input.branchId, balance: 0, reorderThreshold: input.reorderThreshold, reorderQty: input.reorderQty, active: true, createdAt: nowIso() };
  col<InventoryItem>("inventoryItems").push(it);
  persist();
  audit(actor.id, "inventory.item.create", "inventory", it.id, { after: it });
  return it;
}

export function updateReorder(actor: User, id: string, threshold: number, qty: number) {
  assertCan(actor, "inventory.manage", "inventory", id);
  const it = mustItem(id);
  if (threshold < 0 || qty <= 0 || isNaN(threshold) || isNaN(qty)) fail("قيم غير صالحة", "Invalid values");
  const before = { reorderThreshold: it.reorderThreshold, reorderQty: it.reorderQty };
  it.reorderThreshold = threshold;
  it.reorderQty = qty;
  persist();
  audit(actor.id, "inventory.item.reorder", "inventory", id, { before, after: { reorderThreshold: threshold, reorderQty: qty } });
  checkReorder(actor.id, it);
}

/** Flow 18: valid quantity & balance? → commit movement → threshold? → open ERP request? keep : alert + create. */
export function recordMovement(actor: User, input: { itemId: string; type: "receipt" | "issue"; qty: number; ref?: string; issuedToId?: string; ticketId?: string; note?: string }) {
  assertCan(actor, "inventory.manage", "inventory", input.itemId);
  const it = mustItem(input.itemId);
  if (!it.active) fail("الصنف معطل", "Item is disabled");
  const qty = Number(input.qty);
  if (!Number.isInteger(qty) || qty <= 0) fail("الكمية يجب أن تكون عددًا صحيحًا موجبًا", "Quantity must be a positive integer");
  if (input.type !== "receipt" && input.type !== "issue") fail("نوع الحركة غير صالح", "Invalid movement type");
  if (input.type === "issue" && qty > it.balance) {
    audit(actor.id, "inventory.issue", "inventory", it.id, { result: "denied", detail: `requested ${qty}, balance ${it.balance}` });
    fail(`الرصيد غير كافٍ (المتاح ${it.balance})`, `Insufficient balance (available ${it.balance})`);
  }
  if (input.issuedToId && !getUser(input.issuedToId)) fail("المستلم غير موجود", "Recipient not found");
  const before = it.balance;
  it.balance = input.type === "receipt" ? before + qty : before - qty;
  const m: Movement = {
    id: nextId("MOV", 6), itemId: it.id, type: input.type, qty, balanceBefore: before, balanceAfter: it.balance, at: nowIso(), actorId: actor.id,
    ref: input.ref || undefined, issuedToId: input.issuedToId || undefined, ticketId: input.ticketId || undefined, note: input.note,
  };
  col<Movement>("inventoryMovements").push(m);
  // a receipt referencing the open ERP request closes it
  if (input.type === "receipt") {
    const open = openErpFor(it.id);
    if (open && (!input.ref || input.ref === open.id)) { open.status = "Received"; open.closedAt = nowIso(); open.movementId = m.id; }
  }
  persist();
  audit(actor.id, `inventory.${input.type}`, "inventory", it.id, { before: { balance: before }, after: { balance: it.balance, movement: m.id } });
  const alert = checkReorder(actor.id, it);
  return { movement: m, alert };
}

export function checkReorder(actorId: string, it: InventoryItem): StockAlert | undefined {
  if (it.balance > it.reorderThreshold) return undefined;
  const open = openErpFor(it.id);
  if (open) return undefined; // keep existing reference, no duplicate request
  const req: ErpRequest = { id: nextId("ERP-PR"), itemId: it.id, qty: it.reorderQty, status: "Open", createdAt: nowIso(), createdById: actorId };
  col<ErpRequest>("erpRequests").push(req);
  const alert: StockAlert = { id: nextId("SAL", 6), itemId: it.id, at: nowIso(), balance: it.balance, threshold: it.reorderThreshold, erpRef: req.id, newRequest: true };
  col<StockAlert>("stockAlerts").push(alert);
  persist();
  const mgrs = users().filter((u) => u.status === "active" && hasRole(u, "manager") && can(u, "inventory.manage") && u.departmentId === "D-IT").map((u) => u.id);
  notify(mgrs, "inventory.reorder", `Reorder: ${it.nameEn}`, `${it.nameEn} (${it.sku}) at ${getBranch(it.branchId)?.nameEn} reached ${it.balance} ≤ ${it.reorderThreshold}. ERP purchase request ${req.id} created for ${req.qty} ${it.unit}.`, { link: `/inventory/${it.id}`, channels: ["inapp", "email"] });
  audit(actorId, "inventory.erp.request", "inventory", it.id, { after: req });
  return alert;
}

export function cancelErpRequest(actor: User, id: string) {
  assertCan(actor, "inventory.manage", "inventory", id);
  const r = find<ErpRequest>("erpRequests", id) ?? fail("الطلب غير موجود", "Request not found");
  if (r.status !== "Open") fail("الطلب ليس مفتوحًا", "Request is not open");
  r.status = "Cancelled";
  r.closedAt = nowIso();
  persist();
  audit(actor.id, "inventory.erp.cancel", "inventory", r.itemId, { detail: id });
}

export function itemRow(i: InventoryItem) {
  return { id: i.id, sku: i.sku, name: i.nameEn, branch: getBranch(i.branchId)?.nameEn ?? i.branchId, balance: i.balance, threshold: i.reorderThreshold, belowThreshold: i.balance <= i.reorderThreshold, erpRef: openErpFor(i.id)?.id ?? "" };
}

registerDataset({
  key: "inventory", labelAr: "المخزون والمستهلكات", labelEn: "Inventory & consumables", permission: "asset.view",
  columns: [
    { key: "sku", labelAr: "الرمز", labelEn: "SKU", type: "string" },
    { key: "name", labelAr: "الصنف", labelEn: "Item", type: "string" },
    { key: "branch", labelAr: "الفرع", labelEn: "Branch", type: "string" },
    { key: "balance", labelAr: "الرصيد", labelEn: "Balance", type: "number" },
    { key: "threshold", labelAr: "حد إعادة الطلب", labelEn: "Reorder threshold", type: "number" },
    { key: "belowThreshold", labelAr: "تحت الحد", labelEn: "At/below threshold", type: "boolean" },
    { key: "erpRef", labelAr: "مرجع ERP", labelEn: "ERP reference", type: "string" },
  ],
  rows: (u) => (can(u, "asset.view") || can(u, "inventory.manage") ? items().map(itemRow) : []),
  link: (r) => `/inventory/${r.id}`,
});

registerDemo("inventory", () => {
  const sp = getUser("u-sp1")!;
  recordMovement(sp, { itemId: "INV-MOUSE", type: "issue", qty: 2, issuedToId: "u-emp1", note: "New starter kit" });
  recordMovement(sp, { itemId: "INV-TNR", type: "issue", qty: 1, note: "Floor 2 printer" }); // 4 -> 3 = threshold -> ERP request
});

/**
 * Acceptance tests – BRD §19, module 09 (assets, custody, inventory).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb, col } from "@/lib/db";
import "@/lib/boot";
import { setNow, advanceMinutes } from "@/lib/clock";
import { getUser } from "@/lib/directory";
import { query, profileSections, datasets } from "@/lib/registry";
import { getSettings } from "@/lib/settings";
import * as A from "@/lib/modules/assets";
import * as C from "@/lib/modules/custody";
import * as I from "@/lib/modules/inventory";
import * as T from "@/lib/modules/tickets";

const u = (id: string) => getUser(id)!;
const sp = () => u("u-sp1");
const avail = (typeKey: string, branch = "BR-RUH") => A.assets().filter((a) => a.typeId === A.typeByKey(typeKey)!.id && a.branchId === branch && A.isAvailableForHandover(a));

beforeEach(() => {
  setNow("2026-12-14T06:00:00.000Z");
  resetDb();
});

function digitalHandover(emp = "u-emp1") {
  const [lap] = avail("laptop"), [mon] = avail("monitor"), [mob] = avail("mobile");
  return C.createHandover(sp(), { employeeId: emp, items: [{ assetId: lap.id }, { assetId: mon.id }, { assetId: mob.id }], method: "digital" });
}

describe("09 Asset register & lifecycle", () => {
  it("BR-09-05 independent asset record with custom type fields; requester cannot register", () => {
    const a = A.createAsset(sp(), { tag: "LAP-T1", serial: "SN-T1", typeId: "AT-LAP", brand: "Dell", model: "X", vendor: "Dell Technologies", cost: 100, purchaseDate: "2026-01-01", warrantyEnd: "2029-01-01", branchId: "BR-RUH", location: "HQ", custom: { cpu: "i7", ram: "16", os: "win11" } });
    expect(a.custom.ram).toBe(16);
    expect(a.allocation).toBe("Available");
    expect(() => A.createAsset(sp(), { tag: "LAP-T2", serial: "SN-T2", typeId: "AT-LAP", branchId: "BR-RUH", custom: { ram: 8 } })).toThrow(/CPU/);
    expect(() => A.createAsset(u("u-emp1"), { tag: "X", serial: "Y", typeId: "AT-LAP", branchId: "BR-RUH", custom: { cpu: "i5" } })).toThrow();
  });
  it("Flow 17 rejects duplicate tag/serial and CSV import rejects rows individually", () => {
    expect(() => A.createAsset(sp(), { tag: "lap-0001", serial: "NEW", typeId: "AT-MON", branchId: "BR-RUH" })).toThrow(/Duplicate asset number/);
    const csv = "tag,serial,type,brand,model,branch,location,custom.size\nMON-N1,S-N1,monitor,Dell,P24,BR-RUH,HQ,24\nMON-N1,S-N2,monitor,Dell,P24,BR-RUH,HQ,24\nMON-N3,S-N1,monitor,Dell,P24,BR-RUH,HQ,24\nMON-N4,S-N4,fridge,X,Y,BR-RUH,HQ,";
    const r = A.importAssetsCsv(sp(), csv);
    expect(r.created.map((a) => a.tag)).toEqual(["MON-N1"]);
    expect(r.rejected.map((x) => x.row)).toEqual([3, 4, 5]);
    expect(r.rejected[0].reasonEn).toMatch(/Duplicate asset number/);
    expect(r.rejected[1].reasonEn).toMatch(/Duplicate serial/);
  });
  it("BR-09-08 admin defines types/fields/statuses/templates; in-use classifications are disabled, not deleted", () => {
    const t = A.saveAssetType(u("u-admin"), { key: "tablet", nameAr: "جهاز لوحي", nameEn: "Tablet", prefix: "tab" });
    A.addTypeField(u("u-admin"), t.id, { key: "storage", labelAr: "السعة", labelEn: "Storage", type: "number" });
    A.addSubStatus(u("u-admin"), t.id, { key: "enrolled", labelAr: "مسجل", labelEn: "Enrolled" });
    A.saveHandoverTemplate(u("u-admin"), t.id, { accessories: ["Charger", " "], termsAr: "x", termsEn: "y" });
    expect(A.getAssetType(t.id)!.handoverTemplate.accessories).toEqual(["Charger"]);
    const a = A.createAsset(sp(), { tag: "TAB-1", serial: "S-TAB-1", typeId: t.id, branchId: "BR-RUH", custom: { storage: 128 } });
    expect(() => A.deleteAssetType(u("u-admin"), t.id)).toThrow(/disable/);
    expect(A.removeTypeField(u("u-admin"), t.id, "storage")).toBe("disabled");
    A.setAssetTypeActive(u("u-admin"), t.id, false);
    expect(A.isAvailableForHandover(A.getAsset(a.id)!)).toBe(false);
    expect(() => A.createAsset(sp(), { tag: "TAB-2", serial: "S-TAB-2", typeId: t.id, branchId: "BR-RUH" })).toThrow(/disabled/);
    const t2 = A.saveAssetType(u("u-admin"), { key: "unused", nameAr: "س", nameEn: "U", prefix: "U" });
    A.deleteAssetType(u("u-admin"), t2.id);
    expect(A.getAssetType(t2.id)).toBeUndefined();
    expect(() => A.saveAssetType(u("u-emp1"), { key: "zz", nameAr: "a", nameEn: "b", prefix: "Z" })).toThrow();
  });
  it("BR-09-14/15 separate statuses; only ready, unallocated, inspected, undamaged assets are available", () => {
    const list = A.assets();
    const damaged = list.find((a) => a.condition === "Damaged" && a.service === "Inspection")!;
    const lost = list.find((a) => a.service === "Lost")!;
    expect(A.isAvailableForHandover(damaged)).toBe(false);
    expect(A.isAvailableForHandover(lost)).toBe(false);
    expect(() => C.createHandover(sp(), { employeeId: "u-emp2", items: [{ assetId: lost.id }], method: "paper" })).toThrow(/not available/);
  });
  it("BR-09-17 maintenance keeps custody; after repair + inspection becomes available only if ready & unallocated; failed repair → retirement review", () => {
    const c = digitalHandover();
    const code = C.sendOtp(sp(), c.id);
    C.verifyOtp(u("u-emp1"), c.id, code);
    const lapId = c.items[0].assetId;
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "Laptop", impact: "Low", urgency: "Low", description: "fan noise" } });
    const m = A.openMaintenance(sp(), lapId, { kind: "corrective", fault: "Fan noise", vendor: "Dell Technologies", cost: 200, parts: "Fan", ticketId: t.id });
    let lap = A.getAsset(lapId)!;
    expect(lap.service).toBe("Maintenance");
    expect(lap.allocation).toBe("Assigned");
    expect(C.getCustody(c.id)!.status).toBe("Confirmed");
    expect(A.filterAssets(u("u-itmgr"), { view: "available" }).some((a) => a.id === lapId)).toBe(false);
    expect(() => A.inspectAsset(sp(), lapId, { passed: true, condition: "Good" })).toThrow(/maintenance/);
    A.completeMaintenance(sp(), m.id, { result: "passed", cost: 250 });
    expect(A.getAsset(lapId)!.service).toBe("Inspection");
    A.inspectAsset(sp(), lapId, { passed: true, condition: "Good" });
    lap = A.getAsset(lapId)!;
    expect(lap.service).toBe("Ready");
    expect(lap.allocation).toBe("Assigned"); // still allocated → not available
    expect(A.isAvailableForHandover(lap)).toBe(false);
    // unallocated asset: repair fails → retirement review → retire preserves history
    const [free] = avail("desktop");
    const m2 = A.openMaintenance(sp(), free.id, { kind: "preventive", fault: "Annual check" });
    A.completeMaintenance(sp(), m2.id, { result: "failed" });
    expect(A.getAsset(free.id)!.retirementReview).toBe(true);
    A.retireAsset(sp(), free.id, "Beyond economical repair");
    expect(A.getAsset(free.id)!.service).toBe("Retired");
    expect(A.assetHistory(free.id).map((e) => e.type)).toEqual(expect.arrayContaining(["maintenance.open", "maintenance.complete", "retired"]));
    expect(() => A.retireAsset(sp(), lapId, "x")).toThrow(/custody/);
    expect(A.maintenanceReport(u("u-itmgr")).total).toBeGreaterThanOrEqual(250);
  });
});

describe("09 Custody & handover", () => {
  it("BR-09-06 one handover record with several assets; none can be reserved for another employee until released", () => {
    const c = digitalHandover();
    expect(c.items).toHaveLength(3);
    expect(new Set(c.items.map((i) => i.tag)).size).toBe(3);
    for (const i of c.items) expect(A.getAsset(i.assetId)!.allocation).toBe("Reserved");
    expect(() => C.createHandover(sp(), { employeeId: "u-emp2", items: [{ assetId: c.items[0].assetId }], method: "digital" })).toThrow(/not available/);
    C.cancelCustody(sp(), c.id, "wrong employee");
    const c2 = C.createHandover(sp(), { employeeId: "u-emp2", items: [{ assetId: c.items[0].assetId }], method: "digital" });
    expect(c2.status).toBe("Reserved");
    expect(() => C.createHandover(u("u-emp1"), { employeeId: "u-emp1", items: [{ assetId: c.items[1].assetId }], method: "digital" })).toThrow();
  });
  it("BR-09-04 custody linked to employee no., department, branch, location & date; previous holders kept", () => {
    const c = digitalHandover();
    expect(c.employeeSnapshot).toMatchObject({ employeeNo: u("u-emp1").employeeNo, departmentId: "D-OPS", branchId: "BR-RUH" });
    expect(c.location).toBeTruthy();
    expect(c.handoverDate).toBe("2026-12-14");
    const code = C.sendOtp(sp(), c.id);
    C.verifyOtp(u("u-emp1"), c.id, code);
    const n = C.transferCustody(sp(), c.id, [c.items[0].assetId], "u-emp2", "paper");
    expect(n.previousCustodyId).toBe(c.id);
    expect(C.holdersOf(c.items[0].assetId).map((x) => x.employeeId)).toEqual(["u-emp2", "u-emp1"]);
    expect(C.getCustody(c.id)!.items[0].returnedAt).toBeTruthy();
    expect(C.getCustody(c.id)!.status).toBe("Confirmed"); // other 2 assets still held
  });
  it("BR-09-10/11/12 expired code leaves status unchanged; valid code confirms and issues receipt; OTP stored only as hash", () => {
    const c = digitalHandover();
    const code = C.sendOtp(sp(), c.id);
    const rec = C.getCustody(c.id)!;
    expect(rec.status).toBe("Pending");
    expect(JSON.stringify(rec)).not.toContain(`"${code}"`);
    expect(rec.otp!.hash).toHaveLength(64);
    expect(col("notifications").some((n: any) => n.toUserId === "u-emp1" && n.event === "custody.ack" && !n.body.includes(code))).toBe(true);
    advanceMinutes(getSettings().otp.ttlMinutes + 1);
    expect(() => C.verifyOtp(u("u-emp1"), c.id, code)).toThrow(/expired/);
    expect(C.getCustody(c.id)!.status).toBe("Pending");
    const code2 = C.resendOtp(u("u-emp1"), c.id);
    expect(() => C.verifyOtp(u("u-sp1"), c.id, code2)).toThrow(/Only the receiving employee/);
    C.verifyOtp(u("u-emp1"), c.id, code2);
    const done = C.getCustody(c.id)!;
    expect(done.status).toBe("Confirmed");
    expect(done.confirmation).toMatchObject({ method: "digital", actorId: "u-emp1" });
    expect(done.confirmation!.receiptNo).toMatch(/^RCPT-/);
    for (const i of done.items) expect(A.getAsset(i.assetId)!.allocation).toBe("Assigned");
    expect(() => C.verifyOtp(u("u-emp1"), c.id, code2)).toThrow(); // no reuse
  });
  it("BR-09-11 attempt limit, resend limit/cooldown and invalidation when custody data changes", () => {
    const s = getSettings().otp;
    const c = digitalHandover();
    let code = C.sendOtp(sp(), c.id);
    expect(() => C.resendOtp(sp(), c.id)).toThrow(/Wait/);
    for (let i = 0; i < s.maxAttempts; i++) expect(() => C.verifyOtp(u("u-emp1"), c.id, code === "000000" ? "111111" : "000000")).toThrow();
    expect(() => C.verifyOtp(u("u-emp1"), c.id, code)).toThrow(/invalidated|Attempt/);
    for (let i = 0; i < s.maxResends; i++) { advanceMinutes(2); code = C.resendOtp(sp(), c.id); }
    advanceMinutes(2);
    expect(() => C.resendOtp(sp(), c.id)).toThrow(/Resend limit/);
    C.updateItem(sp(), c.id, c.items[0].assetId, { condition: "Fair" });
    expect(() => C.verifyOtp(u("u-emp1"), c.id, code)).toThrow(/invalidated|changed/);
    expect(C.getCustody(c.id)!.status).toBe("Pending");
  });
  it("BR-09-09/12 paper path requires a signed document and IT review; rejection keeps custody pending", () => {
    const [lap] = avail("laptop");
    const c = C.createHandover(sp(), { employeeId: "u-emp1", items: [{ assetId: lap.id, accessories: ["Charger"] }], method: "paper" });
    C.markPaperPrinted(sp(), c.id);
    expect(() => C.verifyPaper(sp(), c.id, true)).toThrow(/signed copy/);
    C.rejectCustody(u("u-emp1"), c.id, "Charger missing");
    expect(C.getCustody(c.id)!.status).toBe("Pending");
    expect(C.getCustody(c.id)!.rejection!.reason).toBe("Charger missing");
    C.handleRejection(sp(), c.id, "Charger provided");
    C.uploadSigned(sp(), c.id, { name: "signed.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4 signed") });
    expect(() => C.verifyPaper(u("u-emp1"), c.id, true)).toThrow();
    C.verifyPaper(sp(), c.id, true);
    expect(C.getCustody(c.id)!.status).toBe("Confirmed");
    expect(C.getCustody(c.id)!.confirmation!.method).toBe("paper");
  });
  it("BR-09-13 reminders and escalation never confirm the custody", () => {
    const c = digitalHandover();
    C.sendOtp(sp(), c.id);
    advanceMinutes(getSettings().custodyReminderHours * 60 + 1);
    C.runCustodyReminders();
    advanceMinutes(getSettings().custodyReminderHours * 60 + 1);
    C.runCustodyReminders();
    const r = C.getCustody(c.id)!;
    expect(r.reminders.count).toBe(2);
    expect(r.reminders.escalatedAt).toBeTruthy();
    expect(r.status).toBe("Pending");
    expect(col("notifications").some((n: any) => n.event === "custody.escalation" && n.toUserId === "u-linemgr")).toBe(true);
  });
  it("BR-09-16 return records receipt/inspection/condition/accessories, issues return proof; damaged goes to maintenance", () => {
    const c = digitalHandover();
    C.verifyOtp(u("u-emp1"), c.id, C.sendOtp(sp(), c.id));
    expect(query("assets.openCustodyCount", "u-emp1")).toBe(3);
    const p = C.returnItems(sp(), c.id, [
      { assetId: c.items[0].assetId, condition: "Good", accessories: ["Charger"], inspectionPassed: true },
      { assetId: c.items[1].assetId, condition: "Damaged", accessories: [], inspectionPassed: false, notes: "cracked" },
    ]);
    expect(p.no).toMatch(/^RET-/);
    expect(A.getAsset(c.items[0].assetId)!.allocation).toBe("Available");
    expect(A.getAsset(c.items[1].assetId)!).toMatchObject({ allocation: "Returned", service: "Maintenance", condition: "Damaged" });
    expect(C.getCustody(c.id)!.status).toBe("Confirmed");
    C.returnItems(sp(), c.id, [{ assetId: c.items[2].assetId, condition: "Good", inspectionPassed: true }]);
    expect(C.getCustody(c.id)!.status).toBe("Returned");
    expect(query("assets.openCustodyCount", "u-emp1")).toBe(0);
  });
  it("BR-09-07 employee profile section lists confirmed/pending/returned custody; other employees cannot see it", () => {
    const c = digitalHandover();
    const sec = profileSections().find((s) => s.key === "custody")!;
    expect(sec.rows("u-emp1", u("u-emp1"), "en").length).toBe(3);
    expect(sec.rows("u-emp1", u("u-emp2"), "en").length).toBe(0);
    expect(C.canViewCustody(u("u-emp2"), C.getCustody(c.id)!)).toBe(false);
    expect(C.canViewCustody(u("u-emp1"), C.getCustody(c.id)!)).toBe(true);
  });
});

describe("09 Inventory & consumables", () => {
  it("BR-09-02 balance 10, issue 2 → 8; issuing 9 more is rejected and history kept", () => {
    const item = I.getItem("INV-HDMI")!;
    expect(item.balance).toBe(10);
    I.recordMovement(sp(), { itemId: item.id, type: "issue", qty: 2 });
    expect(I.getItem(item.id)!.balance).toBe(8);
    expect(() => I.recordMovement(sp(), { itemId: item.id, type: "issue", qty: 9 })).toThrow(/Insufficient/);
    expect(I.getItem(item.id)!.balance).toBe(8);
    expect(I.itemMovements(item.id)).toHaveLength(1);
    expect(() => I.recordMovement(sp(), { itemId: item.id, type: "issue", qty: -1 })).toThrow();
    expect(() => I.recordMovement(u("u-emp1"), { itemId: item.id, type: "receipt", qty: 1 })).toThrow();
  });
  it("BR-09-03 at reorder threshold → alert + ERP request; an open ERP request is reused (no duplicate)", () => {
    const id = "INV-HDMI";
    I.recordMovement(sp(), { itemId: id, type: "issue", qty: 7 }); // 3 = threshold
    const reqs = I.erpRequests().filter((r) => r.itemId === id);
    expect(reqs).toHaveLength(1);
    expect(reqs[0].id).toMatch(/^ERP-PR-\d+/);
    expect(I.stockAlerts().filter((a) => a.itemId === id)).toHaveLength(1);
    I.recordMovement(sp(), { itemId: id, type: "issue", qty: 1 });
    expect(I.erpRequests().filter((r) => r.itemId === id)).toHaveLength(1);
    I.recordMovement(sp(), { itemId: id, type: "receipt", qty: 20, ref: reqs[0].id });
    expect(I.erpRequests().find((r) => r.id === reqs[0].id)!.status).toBe("Received");
  });
  it("BR-09-03 warranty alert once, N days before warranty end", () => {
    const a = A.createAsset(sp(), { tag: "W-1", serial: "S-W-1", typeId: "AT-MON", branchId: "BR-RUH", warrantyEnd: "2027-01-05", purchaseDate: "2024-01-05" });
    const first = A.runWarrantyAlerts();
    expect(first).toBeGreaterThan(0);
    expect(A.getAsset(a.id)!.warrantyAlertedFor).toBe("2027-01-05");
    expect(A.runWarrantyAlerts()).toBe(0);
  });
});

describe("09 Stocktake, reports & dashboard", () => {
  it("BR-09-18 stocktake finds missing/unexpected/location mismatches; exclusion needs a reason; history kept", () => {
    const s = A.startStocktake(u("u-supmgr"), "BR-RUH", "HQ – IT store");
    const scope = A.assets().filter((a) => a.branchId === "BR-RUH" && a.location === "HQ – IT store" && a.service !== "Retired" && a.service !== "Lost");
    const jed = A.assets().find((a) => a.branchId === "BR-JED")!;
    A.recordScan(u("u-supmgr"), s.id, [...scope.slice(2).map((a) => a.tag), jed.barcode, "NOPE-1"].join("\n"));
    const st = A.stocktakes().find((x) => x.id === s.id)!;
    const by = (r: string) => st.lines.filter((l) => l.result === r);
    expect(by("missing")).toHaveLength(2);
    expect(by("unexpected").map((l) => l.tag)).toEqual(["NOPE-1"]);
    expect(by("location_mismatch")[0].assetId).toBe(jed.id);
    expect(() => A.approveStocktake(u("u-supmgr"), s.id, [{ assetId: scope[0].id, tag: scope[0].tag, action: "exclude" }])).toThrow(/reason/);
    expect(() => A.approveStocktake(u("u-sp1"), s.id, [])).toThrow(/manager/);
    A.approveStocktake(u("u-supmgr"), s.id, [
      { assetId: scope[0].id, tag: scope[0].tag, action: "exclude", reason: "On loan to audit team (memo 12)" },
      { assetId: scope[1].id, tag: scope[1].tag, action: "mark_lost", reason: "Not found" },
    ]);
    expect(A.getAsset(scope[1].id)!.service).toBe("Lost");
    expect(A.assetHistory(scope[0].id).some((e) => e.type === "stocktake.exclude" && e.note?.includes("memo 12"))).toBe(true);
    expect(() => A.recordScan(u("u-supmgr"), s.id, "X")).toThrow(/locked/);
  });
  it("BR-09-21/22 available devices in Riyadh exclude reserved/damaged/maintenance and card count equals record count", () => {
    const [lap] = avail("laptop");
    C.createHandover(sp(), { employeeId: "u-emp1", items: [{ assetId: lap.id }], method: "digital" });
    const [mon] = avail("monitor");
    A.openMaintenance(sp(), mon.id, { kind: "corrective", fault: "Flicker" });
    const mgr = u("u-itmgr");
    const list = A.filterAssets(mgr, { view: "available", branch: "BR-RUH" });
    expect(list.every((a) => a.branchId === "BR-RUH" && a.allocation === "Available" && a.service === "Ready" && a.condition !== "Damaged")).toBe(true);
    expect(list.some((a) => a.id === lap.id || a.id === mon.id)).toBe(false);
    const kpi = A.assetKpis(mgr, { branch: "BR-RUH" }).find((k) => k.key === "available")!;
    expect(kpi.count).toBe(list.length);
    expect(A.filterAssets(u("u-emp1"), { view: "all" })).toHaveLength(0); // per permission
    expect(A.filterAssets(mgr, { vendor: "Cisco (Al Moammar)" }).every((a) => a.vendor.startsWith("Cisco"))).toBe(true);
  });
  it("BR-09-19/20 reports & datasets; contracts for HR", () => {
    const c = digitalHandover();
    const rows = C.filterCustody(u("u-itmgr"), { status: "Reserved", department: "D-OPS" }).map(C.custodyRow);
    expect(rows[0]).toMatchObject({ id: c.id, method: "digital", employeeNo: u("u-emp1").employeeNo });
    expect(datasets().map((d) => d.key)).toEqual(expect.arrayContaining(["assets", "custody", "inventory"]));
    expect(datasets().find((d) => d.key === "assets")!.rows(u("u-emp1"))).toHaveLength(0);
    expect(query<number>("assets.availableCount", "laptop")).toBe(avail("laptop").length + avail("laptop", "BR-JED").length + avail("laptop", "BR-DMM").length);
    expect(A.breakdown(A.assets(), "service").Lost).toBeGreaterThan(0);
  });
});

describe("09 Demo data", () => {
  it("demo builds a confirmed digital handover, a pending paper one, a maintenance asset, a stocktake discrepancy and an ERP request", () => {
    const g = globalThis as any;
    g.__sdDemo.assets();
    g.__sdDemo.inventory();
    const mine = C.custodyOf("u-emp1");
    expect(mine.some((c) => c.status === "Confirmed" && c.method === "digital" && c.items.length === 3)).toBe(true);
    expect(C.custodies().some((c) => c.method === "paper" && c.status === "Pending")).toBe(true);
    expect(A.assets().some((a) => a.service === "Maintenance")).toBe(true);
    expect(A.stocktakes()[0].lines.some((l) => l.result === "missing")).toBe(true);
    expect(I.erpRequests().some((r) => r.itemId === "INV-TNR" && r.status === "Open")).toBe(true);
  });
});

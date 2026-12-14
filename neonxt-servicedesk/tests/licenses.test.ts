/**
 * Acceptance tests – BRD §19, module 13 (vendors, contracts & licenses).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { col, resetDb } from "@/lib/db";
import "@/lib/boot";
import { setNow, advanceMinutes, addDays, nowIso } from "@/lib/clock";
import { getUser } from "@/lib/directory";
import { query, profileSections, datasets } from "@/lib/registry";
import * as T from "@/lib/modules/tickets";
import { approvalRuns, decide } from "@/lib/modules/approvals";
import { getVersion } from "@/lib/modules/catalog";
import * as V from "@/lib/modules/vendors";
import * as L from "@/lib/modules/licenses";
import { completeTask, startTask } from "@/lib/modules/tasks";

const u = (id: string) => getUser(id)!;
const approveAll = (ticketId: string, ids: string[]) => {
  for (const id of ids) {
    const run = approvalRuns().find((r) => r.ticketId === ticketId)!;
    if (run.status !== "pending") break;
    decide(u(id), run.id, "approved");
  }
};

beforeEach(() => {
  setNow("2026-12-14T06:00:00.000Z");
  resetDb();
});

describe("13 Vendors & contracts", () => {
  it("BR-13-01 ISP ticket linked to the network incident records last reply and waiting state", () => {
    const inc = T.createTicket(u("u-emp2"), { templateId: "support-network", form: { branch: "Jeddah", service: "Internet", impact: "High", urgency: "High", symptoms: "down" } });
    const vt = V.createVendorTicket(u("u-sp3"), { vendorId: "V-STC", externalRef: "STC-99812", subject: "Link down", linkedTicketIds: [inc.id] });
    expect(vt.status).toBe("waiting_vendor");
    V.addVendorTicketUpdate(u("u-sp3"), vt.id, { from: "vendor", text: "Engineer dispatched" });
    const list = query<any[]>("vendors.ticketsForRecord", inc.id)!;
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe("waiting_internal");
    expect(list[0].lastReply).toBe("Engineer dispatched");
    expect(T.getTicket(inc.id)!.links.some((l) => l.type === "vendorTicket")).toBe(true);
    expect(() => V.createVendorTicket(u("u-sp3"), { vendorId: "V-STC", externalRef: "stc-99812", subject: "dup" })).toThrow();
    expect(() => V.createVendorTicket(u("u-emp1"), { vendorId: "V-STC", externalRef: "X", subject: "x" })).toThrow();
  });

  it("BR-13-02/24 email license renewal alerts once per settings and creates ONE renewal task per cycle", () => {
    V.renewalJob();
    V.renewalJob();
    const c = V.getContract("CTR-MS-EA")!;
    const tasks = col<any>("tasks").filter((t) => t.kind === "renewal" && t.meta?.contractId === c.id);
    expect(tasks).toHaveLength(1);
    expect(col<any>("notifications").filter((n) => n.event === "contract.renewal_due" && n.channel === "inapp" && n.subject.includes(c.number))).toHaveLength(1);
    // contracts far from renewal are not alerted
    expect(col<any>("tasks").some((t) => t.meta?.contractId === "CTR-DELL")).toBe(false);
    // escalation when within escalation days and still open
    advanceMinutes(14 * 1440);
    V.renewalJob();
    expect(col<any>("notifications").some((n) => n.event === "contract.renewal_escalated")).toBe(true);
    expect(col<any>("tasks").filter((t) => t.kind === "renewal" && t.meta?.contractId === c.id)).toHaveLength(1);
  });

  it("BR-13-03/26 device purchase links ERP PR/PO/invoice/payment refs without recording amounts", () => {
    const p = V.createPurchase(u("u-supmgr"), { kind: "device", description: "Developer laptop", quantity: 1 });
    expect(() => V.setPurchaseErp(u("u-supmgr"), p.id, { poRef: "PO-1" })).toThrow(/approved/);
    expect(() => V.approvePurchase(u("u-supmgr"), p.id)).toThrow();
    V.approvePurchase(u("u-itmgr"), p.id);
    V.setPurchaseErp(u("u-supmgr"), p.id, { prRef: "PR-1", poRef: "PO-1", invoiceRef: "INV-1", invoiceStatus: "posted", paymentRef: "PAY-1", paymentStatus: "paid" });
    expect(V.getPurchase(p.id)!.status).toBe("ordered");
    expect(V.getPurchase(p.id)!.erp.paymentStatus).toBe("paid");
    expect(() => V.setPurchaseErp(u("u-supmgr"), p.id, { amount: 5000 })).toThrow(/ERP/);
    expect(() => V.setContractErp(u("u-supmgr"), "CTR-ADOBE", { budgetLine: "X" })).toThrow();
  });

  it("BR-13-25/28 manager reviews 10 unassigned seats before approving a new quantity; not recorded twice (flow 39)", () => {
    V.renewalJob();
    const usage = V.contractUsage("CTR-MS-EA");
    const bp = usage.find((x) => x.planId === "PL-M365-BP")!;
    expect(bp.unassigned).toBe(10);
    expect(() => V.recordRenewalDecision(u("u-supmgr"), "CTR-MS-EA", { decision: "downsize", newQuantity: 100, noticeDate: "2026-12-20", reason: "x" })).toThrow(/assigned/);
    const d = V.recordRenewalDecision(u("u-supmgr"), "CTR-MS-EA", { decision: "downsize", newQuantity: 123, noticeDate: "2026-12-20", reason: "10 seats unassigned" });
    expect(d.status).toBe("pending_approval");
    expect(() => V.recordRenewalDecision(u("u-supmgr"), "CTR-MS-EA", { decision: "renew", newQuantity: 130, noticeDate: "2026-12-20", reason: "again" })).toThrow(/already/);
    const oldRenewal = V.getContract("CTR-MS-EA")!.renewalDate;
    approveAll(d.ticketId, ["u-itmgr", "u-fin"]);
    const c = V.getContract("CTR-MS-EA")!;
    expect(c.decisions[0].status).toBe("approved");
    expect(c.renewalDate > oldRenewal).toBe(true);
    expect(L.getEntitlement("ENT-M365-BP")!.quantity).toBe(123);
    expect(L.getEntitlement("ENT-M365-BP")!.history.some((h) => h.change === "renewal:downsize")).toBe(true);
    expect(col<any>("tasks").find((t) => t.kind === "renewal" && t.meta?.contractId === "CTR-MS-EA").status).toBe("Done");
    expect(c.history.some((h) => h.change === "renewal:downsize")).toBe(true);
  });
});

describe("13 License register & seats", () => {
  it("BR-13-07 M365 Business Premium: 130 valid, 120 assigned, 3 reserved → 7 available; allocation 92.3%", () => {
    const c = L.planCounts("PL-M365-BP");
    expect([c.valid, c.assigned, c.reserved, c.available]).toEqual([130, 120, 3, 7]);
    expect(L.allocationPct(c)).toBe(92.3);
    expect(L.usageSummary("PL-M365-BP").usagePct).toBeNull(); // no activity data → "not available"
    const e3 = L.planCounts("PL-M365-E3");
    expect(e3.expired).toBe(10);
    expect(e3.valid).toBe(25); // expired subscriptions are not available
  });

  it("BR-13-04/05/28 register keeps entitlements separate from assignments, with price history and documented increases", () => {
    const e = L.getEntitlement("ENT-ACRO")!;
    expect(() => L.saveEntitlement(u("u-supmgr"), { ...e, quantity: 20, documentRef: "" })).toThrow(/document/);
    L.saveEntitlement(u("u-supmgr"), { ...e, quantity: 20, unitCost: 950, documentRef: "INV-ERP-1" });
    expect(L.getEntitlement("ENT-ACRO")!.history[0].before.unitCost).toBe(1000);
    expect(() => L.saveEntitlement(u("u-supmgr"), { ...L.getEntitlement("ENT-ACRO")!, quantity: 5 })).toThrow(/below/);
    expect(() => L.saveEntitlement(u("u-sp1"), { ...e, quantity: 20 })).toThrow();
  });

  it("BR-13-27 cost per seat, monthly/annual, actual vs estimated and distribution", () => {
    const cost = L.planCost("PL-M365-BP");
    // 264 USD × 130 × 3.75 × 0.95 × 1.15 / 12
    expect(Math.round(cost.monthly)).toBe(Math.round((264 * 130 * 3.75 * 0.95 * 1.15) / 12));
    expect(cost.basis).toBe("actual");
    expect(L.planCost("PL-ACRO-PRO").basis).toBe("estimated");
    expect(L.planCost("PL-WIN-OEM").monthly).toBe(0);
    const byDept = L.costDistribution("department");
    expect(byDept.length).toBeGreaterThan(3);
  });

  it("BR-13-08 activation keys are encrypted, revealed only by admin, and never logged", () => {
    L.setActivationKey(u("u-admin"), "ENT-FCT", "SECRET-KEY-123");
    const raw = JSON.stringify(col("licSecrets"));
    expect(raw).not.toContain("SECRET-KEY-123");
    expect(() => L.revealActivationKey(u("u-supmgr"), "ENT-FCT")).toThrow(); // manager has license.* but not the key permission
    expect(L.revealActivationKey(u("u-admin"), "ENT-FCT")).toBe("SECRET-KEY-123");
    expect(JSON.stringify(col("audit"))).not.toContain("SECRET-KEY-123");
    expect(col<any>("audit").some((a) => a.action === "license.key.revealed")).toBe(true);
    const ds = datasets().find((d) => d.key === "licenses")!;
    expect(JSON.stringify(ds.rows(u("u-admin")))).not.toContain("SECRET");
  });
});

describe("13 Catalog administration (flow 36)", () => {
  it("BR-13-09/12/13 admin adds a product with Plan 1 & Plan 2 and conditions; correct plans appear without development", () => {
    const admin = u("u-admin");
    const p = L.saveProduct(admin, { vendorId: "V-MS", name: "Microsoft Project", nameAr: "مايكروسوفت بروجكت" });
    const p1 = L.savePlan(admin, { productId: p.id, name: "Plan 1", nameAr: "الخطة 1", unit: "per_user", billingCycle: "monthly", listUnitCost: 10, currency: "USD" });
    const p2 = L.savePlan(admin, { productId: p.id, name: "Plan 3", nameAr: "الخطة 3", unit: "per_user", billingCycle: "monthly", listUnitCost: 30, currency: "USD", conflictsWith: [p1.id], eligibility: { subjectTypes: ["employee"], departmentIds: ["D-DT"], branchIds: [] } });
    expect(L.plansForProduct(p.id)).toHaveLength(0); // drafts are not offered
    L.publishPlan(admin, p1.id);
    L.publishPlan(admin, p2.id);
    expect(L.plansForProduct(p.id).map((x) => x.name)).toEqual(["Plan 1", "Plan 3"]);
    expect(L.plansForProduct(p.id, { user: u("u-emp1") }).map((x) => x.name)).toEqual(["Plan 1"]); // eligibility by department
    const fields = getVersion("lic-new")!.fields;
    expect(fields.find((f) => f.key === "planId")!.options!.some((o) => o.value === p2.id && o.parent === p.id)).toBe(true);
    // versioning + no deletion with history
    L.savePlan(admin, { ...L.getPlan(p1.id)!, listUnitCost: 12 });
    expect(L.getPlan(p1.id)!.version).toBe(2);
    expect(() => L.deletePlan(admin, p1.id)).toThrow(/disable/);
    expect(() => L.deleteProduct(admin, p.id)).toThrow();
    L.disablePlan(admin, p1.id);
    expect(L.plansForProduct(p.id).map((x) => x.name)).toEqual(["Plan 3"]);
    // separate permissions: specialist cannot set up the catalog
    expect(() => L.saveProduct(u("u-sp1"), { vendorId: "V-MS", name: "X", nameAr: "س" })).toThrow();
    expect(() => V.saveVendor(u("u-sp1"), { name: "Y", nameAr: "ص" })).toThrow();
  });

  it("BR-13-11 settings are versioned; page 35 admin creates a new request type with its own approval path", () => {
    L.saveLicSettings(u("u-admin"), { renewalAlertDays: [90, 30] });
    expect(V.licSettings().version).toBe(2);
    const tpl = L.createLicenseRequestType(u("u-admin"), { key: "lic-new-exec", nameAr: "ترخيص تنفيذي", nameEn: "Executive license", action: "new", audienceRoles: ["manager"], approverGroups: ["executive"], lineManager: false });
    expect(getVersion(tpl.id)!.fields.some((f) => f.key === "planId")).toBe(true);
    expect(tpl.audienceRoles).toEqual(["manager"]);
    const t = T.createTicket(u("u-supmgr"), { templateId: "lic-new-exec", form: { vendorId: "V-ADOBE", productId: "LP-ACRO", planId: "PL-ACRO-PRO", reason: "x" } });
    expect(L.licRequests().find((r) => r.ticketId === t.id)).toBeTruthy();
    expect(approvalRuns().find((r) => r.ticketId === t.id)!.ruleSnapshot.stages[0].approvers[0]).toEqual({ type: "group", value: "executive" });
  });
});

describe("13 Requests, reservation & allocation (flows 26, 37)", () => {
  it("BR-13-14/15/16/17 request reserves a seat, needs approvals before execution, counts as assigned only after verification", () => {
    const r = L.requestLicense(u("u-emp1"), { planId: "PL-ACRO-PRO", reason: "Contracts review" });
    expect(L.planCounts("PL-ACRO-PRO").reserved).toBe(1);
    expect(r.status).toBe("pending_approval");
    expect(() => L.executeAllocation(u("u-sp1"), r.id, { providerRef: "ADB-1" })).toThrow(/approv/);
    expect(() => L.requestLicense(u("u-emp1"), { planId: "PL-ACRO-PRO", reason: "again" })).toThrow(/eligible|Already/);
    approveAll(r.ticketId, ["u-linemgr", "u-itmgr"]);
    expect(L.getRequest(r.id)!.status).toBe("ready");
    const a = L.executeAllocation(u("u-sp1"), r.id, { providerRef: "ADB-1" });
    expect(L.planCounts("PL-ACRO-PRO").assigned).toBe(9);
    expect(() => T.transition(u("u-supmgr"), r.ticketId, "Resolved", { resolution: "x" })).toThrow();
    L.verifyAllocation(u("u-sp1"), a.id, { source: "Adobe Admin Console", success: true });
    expect(L.planCounts("PL-ACRO-PRO").assigned).toBe(10);
    expect(L.getRequest(r.id)!.status).toBe("completed");
    expect(T.getTicket(r.ticketId)!.status).toBe("Resolved");
    const as = L.getAssignment(a.id)!;
    expect(as.providerRef).toBe("ADB-1");
    expect(as.executedById).toBe("u-sp1");
  });

  it("BR-13-15 high-value licenses add the finance stage (approval matrix by value)", () => {
    const r = L.requestLicense(u("u-hr"), { planId: "PL-M365-E3", reason: "x" });
    const run = approvalRuns().find((x) => x.ticketId === r.ticketId)!;
    expect(run.ruleId).toBe("APRULE-LIC");
    L.savePlan(u("u-admin"), { ...L.getPlan("PL-ACRO-PRO")! });
    L.saveEntitlement(u("u-admin"), { ...L.getEntitlement("ENT-ACRO")!, unitCost: 4000 });
    const r2 = L.requestLicense(u("u-hr"), { planId: "PL-ACRO-PRO", reason: "x" });
    expect(approvalRuns().find((x) => x.ticketId === r2.ticketId)!.ruleId).toBe("APRULE-LIC-HIGH");
  });

  it("BR-13-16 reservation released on rejection, cancellation and deadline expiry", () => {
    const r1 = L.requestLicense(u("u-emp1"), { planId: "PL-ACRO-PRO", reason: "x" });
    const run = approvalRuns().find((x) => x.ticketId === r1.ticketId)!;
    decide(u("u-linemgr"), run.id, "rejected", "not needed");
    expect(L.getRequest(r1.id)!.status).toBe("rejected");
    expect(L.planCounts("PL-ACRO-PRO").reserved).toBe(0);
    const r2 = L.requestLicense(u("u-emp1"), { planId: "PL-ACRO-PRO", reason: "x" });
    T.transition(u("u-emp1"), r2.ticketId, "Cancelled", { reason: "changed mind" });
    expect(L.getRequest(r2.id)!.status).toBe("cancelled");
    const r3 = L.requestLicense(u("u-emp1"), { planId: "PL-ACRO-PRO", reason: "x" });
    expect(L.planCounts("PL-ACRO-PRO").reserved).toBe(1);
    advanceMinutes(11 * 1440);
    L.expireReservations();
    expect(L.getRequest(r3.id)!.status).toBe("expired");
    expect(L.planCounts("PL-ACRO-PRO").reserved).toBe(0);
  });

  it("BR-13-16 never exceeds availability (last seats)", () => {
    // 7 available on Business Premium; synthetic employees are not users, so reserve via direct allocation of devices is not allowed → use requests by real users
    const avail = L.planCounts("PL-M365-BP").available;
    expect(avail).toBe(7);
    expect(() => L.allocateDirect(u("u-sp1"), { planId: "PL-FCT-EMS", assetTag: "EP-X", reason: "x", providerRef: "p" })).toThrow(); // specialist: no direct allocation
    for (let i = 0; i < 60; i++) L.allocateDirect(u("u-supmgr"), { planId: "PL-FCT-EMS", assetTag: `NEW-${i}`, reason: "rollout", providerRef: `p${i}` });
    expect(L.planCounts("PL-FCT-EMS").available).toBe(0);
    expect(() => L.allocateDirect(u("u-supmgr"), { planId: "PL-FCT-EMS", assetTag: "NEW-X", reason: "rollout", providerRef: "p" })).toThrow(/Insufficient/);
  });

  it("BR-13-18 Visio Plan 2 with no seats waits for supply; after purchase, documented receipt and approvals, allocation happens (flow 37)", () => {
    const r = L.requestLicense(u("u-emp2"), { planId: "PL-VISIO-2", reason: "Process mapping" });
    expect(L.seatState(r)).toBe("waiting_supply");
    approveAll(r.ticketId, ["u-owner", "u-itmgr"]);
    expect(L.getRequest(r.id)!.status).toBe("waiting_supply");
    expect(() => L.executeAllocation(u("u-sp1"), r.id, { providerRef: "x" })).toThrow(/supply/);
    const pur = L.createPurchaseForRequest(u("u-supmgr"), r.id, { quantity: 2, prRef: "PR-ERP-1" });
    expect(pur.erp.prRef).toBe("PR-ERP-1");
    expect(L.planCounts("PL-VISIO-2").valid).toBe(0); // balance not increased by the purchase request
    expect(() => V.receivePurchase(u("u-supmgr"), pur.id, { quantity: 2, documentRef: "x" })).toThrow(/approved/);
    V.approvePurchase(u("u-itmgr"), pur.id);
    V.setPurchaseErp(u("u-supmgr"), pur.id, { poRef: "PO-ERP-9" });
    expect(() => V.receivePurchase(u("u-supmgr"), pur.id, { quantity: 2, documentRef: "" })).toThrow(/document/);
    V.receivePurchase(u("u-supmgr"), pur.id, { quantity: 2, documentRef: "MS order confirmation 7781" });
    expect(L.planCounts("PL-VISIO-2").valid).toBe(2);
    expect(L.getRequest(r.id)!.status).toBe("ready");
    const a = L.executeAllocation(u("u-sp1"), r.id, { providerRef: "M365-VISIO-1" });
    L.verifyAllocation(u("u-sp1"), a.id, { source: "M365 admin center", success: true });
    expect(L.getRequest(r.id)!.status).toBe("completed");
    expect(L.planCounts("PL-VISIO-2")).toMatchObject({ assigned: 1, available: 1 });
  });

  it("BR-13-17 execution failure is logged and the seat stays reserved", () => {
    const r = L.requestLicense(u("u-emp1"), { planId: "PL-ACRO-PRO", reason: "x" });
    approveAll(r.ticketId, ["u-linemgr", "u-itmgr"]);
    const a = L.executeAllocation(u("u-sp1"), r.id, { providerRef: "ADB-9" });
    L.verifyAllocation(u("u-sp1"), a.id, { source: "Adobe console", success: false, error: "user not found at provider" });
    expect(L.getAssignment(a.id)!.status).toBe("reserved");
    expect(L.getAssignment(a.id)!.failures).toHaveLength(1);
    expect(L.planCounts("PL-ACRO-PRO").assigned).toBe(9);
  });

  it("BR-13-10 eligibility & conflicting plans are enforced server-side", () => {
    // u-emp1 holds Business Premium → E3 conflicts
    expect(() => L.requestLicense(u("u-emp1"), { planId: "PL-M365-E3", reason: "x" })).toThrow(/Conflicts/);
    // device plan needs an asset
    expect(() => T.createTicket(u("u-emp1"), { templateId: "lic-new", form: { vendorId: "V-FTNT", productId: "LP-FCT", planId: "PL-FCT-EMS", reason: "x" } })).toThrow();
  });
});

describe("13 Revoke, transfer, plan change, onboarding/offboarding (flow 38)", () => {
  it("BR-13-19/22 plan change keeps the old allocation until the new one is verified; billing impact shown", () => {
    // free a Business Premium conflict: u-emp2 has BP → upgrade to E3
    const cur = L.assignments().find((a) => a.userId === "u-emp2" && a.planId === "PL-M365-BP")!;
    const r = L.requestPlanChange(u("u-supmgr"), { assignmentId: cur.id, toPlanId: "PL-M365-E3", effectiveDate: "2026-12-20", reason: "Needs E3 compliance features" });
    expect(r.costDelta).toBeGreaterThan(0);
    approveAll(r.ticketId, ["u-owner", "u-itmgr"]);
    const a = L.executeAllocation(u("u-sp1"), r.id, { providerRef: "E3-1" });
    expect(L.getAssignment(cur.id)!.status).toBe("active");
    L.verifyAllocation(u("u-sp1"), a.id, { source: "M365", success: true });
    expect(L.getAssignment(cur.id)!.status).toBe("revoke_pending");
    L.confirmRevoke(u("u-sp1"), cur.id, { source: "M365" });
    expect(L.getAssignment(cur.id)!.status).toBe("revoked"); // previous allocation kept in history
  });

  it("BR-13-19/20 transfer and non-reusable seats", () => {
    const acro = L.assignments().find((a) => a.userId === "u-emp2" && a.planId === "PL-ACRO-PRO")!;
    const r = L.requestRevoke(u("u-supmgr"), { assignmentId: acro.id, transferTo: "u-emp3", effectiveDate: "2026-12-20", reason: "Role change" });
    approveAll(r.ticketId, ["u-owner", "u-itmgr"]);
    expect(L.getAssignment(acro.id)!.status).toBe("revoke_pending");
    L.failRevoke(u("u-sp1"), acro.id, "Provider API timeout");
    expect(L.getAssignment(acro.id)!.failures[0].phase).toBe("revocation");
    L.confirmRevoke(u("u-sp1"), acro.id, { source: "Adobe console" });
    const moved = L.assignments().find((a) => a.transferredFromId === acro.id)!;
    expect(moved.userId).toBe("u-emp3");
    expect(L.getRequest(r.id)!.status).toBe("completed");
    // non-reusable OEM device seat never returns to available
    const oem = L.assignments().find((a) => a.planId === "PL-WIN-OEM" && a.status === "active")!;
    const before = L.planCounts("PL-WIN-OEM").available;
    L.startRevoke(u("u-supmgr"), oem.id, { reason: "Device scrapped", ticketId: r.ticketId });
    L.confirmRevoke(u("u-sp1"), oem.id, { source: "Intune" });
    expect(L.planCounts("PL-WIN-OEM").available).toBe(before);
    expect(() => L.startRevoke(u("u-supmgr"), L.assignments().find((a) => a.planId === "PL-M365-BP" && a.status === "active")!.id, { reason: "x" })).toThrow(/approved request/);
  });

  it("BR-13-21/23 offboarding: all licenses appear; the mailbox seat is available only after verified removal", () => {
    expect(query<any[]>("licenses.activeAssignments", "u-emp2")!.length).toBe(2);
    const sec = profileSections().find((s) => s.key === "licenses")!;
    expect(sec.rows("u-emp2", u("u-itmgr"), "en").length).toBe(2);
    expect(sec.title("en")).toMatch(/not proof of access/);
    const before = L.planCounts("PL-M365-BP").available;
    const n = query<number>("licenses.revokeAllForUser", u("u-hr"), "u-emp2", "Employee left", undefined);
    expect(n).toBe(2);
    expect(L.planCounts("PL-M365-BP").available).toBe(before); // revoke task opened ≠ seat released
    const bp = L.assignments().find((a) => a.userId === "u-emp2" && a.planId === "PL-M365-BP")!;
    startTask(u("u-sp1"), bp.revokeTaskId!);
    completeTask(u("u-sp1"), bp.revokeTaskId!, "done", [true, true]);
    expect(L.planCounts("PL-M365-BP").available).toBe(before);
    L.confirmRevoke(u("u-sp1"), bp.id, { source: "M365 admin center", reusable: true });
    expect(L.planCounts("PL-M365-BP").available).toBe(before + 1);
  });

  it("BR-13-21 onboarding licensing template by job & department", () => {
    const out = query<any>("licenses.applyOnboardingTemplate", u("u-supmgr"), "u-hr")!;
    expect(out.reserved.length + out.skipped.length).toBeGreaterThan(0);
    const dt = L.applyOnboardingTemplate(u("u-supmgr"), "u-emp2");
    expect(dt.shortfall).toContain("PL-VISIO-2"); // no Visio seats → shortfall reported
  });
});

describe("13 Import & reconciliation (flow 40)", () => {
  const bpRecords = () => L.assignments().filter((a) => a.planId === "PL-M365-BP" && a.status === "active").map((a) => ({ externalId: `m365-${a.id}`, employeeNo: a.userId ? undefined : a.employeeNo, upn: a.userId ? getUser(a.userId)!.email : undefined, lastActivityAt: nowIso() }));
  it("BR-13-30/32/33 provider 121 vs Neonxt 120 → one discrepancy; no entitlement change or auto revoke", () => {
    const qty = L.getEntitlement("ENT-M365-BP")!.quantity;
    const res = query<any>("licenses.importProviderData", { source: "Microsoft 365", planId: "PL-M365-BP", records: [...bpRecords(), { externalId: "guest-1", upn: "x@y" }] }, "u-admin")!;
    expect(res.run.received).toBe(121);
    expect(res.discrepancies).toHaveLength(1);
    expect(res.discrepancies[0]).toMatchObject({ type: "count_mismatch", providerCount: 121, internalCount: 120 });
    // re-import: no duplicates (trusted external id) and no new discrepancy
    const again = L.importProviderData({ source: "Microsoft 365", planId: "PL-M365-BP", records: [...bpRecords(), { externalId: "guest-1", upn: "x@y" }] }, "u-admin");
    expect(again.run.created).toBe(0);
    expect(again.discrepancies).toHaveLength(0);
    expect(L.providerRecords().filter((r) => r.source === "Microsoft 365")).toHaveLength(121);
    expect(L.discrepancies().filter((d) => d.status === "open")).toHaveLength(1);
    expect(L.getEntitlement("ENT-M365-BP")!.quantity).toBe(qty);
    expect(L.planCounts("PL-M365-BP").assigned).toBe(120);
    L.settleDiscrepancy(u("u-sp1"), res.discrepancies[0].id, { resolution: "Guest account – removed at provider", action: "corrected" });
    expect(L.discrepancies()[0]).toMatchObject({ status: "settled", settledById: "u-sp1" });
  });

  it("BR-13-29/33 CSV import, sync failures, stale data, secrets not exposed", () => {
    const csv = "externalId,employeeNo,lastActivityAt\nacr-1,E3124,2026-12-01\nacr-2,E3125,2026-12-02";
    const ok = L.importProviderData({ source: "Adobe Admin Console", planId: "PL-ACRO-PRO", csv }, "u-admin");
    expect(ok.run.received).toBe(2);
    const bad = L.importProviderData({ source: "FortiClient EMS", error: "401 token=abc123 rejected" }, "system");
    expect(bad.run.status).toBe("failed");
    expect(bad.run.error).not.toContain("abc123");
    expect(L.sources().find((s) => s.id === "FortiClient EMS")!.failures).toBe(1);
    advanceMinutes(3 * 1440);
    expect(L.sourceStale(L.sources().find((s) => s.id === "Adobe Admin Console")!)).toBe(true);
  });

  it("BR-13-31/32 unused only with trusted data over the measurement period; low-usage revoke needs an approved rule", () => {
    const old = addDays(nowIso(), -60);
    const recs = L.assignments().filter((a) => a.planId === "PL-M365-BP" && a.status === "active").map((a, i) => ({ externalId: `m-${a.id}`, employeeNo: a.userId ? undefined : a.employeeNo, upn: a.userId ? getUser(a.userId)!.email : undefined, lastActivityAt: i < 5 ? old : nowIso() }));
    L.importProviderData({ source: "Microsoft 365", planId: "PL-M365-BP", records: recs }, "u-admin");
    const target = L.assignments().find((a) => a.planId === "PL-M365-BP" && a.userId === "u-emp1")!;
    expect(L.usageClass(target)).toBe("unknown"); // measurement period not yet covered
    advanceMinutes(31 * 1440);
    expect(L.usageClass(target)).toBe("unused");
    expect(L.usageSummary("PL-M365-BP").unused).toBeGreaterThanOrEqual(5);
    expect(() => L.requestLowUsageRevoke(u("u-supmgr"), target.id)).toThrow(/rule/);
    L.proposeLowUsageRule(u("u-supmgr"), 30);
    expect(() => L.approveLowUsageRule(u("u-supmgr"))).toThrow();
    L.approveLowUsageRule(u("u-itmgr"));
    const r = L.requestLowUsageRevoke(u("u-supmgr"), target.id);
    expect(r.status).toBe("pending_approval"); // still requires approval – never automatic
    expect(L.getAssignment(target.id)!.status).toBe("active");
  });
});

describe("13 Reports & dashboard", () => {
  it("BR-13-34..38 register, seat & utilisation per model, savings with assumptions, datasets per permission", () => {
    const rows = L.planRows();
    const bp = rows.find((r) => r.plan.id === "PL-M365-BP")!;
    expect(bp.allocationPct).toBe(92.3);
    expect(bp.usage.usagePct).toBeNull();
    expect(L.savings().find((s) => s.planId === "PL-M365-BP")!.unassigned).toBe(10);
    expect(L.upcomingRenewals().map((c) => c.id)).toContain("CTR-MS-EA");
    const ds = datasets().find((d) => d.key === "licenses")!;
    expect(ds.rows(u("u-sp1"))[0].monthlyCost).toBeNull(); // no cost permission
    expect(ds.rows(u("u-supmgr"))[0].monthlyCost).not.toBeNull();
    expect(ds.rows(u("u-emp1"))).toHaveLength(0);
    expect(datasets().find((d) => d.key === "license_assignments")!.rows(u("u-audit")).length).toBeGreaterThan(300);
  });
});

/**
 * Acceptance tests – BRD §19, modules 11 (employee lifecycle) and 12 (IT tasks & workload).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb, col } from "@/lib/db";
import "@/lib/boot";
import { setNow, advanceMinutes } from "@/lib/clock";
import { getUser } from "@/lib/directory";
import { provide, query } from "@/lib/registry";
import { ticketTasks } from "@/lib/modules/tasks";
import { getTicket } from "@/lib/modules/tickets";
import * as HR from "@/lib/modules/hr";
import * as IT from "@/lib/modules/itasks";
import type { Notification, Task } from "@/lib/types";

const u = (id: string) => getUser(id)!;
const hire = (over: Partial<HR.HrEventPayload> = {}): HR.HrEventPayload => ({
  eventId: "EVT-1", type: "hire", employeeNo: "E-9001", nameAr: "ليان", nameEn: "Layan Test", email: "layan@bcare.example",
  departmentId: "D-FIN", branchId: "BR-RUH", jobTitle: "Accountant", managerId: "u-fin", startDate: "2026-12-20", ...over,
});
const byKey = (ticketId: string, key: string) => ticketTasks(ticketId).find((t) => t.key === key)!;
const sp = () => u("u-sp1");

let custody: Record<string, number> = {};
let stock: number | undefined = 3;
let revoked: any[] = [];

beforeEach(() => {
  setNow("2026-12-14T06:00:00.000Z");
  resetDb();
  custody = {};
  stock = 3;
  revoked = [];
  provide("assets.availableCount", () => stock);
  provide("assets.openCustodyCount", (userId: string) => custody[userId] ?? 0);
  provide("licenses.activeAssignments", () => [{ id: "LA-1", label: "M365 E3" }]);
  provide("licenses.revokeAllForUser", (actor: any, userId: string, reason: string, ticketId?: string) => {
    revoked.push({ actor: actor.id, userId, reason, ticketId });
    return 2;
  });
});

function finish(ticketId: string, key: string, actor = sp(), evidence = "done") {
  const t = byKey(ticketId, key);
  IT.startWorkTask(actor, t.id);
  IT.completeWorkTask(actor, t.id, evidence);
}

describe("11 Employee lifecycle", () => {
  it("BR-11-01 hire event creates ONE onboarding request per job & department (idempotent)", () => {
    const r1 = HR.handleHrEvent(hire(), "system");
    expect(r1.status).toBe("processed");
    const emp = col("users").find((x: any) => x.employeeNo === "E-9001") as any;
    expect(emp.roles).toEqual(["requester"]);
    const t = getTicket(r1.case.ticketId)!;
    expect(t.channel).toBe("hr");
    expect(t.beneficiaryId).toBe(emp.id);
    expect(r1.case.profile).toBe("Finance");
    expect(r1.case.licenseBundle).toContain("ERP Finance");
    // same event id again → duplicate ignored
    const r2 = HR.handleHrEvent(hire(), "system");
    expect(r2.status).toBe("duplicate");
    // different event id, same employee/job/dept → keep existing request
    const r3 = HR.handleHrEvent(hire({ eventId: "EVT-2" }), "system");
    expect(r3.status).toBe("duplicate");
    expect(HR.hrCases().filter((c) => c.userId === emp.id)).toHaveLength(1);
    expect(col("tickets").filter((x: any) => x.templateId === "SVC-22" && x.beneficiaryId === emp.id)).toHaveLength(1);
    expect(HR.hrEvents().map((e) => e.status)).toEqual(["processed", "duplicate", "duplicate"]);
    // available through the registry contract
    expect(query("hr.handleEvent", hire({ eventId: "EVT-3" }), "system").status).toBe("duplicate");
  });

  it("rejects invalid events and stores them as failed", () => {
    expect(() => HR.handleHrEvent(hire({ eventId: "BAD", departmentId: "D-NOPE" }), "system")).toThrow();
    expect(HR.hrEvents().at(-1)!.status).toBe("failed");
  });

  it("BR-11-02 creates AD/mail/license/device tasks; license waits for account; inventory checked before custody", () => {
    const r = HR.handleHrEvent(hire(), "system");
    const keys = ticketTasks(r.case.ticketId).map((t) => t.key);
    expect(keys).toEqual(expect.arrayContaining(["ad", "mail", "license", "hardware", "handover"]));
    const lic = byKey(r.case.ticketId, "license");
    expect(lic.status).toBe("Blocked");
    expect(() => IT.startWorkTask(sp(), lic.id)).toThrow(/Dependencies|السابقة/);
    const hw = byKey(r.case.ticketId, "hardware");
    expect(hw.meta!.inventory.available).toBe(3);
    expect(hw.meta!.inventory.deviceType).toBe("laptop");
    expect(byKey(r.case.ticketId, "handover").status).toBe("Blocked");
    finish(r.case.ticketId, "ad");
    expect(byKey(r.case.ticketId, "license").status).toBe("Open");
    // no stock → device task cannot complete
    stock = 0;
    IT.startWorkTask(sp(), hw.id);
    expect(() => IT.completeWorkTask(sp(), hw.id, "x")).toThrow(/inventory|مخزون/);
    expect(byKey(r.case.ticketId, "hardware").meta!.inventory.available).toBe(0);
  });

  it("inventory check degrades gracefully when the assets module is absent", () => {
    delete (globalThis as any).__sdProviders["assets.availableCount"];
    const r = HR.handleHrEvent(hire(), "system");
    expect(byKey(r.case.ticketId, "hardware").meta!.inventory.available).toBeNull();
  });

  it("BR-11-04 onboarding completes only when all tasks are done, then HR is notified", () => {
    const r = HR.handleHrEvent(hire(), "system");
    for (const k of ["ad", "mail", "license", "hardware"]) finish(r.case.ticketId, k);
    expect(HR.getCase(r.case.id)!.status).toBe("open");
    expect(HR.getCase(r.case.id)!.pendingReasons!.join()).toMatch(/handover/);
    finish(r.case.ticketId, "handover");
    const c = HR.getCase(r.case.id)!;
    expect(c.status).toBe("completed");
    expect(c.hrNotifiedAt).toBeTruthy();
    expect(getTicket(c.ticketId)!.status).toBe("Resolved");
    expect(col<Notification>("notifications").some((n) => n.toUserId === "u-hr" && n.event === "hr.onboarding.completed")).toBe(true);
  });

  it("BR-11-03 termination: disable, revoke on start, retrieve custody, archive with separate wipe approval", () => {
    const r0 = HR.handleHrEvent(hire(), "system");
    const empId = r0.case.userId;
    const r = HR.handleHrEvent({ eventId: "EVT-T1", type: "termination", employeeNo: "E-9001", lastDay: "2026-12-31" }, "system");
    expect(r.status).toBe("processed");
    const tid = r.case.ticketId;
    expect(ticketTasks(tid).map((t) => t.key)).toEqual(expect.arrayContaining(["disable", "licenses", "assets", "archive"]));
    finish(tid, "disable");
    IT.startWorkTask(sp(), byKey(tid, "licenses").id);
    expect(revoked).toEqual([{ actor: "u-sp1", userId: empId, reason: `Offboarding ${tid}`, ticketId: tid }]);
    expect(byKey(tid, "licenses").meta!.revokedCount).toBe(2);
    IT.completeWorkTask(sp(), byKey(tid, "licenses").id);
    const arch = byKey(tid, "archive");
    IT.startWorkTask(sp(), arch.id);
    expect(() => IT.completeWorkTask(sp(), arch.id, "archived")).toThrow(/wipe|المسح/);
    expect(() => HR.approveWipe(sp(), arch.id, "ok")).toThrow(); // specialist cannot approve
    expect(() => HR.approveWipe(u("u-supmgr"), arch.id, "")).toThrow(); // reason required
    HR.approveWipe(u("u-supmgr"), arch.id, "Laptop to be redeployed");
    IT.completeWorkTask(sp(), arch.id, "archived");
    expect(byKey(tid, "archive").meta!.wipeApproval.approverId).toBe("u-supmgr");
  });

  it("BR-11-04 device not returned keeps the request open until exception approved; then HR notified & user terminated", () => {
    const r0 = HR.handleHrEvent(hire(), "system");
    const empId = r0.case.userId;
    custody[empId] = 1;
    const r = HR.handleHrEvent({ eventId: "EVT-T2", type: "termination", employeeNo: "E-9001", lastDay: "2026-12-31" }, "system");
    const tid = r.case.ticketId;
    finish(tid, "disable");
    finish(tid, "licenses");
    HR.approveWipe(u("u-supmgr"), byKey(tid, "archive").id, "Approved");
    finish(tid, "archive");
    IT.startWorkTask(sp(), byKey(tid, "assets").id);
    expect(() => IT.completeWorkTask(sp(), byKey(tid, "assets").id, "x")).toThrow(/Custody|العهد/);
    expect(HR.getCase(r.case.id)!.status).toBe("open");
    expect(u(empId).status).toBe("active");
    expect(() => HR.approveException(sp(), r.case.id, "lost")).toThrow();
    expect(() => HR.approveException(u("u-supmgr"), r.case.id, "")).toThrow();
    HR.approveException(u("u-supmgr"), r.case.id, "Laptop reported lost – police report attached");
    const c = HR.getCase(r.case.id)!;
    expect(c.status).toBe("completed");
    expect(c.result!.outcome).toBe("completed_with_exception");
    expect(c.result!.openCustody).toBe(1);
    expect(getUser(empId)!.status).toBe("terminated");
    expect(col<Notification>("notifications").some((n) => n.toUserId === "u-hr" && n.event === "hr.offboarding.completed")).toBe(true);
  });

  it("offboarding with custody returned completes without exception", () => {
    const r0 = HR.handleHrEvent(hire(), "system");
    const r = HR.handleHrEvent({ eventId: "EVT-T3", type: "termination", employeeNo: "E-9001", lastDay: "2026-12-31" }, "system");
    const tid = r.case.ticketId;
    for (const k of ["disable", "licenses", "assets"]) finish(tid, k);
    HR.approveWipe(u("u-supmgr"), byKey(tid, "archive").id, "Approved");
    finish(tid, "archive");
    expect(HR.getCase(r.case.id)!.result!.outcome).toBe("completed");
    expect(getUser(r0.case.userId)!.status).toBe("terminated");
    // a second termination event for the same employee does not create a new request
    expect(() => HR.handleHrEvent({ eventId: "EVT-T4", type: "termination", employeeNo: "E-9001", lastDay: "2026-12-31" }, "system")).toThrow();
  });

  it("provisioning profile mapping is admin-editable and validated", () => {
    expect(() => HR.saveProfile(u("u-supmgr"), { order: 1, departmentId: "D-HR", jobPattern: "", profile: "Standard", licenseBundle: ["X"], deviceType: "laptop" })).toThrow();
    const p = HR.saveProfile(u("u-admin"), { order: 1, departmentId: "D-HR", jobPattern: "", profile: "Executive", licenseBundle: ["M365 E5"], deviceType: "tablet" });
    expect(HR.resolveProfile("D-HR", "anything")!.id).toBe(p.id);
    expect(() => HR.saveProfile(u("u-admin"), { order: 1, departmentId: "", jobPattern: "(", profile: "Standard", licenseBundle: [], deviceType: "x" })).toThrow();
  });
});

describe("12 IT tasks & workload", () => {
  it("BR-12-01 recurring template with schedule & checklist creates ONE record per cycle without a request", () => {
    const t = IT.saveRecurringTemplate(u("u-infmgr"), { titleEn: "Daily log review", frequency: "daily", checklist: ["Review SIEM"], teamId: "TEAM-INF", assigneeId: "u-sp3" });
    expect(() => IT.saveRecurringTemplate(u("u-infmgr"), { titleEn: "No checklist", frequency: "weekly", checklist: [] })).toThrow();
    expect(() => IT.saveRecurringTemplate(u("u-emp1"), { titleEn: "x", frequency: "weekly", checklist: ["a"] })).toThrow();
    IT.runRecurring();
    const second = IT.runRecurring();
    const mine = col<Task>("tasks").filter((x) => x.recurringTemplateId === t.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].ticketId).toBeUndefined();
    expect(mine[0].checklist).toHaveLength(1);
    expect(second.created.filter((x) => x.recurringTemplateId === t.id)).toHaveLength(0);
    advanceMinutes(60 * 24);
    IT.runRecurring();
    expect(col<Task>("tasks").filter((x) => x.recurringTemplateId === t.id)).toHaveLength(2);
    // weekly backup check: still one per week
    expect(col<Task>("tasks").filter((x) => x.recurringTemplateId === "RT-BACKUP")).toHaveLength(1);
    IT.setRecurringActive(u("u-infmgr"), t.id, false);
    advanceMinutes(60 * 24);
    IT.runRecurring();
    expect(col<Task>("tasks").filter((x) => x.recurringTemplateId === t.id)).toHaveLength(2);
  });

  it("BR-12-02 specialist logs 45 minutes with evidence; closing is prevented while requirements are incomplete", () => {
    const task = IT.createInternalTask(u("u-infmgr"), { title: "Rack cleanup", teamId: "TEAM-INF", assigneeId: "u-sp3", checklist: ["Label cables"], evidenceRequired: true, appointmentAt: "2026-12-15T07:00:00.000Z" });
    const sp3 = u("u-sp3");
    IT.startWorkTask(sp3, task.id);
    expect(() => IT.completeWorkTask(sp3, task.id, "photo")).toThrow(/effort|الجهد/);
    const w = IT.logWork(sp3, { taskId: task.id, minutes: 45, note: "Cleaned rack", evidence: "photo-123.jpg" });
    expect(w.recordType).toBe("task");
    expect(() => IT.completeWorkTask(sp3, task.id)).toThrow(/checklist|قائمة/);
    IT.completeWorkTask(sp3, task.id, undefined, [true]);
    expect(IT.getTask(task.id)!.status).toBe("Done");
    expect(IT.getTask(task.id)!.evidence).toBe("photo-123.jpg");
  });

  it("dependent tasks and projects: blocked tasks cannot log or start; project cannot close with open tasks", () => {
    const p = IT.createProject(u("u-infmgr"), { title: "DC move", ownerId: "u-infmgr", teamId: "TEAM-INF", startDate: "2026-12-01", endDate: "2027-01-31" });
    const a = IT.createInternalTask(u("u-infmgr"), { title: "Plan", teamId: "TEAM-INF", assigneeId: "u-sp3", projectId: p.id });
    const b = IT.createInternalTask(u("u-infmgr"), { title: "Move", teamId: "TEAM-INF", assigneeId: "u-sp3", projectId: p.id, dependsOn: [a.id] });
    expect(b.status).toBe("Blocked");
    expect(() => IT.logWork(u("u-sp3"), { taskId: b.id, minutes: 10, note: "waiting" })).toThrow(/waiting|الانتظار/);
    expect(() => IT.completeWorkTask(u("u-infmgr"), p.id)).toThrow(/project|المشروع/);
    IT.startWorkTask(u("u-sp3"), a.id);
    IT.logWork(u("u-sp3"), { taskId: a.id, minutes: 20, note: "planned" });
    IT.completeWorkTask(u("u-sp3"), a.id);
    expect(IT.projectProgress(p.id)).toBe(50);
    expect(IT.getTask(b.id)!.status).toBe("Open");
    expect(col("worklogs").at(-1)!.recordType).toBe("project");
  });

  it("BR-12-03 parent request with tasks of 30 + 45 minutes totals 75 with no double counting or waiting time", () => {
    const r = HR.handleHrEvent(hire(), "system");
    const ad = byKey(r.case.ticketId, "ad");
    const hw = byKey(r.case.ticketId, "hardware");
    IT.logWork(sp(), { taskId: ad.id, minutes: 30, startedAt: "2026-12-14T03:00:00.000Z", note: "AD" });
    IT.logWork(sp(), { taskId: hw.id, minutes: 45, startedAt: "2026-12-14T04:00:00.000Z", note: "device" });
    advanceMinutes(600); // waiting time is never counted
    expect(IT.ticketEffort(r.case.ticketId)).toBe(75);
    // invalid entries rejected (flow 24)
    expect(() => IT.logWork(sp(), { taskId: ad.id, minutes: 0, note: "x" })).toThrow();
    expect(() => IT.logWork(sp(), { taskId: ad.id, minutes: -5, note: "x" })).toThrow();
    expect(() => IT.logWork(sp(), { taskId: ad.id, minutes: 30, startedAt: "2026-12-14T03:00:00.000Z", note: "dup" })).toThrow(/Duplicate|مكرر/);
    expect(() => IT.logWork(sp(), { taskId: hw.id, minutes: 30, startedAt: "2026-12-14T03:10:00.000Z", note: "overlap" })).toThrow(/overlap|يتداخل/);
    expect(IT.ticketEffort(r.case.ticketId)).toBe(75);
    const rep = IT.workloadReport(u("u-supmgr"), { userId: "u-sp1" });
    expect(rep.total).toBe(75);
    expect(rep.byType.ticket).toBe(75);
    expect(rep.rows[0].ticket).toBe(75);
    expect(IT.workloadReport(u("u-supmgr"), { recordType: "project", userId: "u-sp1" }).total).toBe(0);
    expect(IT.workloadReport(u("u-supmgr"), { teamId: "TEAM-SUP", from: "2026-12-14", to: "2026-12-14" }).total).toBe(75);
    // a specialist only sees their own effort
    expect(IT.workloadReport(u("u-sp3")).total).toBe(0);
  });

  it("demo data: Faisal hire processed with onboarding tasks and 30 + 45 minutes of work", async () => {
    const { seedDemo } = await import("@/lib/seed/demo");
    seedDemo();
    const ev = HR.hrEvents().find((e) => e.eventId === "HR-EVT-1001")!;
    expect(ev.status).toBe("processed");
    expect(IT.ticketEffort(ev.ticketId!)).toBe(75);
    expect(col<Task>("tasks").some((t) => t.kind === "internal")).toBe(true);
  });
});

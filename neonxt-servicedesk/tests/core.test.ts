/**
 * Acceptance tests – BRD §19, modules 01–05 (portal, requests, catalog, approvals, SLA).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb, find } from "@/lib/db";
import "@/lib/boot";
import { setNow, advanceMinutes } from "@/lib/clock";
import { getUser } from "@/lib/directory";
import * as T from "@/lib/modules/tickets";
import { approvalRuns, decide, addDelegation, pendingFor } from "@/lib/modules/approvals";
import { ensureDraft, updateDraft, publishDraft, getVersion } from "@/lib/modules/catalog";
import { saveAutomationRule, setRuleEnabled, testRule } from "@/lib/modules/automation";
import { completeTask, startTask, ticketTasks } from "@/lib/modules/tasks";
import { businessMinutes } from "@/lib/modules/sla";
import { col } from "@/lib/db";

const u = (id: string) => getUser(id)!;

beforeEach(() => {
  setNow("2026-12-14T06:00:00.000Z"); // Monday 09:00 KSA
  resetDb();
});

describe("01 Employee portal", () => {
  it("BR-01-01 reporting a network incident creates a unique incident", () => {
    const a = T.createTicket(u("u-emp1"), { templateId: "support-network", form: { branch: "Riyadh", service: "Internet", impact: "Low", urgency: "Low", symptoms: "slow" } });
    const b = T.createTicket(u("u-emp1"), { templateId: "support-network", form: { branch: "Riyadh", service: "Internet", impact: "Low", urgency: "Low", symptoms: "slow" } });
    expect(a.id).toMatch(/^INC-/);
    expect(a.id).not.toBe(b.id);
    expect(a.status).toBe("New");
  });
  it("BR-01-02 HR fields are read-only and come from the HR profile", () => {
    const t = T.createTicket(u("u-emp3"), { templateId: "hw-monitor", form: { empName: "HACKED", quantity: 1, size: "24\"", type: "Standard", reason: "x" } });
    expect(t.formData.empName).toBe("Sara Alqarni");
    expect(t.formData.empNo).toBe(u("u-emp3").employeeNo);
  });
  it("rejects values that do not depend on the selected parent and hidden fields are dropped", () => {
    expect(() => T.createTicket(u("u-emp1"), { templateId: "hw-laptop", form: { deviceType: "MacBook", spec: "i7 / 32GB / 1TB", reason: "x" } })).toThrow();
    const t = T.createTicket(u("u-emp1"), { templateId: "network-firewall", form: { source: "10.0.0.1", destination: "10.0.0.0/24", protocol: "ICMP", ports: "443", window: "2027-01-01T10:00", reason: "x" } });
    expect(t.formData.ports).toBeUndefined();
  });
  it("BR-01-03 reopen within policy returns to In Progress; outside policy is rejected", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Software", affectedService: "Excel", impact: "Low", urgency: "Low", description: "crash" } });
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    T.transition(u("u-sp1"), t.id, "InProgress");
    t.incident!.restoredAt = new Date().toISOString();
    T.transition(u("u-sp1"), t.id, "Resolved", { resolution: "Reinstalled" });
    T.reopen(u("u-emp1"), t.id, "Still crashing");
    expect(T.getTicket(t.id)!.status).toBe("InProgress");
    expect(T.getTicket(t.id)!.resolutionHistory[0].reopenReason).toBe("Still crashing");
    T.transition(u("u-sp1"), t.id, "Resolved", { resolution: "Patched" });
    advanceMinutes(60 * 24 * 10);
    expect(() => T.reopen(u("u-emp1"), t.id, "again")).toThrow(/policy|السياسة/);
  });
});

describe("02 Requests management", () => {
  it("BR-02-01 manager assigns within team; specialist re-assignment is refused", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    expect(T.getTicket(t.id)!.assigneeId).toBe("u-sp1");
    expect(() => T.assign(u("u-sp1"), t.id, "u-sp2")).toThrow();
    expect(T.getTicket(t.id)!.assigneeId).toBe("u-sp1");
    expect(() => T.assign(u("u-supmgr"), t.id, "u-sp3")).toThrow(); // not in team
  });
  it("BR-02-03 escalation keeps the owner and internal notes are hidden from the requester", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    expect(() => T.escalate(u("u-sp1"), t.id, "")).toThrow();
    T.escalate(u("u-sp1"), t.id, "Needs vendor");
    expect(T.getTicket(t.id)!.assigneeId).toBe("u-sp1");
    expect(T.visibleComments(u("u-emp1"), t.id).some((c) => c.visibility === "internal")).toBe(false);
    expect(T.visibleComments(u("u-sp1"), t.id).some((c) => c.visibility === "internal")).toBe(true);
  });
  it("BR-02-04 assigning a closed ticket is refused and concurrent edits are detected", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    const v = t.version;
    T.assign(u("u-supmgr"), t.id, "u-sp1", v);
    expect(() => T.assign(u("u-supmgr"), t.id, "u-sp2", v)).toThrow(/another user|مستخدم آخر/);
    T.transition(u("u-supmgr"), t.id, "Cancelled", { reason: "duplicate" });
    expect(() => T.assign(u("u-supmgr"), t.id, "u-sp2")).toThrow();
    const denied = col<any>("audit").filter((a) => a.entityId === t.id && a.result === "denied");
    expect(denied.length).toBeGreaterThan(0);
  });
  it("cannot resolve while fulfillment tasks are open", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "maintenance-preventive", form: { assetType: "Printer", asset: "P1", location: "RUH", schedule: "2027-01-01", checklistType: "Printer cleaning" } });
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    T.transition(u("u-sp1"), t.id, "InProgress");
    expect(() => T.transition(u("u-sp1"), t.id, "Resolved", { resolution: "done" })).toThrow();
    const task = ticketTasks(t.id)[0];
    startTask(u("u-sp1"), task.id);
    expect(() => completeTask(u("u-sp1"), task.id, "")).toThrow(); // checklist + evidence
    completeTask(u("u-sp1"), task.id, "photos attached", [true, true, true]);
    T.transition(u("u-sp1"), t.id, "Resolved", { resolution: "done" });
    expect(T.getTicket(t.id)!.status).toBe("Resolved");
  });
});

describe("03 Service catalog", () => {
  it("BR-03-03 new version applies to new requests only", () => {
    const old = T.createTicket(u("u-emp3"), { templateId: "hw-monitor", form: { quantity: 1, size: "24\"", type: "Standard", reason: "x" } });
    const d = ensureDraft(u("u-admin"), "SVC-12");
    updateDraft(u("u-admin"), d.id, { fields: [...d.fields, { key: "deskLocation", labelAr: "الموقع", labelEn: "Desk location", type: "text", required: true }] });
    publishDraft(u("u-admin"), d.id);
    expect(() => T.createTicket(u("u-emp3"), { templateId: "hw-monitor", form: { quantity: 1, size: "24\"", type: "Standard", reason: "x" } })).toThrow();
    const n = T.createTicket(u("u-emp3"), { templateId: "hw-monitor", form: { quantity: 1, size: "24\"", type: "Standard", reason: "x", deskLocation: "B2" } });
    expect(n.templateVersion).toBe(2);
    expect(T.getTicket(old.id)!.templateVersion).toBe(1);
    expect(getVersion("SVC-12", 1)!.status).toBe("retired");
  });
  it("refuses to publish an invalid draft", () => {
    const d = ensureDraft(u("u-admin"), "SVC-12");
    updateDraft(u("u-admin"), d.id, { fields: [{ key: "x", labelAr: "x", labelEn: "x", type: "select", options: [] }] });
    expect(() => publishDraft(u("u-admin"), d.id)).toThrow();
  });
});

describe("04 Workflow & approvals", () => {
  it("BR-04-01 production VPN uses a different path than test", () => {
    const p = T.createTicket(u("u-emp1"), { templateId: "access-vpn-new", form: { beneficiary: "u-emp1", profile: "Standard", environment: "Production", targetSystem: "ERP", start: "2027-01-01", expiry: "2027-02-01", justification: "x" } });
    const t = T.createTicket(u("u-emp1"), { templateId: "access-vpn-new", form: { beneficiary: "u-emp1", profile: "Standard", environment: "Test", start: "2027-01-01", expiry: "2027-02-01", justification: "x" } });
    expect(find<any>("approvalRuns", p.approvalRunId!)!.ruleSnapshot.stages.length).toBe(3);
    expect(find<any>("approvalRuns", t.approvalRunId!)!.ruleSnapshot.stages.length).toBe(2);
  });
  it("BR-04-02 sequential then parallel approval with temporary delegation", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "access-system-account", form: { employee: "u-emp1", system: "ERP", accessLevel: "Admin", adminJustification: "month end", reason: "x" } });
    const run = approvalRuns().find((r) => r.ticketId === t.id)!;
    decide(u("u-linemgr"), run.id, "approved");
    expect(run.stageIndex).toBe(1);
    expect(run.stageApprovers.sort()).toEqual(["u-cyber", "u-owner"]);
    addDelegation(u("u-owner"), { fromUserId: "u-owner", toUserId: "u-ceo", start: "2026-12-01T00:00:00Z", end: "2026-12-31T00:00:00Z", reason: "leave" });
    expect(pendingFor(u("u-ceo")).length).toBe(1);
    decide(u("u-ceo"), run.id, "approved");
    expect(T.getTicket(t.id)!.approvalState).toBe("pending");
    decide(u("u-cyber"), run.id, "approved");
    expect(T.getTicket(t.id)!.approvalState).toBe("approved");
    expect(ticketTasks(t.id).length).toBe(1);
  });
  it("BR-04-03 rejection needs a reason, notifies, and creates no tasks", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "access-ip-whitelist", form: { sourceIp: "10.1.1.0/24", target: "srv", environment: "Test", port: 443, purpose: "x", expiry: "2027-01-01" } });
    const run = approvalRuns().find((r) => r.ticketId === t.id)!;
    expect(() => decide(u("u-itmgr"), run.id, "rejected", "")).toThrow();
    decide(u("u-itmgr"), run.id, "rejected", "Not justified");
    expect(T.getTicket(t.id)!.status).toBe("Rejected");
    expect(ticketTasks(t.id).length).toBe(0);
    expect(col<any>("notifications").some((n) => n.toUserId === "u-emp1" && n.event === "approval.rejected")).toBe(true);
  });
  it("work cannot start before approval", () => {
    const t = T.createTicket(u("u-emp3"), { templateId: "hw-monitor", form: { quantity: 1, size: "24\"", type: "Standard", reason: "x" } });
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    expect(() => T.transition(u("u-sp1"), t.id, "InProgress")).toThrow();
  });
});

describe("05 SLA & automation", () => {
  it("BR-05-01 response clock stops on first human reply; resolution continues", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Email", affectedService: "Mail", impact: "Medium", urgency: "Medium", description: "x" } });
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    advanceMinutes(30);
    T.addComment(u("u-sp1"), t.id, "Looking", "public");
    const s = T.getTicket(t.id)!.sla!;
    expect(s.respondedAt).toBeDefined();
    expect(Math.round(s.responseElapsedMin)).toBe(30);
    expect(s.stoppedAt).toBeUndefined();
  });
  it("BR-05-02 High × High = Critical; manager override needs reason", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Software", affectedService: "All", impact: "High", urgency: "High", description: "x" } });
    expect(t.priority).toBe("Critical");
    expect(() => T.overridePriority(u("u-supmgr"), t.id, "High", "")).toThrow();
    T.overridePriority(u("u-supmgr"), t.id, "High", "Workaround available");
    expect(T.getTicket(t.id)!.priority).toBe("High");
  });
  it("BR-05-03 notify at 75% and 100%; reassignment does not reset the clock; pending pauses", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Software", affectedService: "All", impact: "High", urgency: "High", description: "x" } }); // Critical 240 min 24x7
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    advanceMinutes(185);
    T.assign(u("u-supmgr"), t.id, "u-sp2");
    const s = T.getTicket(t.id)!.sla!;
    expect(s.warned75).toBe(true);
    expect(Math.round(s.resolutionElapsedMin)).toBe(185);
    T.transition(u("u-sp2"), t.id, "InProgress");
    T.transition(u("u-sp2"), t.id, "Pending", { reason: "Waiting user" });
    advanceMinutes(500);
    T.transition(u("u-sp2"), t.id, "InProgress");
    expect(Math.round(T.getTicket(t.id)!.sla!.resolutionElapsedMin)).toBe(185);
    advanceMinutes(60);
    T.addComment(u("u-sp2"), t.id, "update", "public");
    expect(T.getTicket(t.id)!.sla!.breached).toBe(true);
  });
  it("business minutes respect working days/hours", () => {
    // Thu 16:00 KSA -> Sun 09:00 KSA = 60 (Thu) + 60 (Sun) business minutes
    expect(businessMinutes("2026-12-17T13:00:00.000Z", "2026-12-20T06:00:00.000Z")).toBe(120);
  });
  it("BR-05-04 routing rule applies to the configured team; untested rules cannot be enabled", () => {
    const t = T.createTicket(u("u-emp2"), { templateId: "support-network", form: { branch: "Jeddah", service: "Internet", impact: "Low", urgency: "Low", symptoms: "x" } });
    expect(t.teamId).toBe("TEAM-INF");
    const r = saveAutomationRule(u("u-admin"), { nameAr: "س", nameEn: "x", order: 99, trigger: "created", conditionMode: "and", conditions: [{ field: "priority", op: "eq", value: "Low" }], actions: [{ type: "add_tag", value: "low" }], stopProcessing: false });
    expect(() => setRuleEnabled(u("u-admin"), r.id, true)).toThrow();
    const res = testRule(u("u-admin"), r.id, t.id);
    expect(res.matched).toBe(true);
    setRuleEnabled(u("u-admin"), r.id, true);
  });
});

describe("16 RBAC basics", () => {
  it("auditor cannot mutate", () => {
    expect(() => T.createTicket(u("u-audit"), { templateId: "hw-monitor", form: {} })).toThrow();
  });
});

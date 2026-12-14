/**
 * Acceptance tests – BRD §19, modules 06 (incidents), 07 (problems & knowledge), 08 (IT change), 10 (CMDB & monitoring).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb, col } from "@/lib/db";
import "@/lib/boot";
import { setNow, advanceMinutes, addMinutes, nowIso } from "@/lib/clock";
import { getUser } from "@/lib/directory";
import { query } from "@/lib/registry";
import * as T from "@/lib/modules/tickets";
import * as I from "@/lib/modules/incidents";
import * as P from "@/lib/modules/problems";
import * as K from "@/lib/modules/knowledge";
import * as C from "@/lib/modules/changes";
import * as M from "@/lib/modules/cmdb";
import { approvalRuns, decide } from "@/lib/modules/approvals";
import { completeTask, startTask, ticketTasks } from "@/lib/modules/tasks";
import { seedDemo } from "@/lib/seed/demo";

const u = (id: string) => getUser(id)!;
const ci = (ext: string) => M.cis().find((c) => c.externalId === ext)!.id;
const local = (min: number) => addMinutes(nowIso(), min).slice(0, 16);

beforeEach(() => {
  setNow("2026-12-14T06:00:00.000Z");
  resetDb();
});

function workIncident(id: string) {
  expect(T.getTicket(id)!.teamId).toBe("TEAM-SUP");
  T.assign(u("u-supmgr"), id, "u-sp1");
  T.transition(u("u-sp1"), id, "InProgress");
}

describe("06 Incidents", () => {
  it("BR-06-01 VPN outage records detection, affected service and restoration separately from closing", () => {
    const inc = I.createIncident(u("u-emp1"), { subject: "VPN down", description: "no VPN", category: "Access", impact: "High", urgency: "High", ciIds: [ci("svc-vpn")], detectedAt: "2026-12-14T05:30:00.000Z" });
    expect(inc.kind).toBe("incident");
    expect(inc.id).toMatch(/^INC-/);
    workIncident(inc.id);
    expect(() => T.transition(u("u-sp1"), inc.id, "Resolved", { resolution: "x" })).toThrow();
    advanceMinutes(45);
    I.recordRestoration(u("u-sp1"), inc.id);
    const t = T.getTicket(inc.id)!;
    expect(t.incident!.restoredAt).toBe("2026-12-14T06:45:00.000Z");
    expect(t.sla!.stoppedAt).toBeTruthy();
    expect(I.mttrMinutes(t)).toBe(75);
    T.transition(u("u-sp1"), inc.id, "Resolved", { resolution: "Rebooted VPN gateway" });
    advanceMinutes(60);
    T.confirmResolution(u("u-emp1"), inc.id);
    const closed = T.getTicket(inc.id)!;
    expect(closed.closedAt).not.toBe(closed.incident!.restoredAt);
    expect(closed.incident!.affectedCiIds).toEqual([ci("svc-vpn")]);
    expect(() => I.recordRestoration(u("u-sp1"), inc.id)).toThrow();
  });

  it("BR-06-02 major incident: lead, services, child, stakeholder updates; closure blocked until PIR", () => {
    const m = I.createIncident(u("u-emp1"), { subject: "Claims outage", description: "down", impact: "High", urgency: "High" });
    const c = I.createIncident(u("u-emp2"), { subject: "Claims slow", description: "slow", impact: "Low", urgency: "Low" });
    workIncident(m.id);
    expect(() => I.declareMajor(u("u-sp1"), m.id, { leadId: "u-sp1", reason: "x" })).toThrow(); // specialist cannot declare
    I.declareMajor(u("u-itmgr"), m.id, { leadId: "u-sp1", ciIds: [ci("svc-claims")], reason: "All claims users affected" });
    expect(T.getTicket(m.id)!.priority).toBe("Critical");
    I.linkChild(u("u-itmgr"), m.id, c.id);
    expect(I.childIncidents(m.id).map((x) => x.id)).toEqual([c.id]);
    I.stakeholderUpdate(u("u-sp1"), m.id, "Failover in progress");
    expect(col<any>("notifications").some((n) => n.event === "incident.major.update" && n.toUserId === "u-emp2")).toBe(true);
    expect(() => I.completePir(u("u-sp1"), m.id, { summary: "s", rootCause: "r", actions: "a" })).toThrow(); // not restored
    I.recordRestoration(u("u-sp1"), m.id);
    expect(T.getTicket(c.id)!.incident!.restoredAt).toBeTruthy(); // propagated
    T.transition(u("u-sp1"), m.id, "Resolved", { resolution: "Failover" });
    expect(() => T.transition(u("u-supmgr"), m.id, "Closed")).toThrow(/PIR|post-incident|المراجعة/);
    expect(() => T.confirmResolution(u("u-emp1"), m.id)).toThrow();
    I.completePir(u("u-sp1"), m.id, { summary: "Storage failure", rootCause: "Controller firmware", actions: "Upgrade" });
    // children must be resolved too
    expect(() => T.confirmResolution(u("u-emp1"), m.id)).toThrow(/child|فرعية/);
    workIncident(c.id);
    T.transition(u("u-sp1"), c.id, "Resolved", { resolution: "Fixed by major" });
    T.confirmResolution(u("u-emp1"), m.id);
    expect(T.getTicket(m.id)!.status).toBe("Closed");
  });

  it("BR-06-03 links to problem/change/KB do not close them; closing an incident leaves the problem open", () => {
    const inc = I.createIncident(u("u-emp1"), { subject: "Email down", description: "x" });
    const p = P.createProblem(u("u-sp3"), { title: "Email outages", description: "" });
    I.linkIncident(u("u-sp1"), inc.id, "problem", p.id);
    P.linkIncident(u("u-sp3"), p.id, inc.id);
    workIncident(inc.id);
    I.recordRestoration(u("u-sp1"), inc.id);
    T.transition(u("u-sp1"), inc.id, "Resolved", { resolution: "Restarted service" });
    T.confirmResolution(u("u-emp1"), inc.id);
    expect(T.getTicket(inc.id)!.status).toBe("Closed");
    expect(P.getProblem(p.id)!.status).toBe("Open");
    expect(T.getTicket(inc.id)!.links).toContainEqual({ type: "problem", id: p.id });
  });
});

describe("07 Problems & knowledge", () => {
  it("BR-07-01 repeated network outages linked to one problem with root cause and workaround", () => {
    const a = I.createIncident(u("u-emp1"), { subject: "Net down 1", description: "x", category: "Network", ciIds: [ci("sw-core-jed")] });
    const b = I.createIncident(u("u-emp2"), { subject: "Net down 2", description: "x", category: "Network" });
    const p = P.createProblem(u("u-sp3"), { title: "Recurring outages", description: "", incidentIds: [a.id, b.id] });
    expect(() => P.updateAnalysis(u("u-sp3"), p.id, { knownError: true })).toThrow(); // needs workaround
    P.updateAnalysis(u("u-sp3"), p.id, { rootCause: "Switch firmware", workaround: "Reboot switch", knownError: true });
    const got = P.getProblem(p.id)!;
    expect(got.incidentIds).toEqual([a.id, b.id]);
    expect(got.status).toBe("KnownError");
    expect(got.ciIds).toContain(ci("sw-core-jed"));
    expect(T.getTicket(a.id)!.links).toContainEqual({ type: "problem", id: p.id });
    expect(() => P.createProblem(u("u-emp1"), { title: "x", description: "" })).toThrow();
  });

  it("BR-07-02 problem cannot close before corrective actions are done and fix effectiveness verified", () => {
    const p = P.createProblem(u("u-sp3"), { title: "Recurring outages", description: "" });
    expect(() => P.addCorrectiveAction(u("u-sp3"), p.id, { title: "Upgrade", assigneeId: "u-sp3", dueAt: "" })).toThrow();
    const task = P.addCorrectiveAction(u("u-sp3"), p.id, { title: "Upgrade firmware", assigneeId: "u-sp3", dueAt: "2026-12-20" });
    expect(task.kind).toBe("corrective");
    expect(task.problemId).toBe(p.id);
    P.updateAnalysis(u("u-sp3"), p.id, { rootCause: "Firmware", workaround: "Reboot", permanentFix: "Upgrade firmware" });
    expect(() => P.closeProblem(u("u-sp3"), p.id, "done")).toThrow(/verified|التحقق/);
    expect(() => P.startVerification(u("u-sp3"), p.id)).toThrow(); // open action
    startTask(u("u-sp3"), task.id);
    completeTask(u("u-sp3"), task.id, "Upgraded to 9.1.4");
    P.startVerification(u("u-sp3"), p.id);
    P.verifyFix(u("u-sp3"), p.id, false, "Outage recurred");
    expect(P.getProblem(p.id)!.status).toBe("Investigating"); // back to RCA
    expect(() => P.closeProblem(u("u-sp3"), p.id, "done")).toThrow();
    P.startVerification(u("u-sp3"), p.id);
    P.verifyFix(u("u-sp3"), p.id, true, "No outage for 30 days");
    P.closeProblem(u("u-sp3"), p.id, "Fixed");
    expect(P.getProblem(p.id)!.status).toBe("Closed");
  });

  it("BR-07-03 draft → review → publish to audience → linked to tickets; employees see only their audience", () => {
    const a = K.createArticle(u("u-sp1"), { title: "Reset VPN token", body: "Steps…", tags: ["vpn"], audience: "it" });
    expect(K.canRead(u("u-emp1"), a)).toBe(false);
    expect(() => K.publishArticle(u("u-supmgr"), a.id, "it")).toThrow(); // not reviewed
    K.submitForReview(u("u-sp1"), a.id);
    expect(() => K.reviewArticle(u("u-sp1"), a.id, "approve", "")).toThrow(); // author / perm
    K.reviewArticle(u("u-supmgr"), a.id, "approve", "ok");
    K.publishArticle(u("u-supmgr"), a.id, "it");
    expect(K.canRead(u("u-sp2"), a)).toBe(true);
    expect(K.canRead(u("u-emp1"), a)).toBe(false); // IT-only
    expect(K.search(u("u-sp2"), "vpn token").map((x) => x.id)).toContain(a.id);
    const inc = I.createIncident(u("u-emp1"), { subject: "VPN token", description: "x" });
    T.assign(u("u-supmgr"), inc.id, "u-sp1");
    K.linkToTicket(u("u-sp1"), a.id, inc.id);
    expect(K.getArticle(a.id)!.linkedTicketIds).toContain(inc.id);
    expect(T.getTicket(inc.id)!.links).toContainEqual({ type: "kb", id: a.id });
    const pub = K.createArticle(u("u-sp1"), { title: "Printer jam", body: "Open tray", audience: "all" });
    K.submitForReview(u("u-sp1"), pub.id);
    K.reviewArticle(u("u-itmgr"), pub.id, "approve", "ok");
    K.publishArticle(u("u-itmgr"), pub.id, "all");
    expect(K.visibleArticles(u("u-emp1")).map((x) => x.id)).toEqual(expect.arrayContaining([pub.id]));
    expect(K.visibleArticles(u("u-emp1")).every((x) => x.status === "published" && x.audience === "all")).toBe(true);
    K.archiveArticle(u("u-itmgr"), pub.id, "obsolete");
    expect(K.canRead(u("u-emp1"), K.getArticle(pub.id)!)).toBe(false);
  });
});

function fwForm(extra: Record<string, any> = {}) {
  return {
    firewall: "FW-RUH-01", environment: "Production", source: "10.20.0.0/24", destination: "10.50.1.10", protocol: "TCP", port: "443", purpose: "payment gw",
    impact: "Medium", windowStart: local(2 * 1440), windowEnd: local(2 * 1440 + 120), rollbackPlan: "remove rule", ...extra,
  };
}
function approveAll(ticketId: string) {
  for (let i = 0; i < 5; i++) {
    const run = approvalRuns().find((r) => r.ticketId === ticketId && r.status === "pending");
    if (!run) return;
    decide(u(run.stageApprovers[0]), run.id, "approved");
  }
}

describe("08 IT change management", () => {
  it("seeds the 8 page-18 change templates as published change types", () => {
    const keys = C.changeTypes().map((t) => t.key);
    for (const k of ["firewall", "vpn-policy", "dns-ssl", "network-vlan", "server-cloud", "ad-gpo", "backup-dr", "device-config"]) expect(keys).toContain(k);
    expect(C.requestableTypes(u("u-emp1"))).toEqual([]);
    expect(C.requestableTypes(u("u-sp3")).length).toBeGreaterThanOrEqual(8);
  });

  it("Firewall example: port appears for TCP/UDP; employees cannot request; closing needs execution result", () => {
    const icmp = C.submitChange(u("u-sp3"), "firewall", fwForm({ protocol: "ICMP", port: "443" }));
    expect(icmp.formData.port).toBeUndefined();
    expect(() => C.submitChange(u("u-sp3"), "firewall", fwForm({ port: "" }))).toThrow(); // TCP → port required
    expect(() => C.submitChange(u("u-emp1"), "firewall", fwForm())).toThrow();
    const t = C.submitChange(u("u-sp3"), "firewall", fwForm());
    expect(t.change!.ruleId).toBe(C.getChangeType("firewall")!.id);
    expect(t.change!.stage).toBe("Approval");
    expect(t.approvalState).toBe("pending");
    const run = approvalRuns().find((r) => r.ticketId === t.id)!;
    expect(run.ruleSnapshot.stages.map((s) => s.nameEn)).toEqual(["IT Manager", "Cyber Security"]);
    T.assign(u("u-infmgr"), t.id, "u-sp3");
    expect(() => C.startExecution(u("u-sp3"), t.id)).toThrow(/approval|الموافقات/);
    approveAll(t.id);
    expect(T.getTicket(t.id)!.change!.stage).toBe("Scheduled");
    expect(() => C.startExecution(u("u-sp3"), t.id)).toThrow(/window|النافذة/); // before window
    advanceMinutes(2 * 1440 + 10);
    C.startExecution(u("u-sp3"), t.id);
    expect(T.getTicket(t.id)!.status).toBe("InProgress");
    for (const k of ticketTasks(t.id)) { if (k.status === "Open") startTask(u("u-sp3"), k.id); }
    for (const k of ["backup", "execute", "verify"]) {
      const task = ticketTasks(t.id).find((x) => x.key === k)!;
      if (task.status === "Open") startTask(u("u-sp3"), task.id);
      completeTask(u("u-sp3"), task.id, "done", task.checklist.map(() => true));
    }
    expect(() => T.transition(u("u-sp3"), t.id, "Resolved", { resolution: "done" })).toThrow(/execution|التنفيذ/i);
    C.recordExecution(u("u-sp3"), t.id, "Rule 4021 added");
    expect(() => C.recordTest(u("u-sp3"), t.id, { passed: true })).toThrow(); // evidence
    C.recordTest(u("u-sp3"), t.id, { passed: true, evidence: "telnet 443 OK, screenshot" });
    T.transition(u("u-sp3"), t.id, "Resolved", { resolution: "Implemented" });
    expect(T.getTicket(t.id)!.status).toBe("Resolved");
  });

  it("failed test requires rollback and PIR before closure", () => {
    const t = C.submitChange(u("u-sp3"), "firewall", fwForm());
    T.assign(u("u-infmgr"), t.id, "u-sp3");
    approveAll(t.id);
    advanceMinutes(2 * 1440 + 10);
    C.startExecution(u("u-sp3"), t.id);
    C.recordExecution(u("u-sp3"), t.id, "applied");
    expect(() => C.recordTest(u("u-sp3"), t.id, { passed: false })).toThrow();
    C.recordTest(u("u-sp3"), t.id, { passed: false, failureReason: "App lost connectivity" });
    expect(C.closureGaps(T.getTicket(t.id)!).length).toBeGreaterThan(0);
    C.recordRollback(u("u-sp3"), t.id, "Policy restored from backup");
    expect(C.closureGaps(T.getTicket(t.id)!).map((g) => g.en)).toContain("Post-implementation review required");
    C.recordPir(u("u-sp3"), t.id, "Missing NAT rule; replan");
    expect(C.closureGaps(T.getTicket(t.id)!)).toEqual([]);
  });

  it("BR-08-01/03 manager creates a new change type, tests and publishes it; new requests use it, existing keep their version", () => {
    const mgr = u("u-itmgr");
    expect(() => C.createChangeType(u("u-sp3"), { key: "wifi-ssid", nameAr: "شبكة لاسلكية", nameEn: "WiFi SSID change" })).toThrow();
    const type = C.createChangeType(mgr, { key: "wifi-ssid", nameAr: "تغيير شبكة لاسلكية", nameEn: "WiFi SSID change" });
    expect(C.requestableTypes(u("u-sp3")).some((x) => x.id === type.id)).toBe(false);
    C.updateTypeDraft(mgr, type.id, { stages: [] });
    expect(() => C.publishType(mgr, type.id)).toThrow(/approval stage|incomplete/); // invalid path
    const d = C.updateTypeDraft(mgr, type.id, {
      stages: [{ nameAr: "مدير تقنية المعلومات", nameEn: "IT Manager", mode: "all", approvers: [{ type: "group", value: "it_manager" }], deadlineHours: 24 }],
      fields: [...C.draftOf(type.id).body.fields, { key: "ssid", labelAr: "SSID", labelEn: "SSID", type: "text", required: true }],
    });
    expect(() => C.publishType(mgr, type.id)).toThrow(/test/); // not previewed
    const res = C.testType(mgr, type.id, { environment: "Production", impact: "Low", windowStart: local(3000), windowEnd: local(3100), rollbackPlan: "revert", details: "x", ssid: "BCARE" });
    expect(res.formErrors).toEqual([]);
    expect(res.approvers[0].names).toContain("Abdulrahman Alharbi");
    C.publishType(mgr, type.id);
    expect(C.requestableTypes(u("u-sp3")).some((x) => x.id === type.id)).toBe(true);
    const form = { environment: "Production", impact: "Low", windowStart: local(3000), windowEnd: local(3100), rollbackPlan: "revert", details: "x", ssid: "BCARE" };
    const t1 = C.submitChange(u("u-sp3"), type.key, form);
    expect(t1.change!.ruleVersion).toBe(1);
    expect(t1.approvalState).toBe("pending");
    expect(d.version).toBe(1);
    // v2 adds a Cyber stage
    const b = C.ensureTypeDraft(mgr, type.id).body;
    C.updateTypeDraft(mgr, type.id, { stages: [...b.stages, { nameAr: "الأمن", nameEn: "Cyber Security", mode: "all", approvers: [{ type: "group", value: "cyber_security" }], deadlineHours: 24 }] });
    C.testType(mgr, type.id, form);
    C.publishType(mgr, type.id);
    const t2 = C.submitChange(u("u-sp3"), type.key, form);
    expect(t2.change!.ruleVersion).toBe(2);
    expect(approvalRuns().find((r) => r.ticketId === t2.id)!.ruleSnapshot.stages.length).toBe(2);
    expect(approvalRuns().find((r) => r.ticketId === t1.id)!.ruleSnapshot.stages.length).toBe(1);
    expect(T.getTicket(t1.id)!.change!.ruleVersion).toBe(1);
    expect(C.getChangeType(type.id)!.history.map((h) => h.action)).toEqual(expect.arrayContaining(["created", "tested", "published"]));
    C.setTypeEnabled(mgr, type.id, false, "retire");
    expect(() => C.submitChange(u("u-sp3"), type.key, form)).toThrow();
  });

  it("BR-08-02 conditional path: high-sensitivity GPO takes the cyber path (priority); Standard is pre-approved", () => {
    const base = { ou: "OU=Users", policy: "Password", scope: "User", setting: "len 14", testGroup: "IT-Pilot", impact: "Medium", windowStart: local(2000), windowEnd: local(2100), rollbackPlan: "unlink GPO" };
    const low = C.submitChange(u("u-sp4"), "ad-gpo", { ...base, sensitivity: "Low" });
    const high = C.submitChange(u("u-sp4"), "ad-gpo", { ...base, sensitivity: "High" });
    expect(C.getChangeType(low.change!.ruleId)!.key).toBe("ad-gpo");
    expect(C.getChangeType(high.change!.ruleId)!.key).toBe("ad-gpo-sensitive");
    expect(approvalRuns().find((r) => r.ticketId === high.id)!.ruleSnapshot.stages.length).toBe(2);
    expect(() => C.submitChange(u("u-sp4"), "ad-gpo", { ...base, sensitivity: "Low", windowStart: local(60), windowEnd: local(120) })).toThrow(/24h|24 ساعة/);
    const std = C.submitChange(u("u-sp1"), "device-config", { asset: "LAP-1", location: "Riyadh", deviceType: "Laptop", checklist: "x", impact: "Low" });
    expect(std.change!.classification).toBe("Standard");
    expect(std.approvalState).toBe("approved");
    expect(ticketTasks(std.id).length).toBe(1);
  });

  it("Flow 16: no matching rule or unresolved conflict stops execution for manager review; emergency still needs approval", () => {
    const mgr = u("u-itmgr");
    const g = C.getChangeType("general")!;
    C.setTypeEnabled(mgr, g.id, false, "test");
    const form = { ci: "EXCH-01", environment: "Production", changeType: "Normal", impact: "Low", windowStart: local(3000), windowEnd: local(3100), rollbackPlan: "x", details: "x" };
    const t = C.submitChange(u("u-sp4"), "it-config-change", form);
    expect(t.change!.stage).toBe("ManagerReview");
    expect(t.approvalState).toBe("no_rule");
    T.assign(u("u-infmgr"), t.id, "u-sp4");
    expect(() => T.transition(u("u-sp4"), t.id, "InProgress")).toThrow();
    C.setTypeEnabled(mgr, g.id, true, "back");
    C.managerReview(mgr, t.id, "assign", { typeId: g.id, reason: "Fits general path" });
    expect(T.getTicket(t.id)!.approvalState).toBe("pending");
    const em = C.submitChange(u("u-sp4"), "it-config-change", { ...form, changeType: "Emergency", windowStart: local(10), windowEnd: local(120) });
    expect(em.change!.classification).toBe("Emergency");
    expect(em.approvalState).toBe("pending");
    T.assign(u("u-infmgr"), em.id, "u-sp4");
    expect(() => C.startExecution(u("u-sp4"), em.id)).toThrow();
    approveAll(em.id);
    C.startExecution(u("u-sp4"), em.id); // emergency: window lead not enforced
    expect(T.getTicket(em.id)!.change!.stage).toBe("Executing");
  });
});

describe("10 CMDB & monitoring", () => {
  it("BR-10-01 service linked to application, server and database appears in the map; external id is unique", () => {
    const tree = M.dependencyTree(ci("svc-claims"));
    const flat = (ns: M.MapNode[]): string[] => ns.flatMap((n) => [n.ci.externalId!, ...flat(n.children)]);
    expect(flat(tree)).toEqual(expect.arrayContaining(["app-claims", "srv-claims-app01", "db-claims", "srv-claims-db01"]));
    const before = M.cis().length;
    const r = M.upsertCi(u("u-sp3"), { externalId: "srv-claims-app01", name: "CLM-APP-01 renamed", type: "server" });
    expect(r.created).toBe(false);
    expect(M.cis().length).toBe(before);
    expect(() => M.addRelation(u("u-sp3"), ci("sw-core-ruh"), ci("svc-claims"), "depends_on", true)).toThrow(/cycle|حلقة/);
    expect(() => M.upsertCi(u("u-emp1"), { name: "x", type: "server" })).toThrow();
  });

  it("BR-10-02 choosing a server shows potentially affected services with Unknown for unconfirmed links", () => {
    const imp = M.impactOf([ci("srv-claims-app01")]);
    const byExt = Object.fromEntries(imp.services.map((s) => [s.ci.externalId, s.unknown]));
    expect(byExt["svc-claims"]).toBe(false);
    expect(byExt["svc-portal"]).toBe(true);
    expect(imp.incomplete).toBe(true);
    const inc = I.createIncident(u("u-emp1"), { subject: "DB down", description: "x", ciIds: [ci("srv-claims-db01")] });
    expect(M.affectedServicesOfTicket(inc).services.map((s) => s.ci.externalId)).toEqual(expect.arrayContaining(["svc-claims", "svc-portal"]));
  });

  it("BR-10-03 matching events attach to one open incident; one incident per rule; dedupe; no auto-closure", () => {
    const before = I.incidents().length;
    const e1 = query<any>("cmdb.ingestEvent", { eventId: "E1", source: "Zabbix", ciExternalId: "srv-exch01", type: "service_down", severity: "critical", message: "SMTP down" }, "u-admin");
    expect(e1.event.outcome).toBe("created");
    const e2 = M.ingestEvent({ eventId: "E2", source: "Zabbix", ciExternalId: "srv-exch01", type: "service_down", severity: "critical" }, "u-admin");
    expect(e2.event.outcome).toBe("attached");
    expect(e2.incidentId).toBe(e1.incidentId);
    const dup = M.ingestEvent({ eventId: "E2", source: "Zabbix", ciExternalId: "srv-exch01", type: "service_down", severity: "critical" }, "u-admin");
    expect(dup.duplicate).toBe(true);
    const warn = M.ingestEvent({ eventId: "E3", source: "Zabbix", ciExternalId: "srv-exch01", type: "cpu", severity: "warning" }, "u-admin");
    expect(warn.event.outcome).toBe("ignored");
    expect(I.incidents().length).toBe(before + 1);
    const inc = T.getTicket(e1.incidentId)!;
    expect(inc.channel).toBe("monitoring");
    expect(inc.incident!.monitoringEventIds!.length).toBe(2);
    const rec = M.ingestEvent({ eventId: "E4", source: "Zabbix", ciExternalId: "srv-exch01", type: "service_down", severity: "info", recovery: true }, "u-admin");
    expect(rec.event.outcome).toBe("recovery");
    const after = T.getTicket(e1.incidentId)!;
    expect(after.status).not.toBe("Closed");
    expect(after.incident!.restoredAt).toBeUndefined(); // must be verified by staff
  });
});

describe("demo data", () => {
  it("creates major incident, problem, KB, pending change and monitoring events", () => {
    seedDemo();
    expect(I.incidents().some((t) => t.incident?.isMajor && I.childIncidents(t.id).length)).toBe(true);
    expect(P.problems().some((p) => p.incidentIds.length && P.correctiveActions(p.id).length)).toBe(true);
    expect(K.articles().some((a) => a.status === "published")).toBe(true);
    expect(C.changes().some((t) => t.approvalState === "pending")).toBe(true);
    expect(M.monitoringEvents().length).toBeGreaterThanOrEqual(3);
  });
});

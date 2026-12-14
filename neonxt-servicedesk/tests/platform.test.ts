/**
 * Acceptance tests – BRD §19, modules 14 (integrations), 15 (reports), 16 (administration & security).
 */
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { resetDb, col } from "@/lib/db";
import "@/lib/boot";
import { setNow, advanceMinutes } from "@/lib/clock";
import { getUser } from "@/lib/directory";
import { getSettings } from "@/lib/settings";
import { provide } from "@/lib/registry";
import * as T from "@/lib/modules/tickets";
import * as I from "@/lib/modules/integrations";
import * as R from "@/lib/modules/reports";
import * as A from "@/lib/modules/admin";
import { saveAttachment } from "@/lib/modules/attachments";
import { deliverQueued } from "@/lib/notify";

const u = (id: string) => getUser(id)!;
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
const g = globalThis as any;
let savedHr: any;

beforeEach(() => {
  setNow("2026-12-14T06:00:00.000Z");
  resetDb();
  savedHr = g.__sdProviders["hr.handleEvent"];
});
afterEach(() => {
  if (savedHr) g.__sdProviders["hr.handleEvent"] = savedHr;
  else delete g.__sdProviders["hr.handleEvent"];
});

const mail = (over: Partial<I.EmailMessage> = {}): I.EmailMessage => ({ messageId: "<m1@bcare.example>", from: "Amer <emp1@bcare.example>", subject: "Printer not working", body: "The 2nd floor printer is jammed", ...over });

describe("14 Integrations – inbound email (BR-14-01, flow 27)", () => {
  it("authorized sender creates a ticket; trusted reply threads into it without a new ticket; duplicate Message-ID ignored", () => {
    const before = T.tickets().length;
    const r1 = I.processInboundEmail(mail());
    expect(r1.status).toBe("ticket_created");
    const t = T.getTicket(r1.ticketId!)!;
    expect(t.channel).toBe("email");
    expect(t.requesterId).toBe("u-emp1");
    expect(T.tickets().length).toBe(before + 1);
    const r2 = I.processInboundEmail(mail({ messageId: "<m2@bcare.example>", subject: `RE: [${t.id}] Printer not working`, body: "Still jammed\n> old quoted text" }));
    expect(r2.status).toBe("reply_added");
    expect(r2.ticketId).toBe(t.id);
    expect(T.tickets().length).toBe(before + 1);
    const c = T.comments().filter((x) => x.ticketId === t.id && x.source === "email");
    expect(c.length).toBe(1);
    expect(c[0].body).toBe("Still jammed");
    expect(c[0].visibility).toBe("public");
    const r3 = I.processInboundEmail(mail({ messageId: "<m2@bcare.example>", subject: `RE: [${t.id}] Printer not working`, body: "Still jammed" }));
    expect(r3.status).toBe("ignored_duplicate");
    expect(T.comments().filter((x) => x.ticketId === t.id && x.source === "email").length).toBe(1);
    expect(T.tickets().length).toBe(before + 1);
  });

  it("a reply from someone who is not on the ticket is not threaded (new ticket instead)", () => {
    const r1 = I.processInboundEmail(mail());
    const r2 = I.processInboundEmail(mail({ messageId: "<x@bcare.example>", from: "emp2@bcare.example", subject: `RE: [${r1.ticketId}] hi`, body: "me too" }));
    expect(r2.status).toBe("ticket_created");
    expect(r2.ticketId).not.toBe(r1.ticketId);
  });

  it("auto-replies / out-of-office / mailer-daemon are ignored (loop protection)", () => {
    const before = T.tickets().length;
    expect(I.processInboundEmail(mail({ messageId: "<a1>", headers: { "Auto-Submitted": "auto-replied" } })).status).toBe("ignored_autoreply");
    expect(I.processInboundEmail(mail({ messageId: "<a2>", subject: "Out of Office: Printer not working" })).status).toBe("ignored_autoreply");
    expect(I.processInboundEmail(mail({ messageId: "<a3>", from: "MAILER-DAEMON@bcare.example", subject: "Undeliverable" })).status).toBe("ignored_autoreply");
    expect(T.tickets().length).toBe(before);
  });

  it("unauthorized sender goes to the review queue; approve creates a ticket, discard does not", () => {
    const before = T.tickets().length;
    const r = I.processInboundEmail(mail({ messageId: "<e1>", from: "vendor@external.example" }));
    const r2 = I.processInboundEmail(mail({ messageId: "<e2>", from: "ghost@bcare.example" })); // allowed domain but unknown user
    expect(r.status).toBe("review");
    expect(r2.status).toBe("review");
    expect(T.tickets().length).toBe(before);
    expect(() => I.decideReviewEmail(u("u-sp1"), r.id, "approve")).toThrow();
    const ok = I.decideReviewEmail(u("u-admin"), r.id, "approve", "u-emp1");
    expect(ok.status).toBe("approved");
    expect(T.getTicket(ok.ticketId!)!.beneficiaryId).toBe("u-emp1");
    I.decideReviewEmail(u("u-admin"), r2.id, "discard");
    expect(T.tickets().length).toBe(before + 1);
  });

  it("email attachments are scanned: infected ones are blocked and logged", () => {
    const r = I.processInboundEmail(mail({
      attachments: [{ name: "log.txt", contentBase64: Buffer.from("hello").toString("base64") }, { name: "virus.txt", contentBase64: Buffer.from(EICAR).toString("base64") }],
    }));
    expect(r.attachmentResults!.map((a) => a.status)).toEqual(["saved", "blocked"]);
    expect(col<any>("audit").some((a) => a.action === "attachment.blocked" && a.entityId === r.ticketId)).toBe(true);
  });

  it("POST /api/email/inbound requires a key with scope email.inbound", () => {
    expect(I.receiveEmailApi("dev-hr-key", { messageId: "<k1>", from: "emp1@bcare.example", subject: "x", body: "y" }).status).toBe(403);
    expect(I.receiveEmailApi(undefined, { messageId: "<k1>", from: "emp1@bcare.example", subject: "x", body: "y" }).status).toBe(401);
    const ok = I.receiveEmailApi("dev-mail-key", { messageId: "<k1>", from: "emp1@bcare.example", subject: "x", body: "y" });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("ticket_created");
  });
});

describe("14 Integrations – notifications (BR-14-02)", () => {
  it("owner is notified of assignment via Teams without internal notes", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    T.addComment(u("u-supmgr"), t.id, "INTERNAL-SECRET vendor contract issue", "internal");
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    const teams = col<any>("notifications").filter((n) => n.toUserId === "u-sp1" && n.event === "ticket.assigned" && n.channel === "teams");
    expect(teams.length).toBe(1);
    expect(teams[0].status).toBe("sent");
    expect(col<any>("notifications").some((n) => (n.body + n.subject).includes("INTERNAL-SECRET"))).toBe(false);
    expect(I.channelAllowed("ticket.assigned", "teams")).toBe(true);
    expect(I.channelAllowed("ticket.reply", "teams")).toBe(false);
  });

  it("failed notifications can be retried only within the configured limit", () => {
    const sp = u("u-sp2");
    sp.email = "";
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    T.assign(u("u-supmgr"), t.id, "u-sp2");
    const n = col<any>("notifications").find((x) => x.toUserId === "u-sp2" && x.channel === "email")!;
    for (let i = 0; i < 5; i++) deliverQueued();
    expect(n.status).toBe("failed");
    expect(n.attempts).toBe(getSettings().integrationMaxRetries);
    expect(n.lastError).toBe("missing address");
    for (let i = 0; i < getSettings().integrationMaxRetries; i++) I.retryNotification(u("u-admin"), n.id);
    expect(() => I.retryNotification(u("u-admin"), n.id)).toThrow(/limit|الحد/);
    sp.email = "sp2@bcare.example";
  });
});

describe("14 Integrations – approved integrations (BR-14-03, flow 28)", () => {
  it("rejects unauthorized requests: bad key, wrong scope, disabled client", () => {
    expect(I.receiveEvent("nope", "hr", { eventId: "1" }).status).toBe(401);
    expect(I.receiveEvent("dev-monitoring-key", "hr", { eventId: "1" }).status).toBe(403);
    I.setClientEnabled(u("u-admin"), "INT-HR", false);
    expect(I.receiveEvent("dev-hr-key", "hr", { eventId: "1" }).status).toBe(403);
    expect(I.integrationLogs().filter((l) => l.status === "rejected").length).toBeGreaterThanOrEqual(3);
    expect(col<any>("audit").some((a) => a.action === "integration.hr" && a.result === "denied")).toBe(true);
  });

  it("is idempotent per client + eventId (no duplicate processing)", () => {
    let calls = 0;
    provide("hr.handleEvent", () => ++calls);
    expect(I.receiveEvent("dev-hr-key", "hr", { eventId: "E-1", type: "x" }).body.status).toBe("processed");
    const dup = I.receiveEvent("dev-hr-key", "hr", { eventId: "E-1", type: "x" });
    expect(dup.body.status).toBe("duplicate");
    expect(calls).toBe(1);
  });

  it("failed HR sync records the error, retries within the limit, then stops", () => {
    let calls = 0;
    provide("hr.handleEvent", () => {
      calls++;
      throw new Error("HR API timeout");
    });
    const r = I.receiveEvent("dev-hr-key", "hr", { eventId: "E-2" });
    expect(r.status).toBe(202);
    const log = I.integrationLogs().find((l) => l.id === r.body.logId)!;
    expect(log.status).toBe("failed");
    expect(log.error).toBe("HR API timeout");
    for (let i = 0; i < 10; i++) I.retryFailedEvents();
    expect(log.attempts).toBe(getSettings().integrationMaxRetries);
    expect(calls).toBe(getSettings().integrationMaxRetries);
    expect(log.exhausted).toBe(true);
    expect(() => I.retryEventManually(u("u-admin"), log.id)).toThrow();
  });

  it("transient failure succeeds on retry; missing provider is logged as 'no handler'", () => {
    provide("hr.handleEvent", () => "ok");
    const r = I.receiveEvent("dev-hr-key", "hr", { eventId: "E-3", simulateFailures: 1 });
    const log = I.integrationLogs().find((l) => l.id === r.body.logId)!;
    expect(log.status).toBe("failed");
    I.retryFailedEvents();
    expect(log.status).toBe("processed");
    expect(log.attempts).toBe(2);
    delete g.__sdProviders["licenses.importProviderData"];
    const m = I.receiveEvent("dev-m365-key", "license-sync", { eventId: "L-1" });
    expect(I.integrationLogs().find((l) => l.id === m.body.logId)!.error).toMatch(/no handler/);
  });

  it("API keys are stored as hashes and shown once", () => {
    const { client, apiKey } = I.createClient(u("u-admin"), { name: "SIEM", scopes: ["monitoring.events"] });
    expect(JSON.stringify(I.clients())).not.toContain(apiKey);
    expect(client.keyHash).toBe(I.hashKey(apiKey));
    expect(() => I.createClient(u("u-sp1"), { name: "x", scopes: ["hr.events"] })).toThrow();
  });
});

describe("15 Reports & dashboards", () => {
  const mk = (who: string, tpl: string, form: any) => T.createTicket(u(who), { templateId: tpl, form });
  it("BR-15-01 specialist sees only permitted records; manager sees team queue & overdue", () => {
    const sup = mk("u-emp1", "support-incident", { category: "Hardware", affectedService: "PC", impact: "High", urgency: "High", description: "x" });
    const net = mk("u-emp2", "support-network", { branch: "Jeddah", service: "Internet", impact: "Low", urgency: "Low", symptoms: "x" });
    advanceMinutes(600);
    const p = R.monthPeriod("2026-12");
    const spRows = R.runReport(u("u-sp3"), { dataset: "tickets", filters: {}, metric: "count" }).rows.map((r) => r.id);
    expect(spRows).toContain(net.id); // TEAM-INF
    expect(spRows).not.toContain(sup.id); // TEAM-SUP
    const mgr = R.dashboard(u("u-itmgr"), p);
    const spd = R.dashboard(u("u-sp3"), p);
    expect(mgr.visible).toBeGreaterThan(spd.visible);
    expect(spd.visible).toBe(spRows.length);
    // overdue: tick SLA by any update
    T.assign(u("u-supmgr"), sup.id, "u-sp1");
    expect(R.dashboard(u("u-itmgr"), p).overdue).toBeGreaterThanOrEqual(1);
    expect(R.dashboard(u("u-sp3"), p).overdue).toBe(0);
    expect(() => R.runReport(u("u-emp1"), { dataset: "tickets", filters: {}, metric: "count" })).toThrow();
  });

  it("BR-15-02 export contains exactly the same filtered scoped data as the preview", () => {
    mk("u-emp1", "support-incident", { category: "Hardware", affectedService: "PC", impact: "High", urgency: "High", description: "x" });
    mk("u-emp3", "support-incident", { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" });
    const def: R.ReportDef = { dataset: "tickets", filters: { department: "Operations", kind: "incident" }, from: "2026-12-01", to: "2026-12-31", groupBy: "priority", metric: "count" };
    const prev = R.runReport(u("u-itmgr"), def);
    const exp = R.exportReport(u("u-itmgr"), def);
    expect(exp.count).toBe(prev.rows.length);
    expect(exp.csv.trim().split("\r\n").length - 1).toBe(prev.rows.length);
    for (const r of prev.rows) expect(exp.csv).toContain(r.id);
    expect(prev.rows.every((r) => r.department === "Operations")).toBe(true);
    expect(R.defFromParams(Object.fromEntries(new URLSearchParams(R.defToQuery(def))))).toEqual({ ...def, dateField: undefined, metricField: undefined });
    const saved = R.saveReport(u("u-itmgr"), "Ops incidents", def, true);
    expect(R.listSavedReports(u("u-supmgr")).map((x) => x.id)).toContain(saved.id);
    expect(() => R.saveReport(u("u-sp1"), "x", def, true)).toThrow();
    expect(() => R.deleteSavedReport(u("u-supmgr"), saved.id)).toThrow();
  });

  it("BR-15-03 monthly report shows the approved metrics", () => {
    const t = mk("u-emp1", "support-incident", { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" });
    T.assign(u("u-supmgr"), t.id, "u-sp1");
    advanceMinutes(20);
    T.addComment(u("u-sp1"), t.id, "on it", "public");
    T.transition(u("u-sp1"), t.id, "InProgress");
    advanceMinutes(40);
    T.getTicket(t.id)!.incident!.restoredAt = new Date(Date.parse("2026-12-14T07:00:00Z")).toISOString();
    T.transition(u("u-sp1"), t.id, "Resolved", { resolution: "fixed" });
    const m = R.monthlyReport(u("u-itmgr"), "2026-12");
    expect(m.unique.total).toBeGreaterThanOrEqual(1);
    expect(m.response.count).toBeGreaterThanOrEqual(1);
    expect(m.resolution.count).toBeGreaterThanOrEqual(1);
    expect(m.restoration.count).toBeGreaterThanOrEqual(1);
    expect(m.restoration.avgMin).toBeGreaterThan(0);
    expect(R.METRIC_DEFINITIONS.map((d) => d.key)).toEqual(["unique", "backlog", "response", "resolution", "restoration", "sla", "effort", "assets", "licenses", "onboarding"]);
  });
});

describe("16 Administration & security", () => {
  it("BR-16-01 unauthorized assignment is denied and logged; user admin is audited", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    expect(() => T.assign(u("u-sp1"), t.id, "u-sp1")).toThrow();
    expect(col<any>("audit").some((a) => a.action === "ticket.assign" && a.actorId === "u-sp1" && a.result === "denied")).toBe(true);
    expect(() => A.updateUser(u("u-supmgr"), "u-sp1", { roles: ["admin"] })).toThrow();
    A.updateUser(u("u-admin"), "u-sp3", { teamIds: ["TEAM-SUP"] });
    expect(col<any>("teams").find((x) => x.id === "TEAM-SUP").memberIds).toContain("u-sp3");
    expect(col<any>("teams").find((x) => x.id === "TEAM-INF").memberIds).not.toContain("u-sp3");
    expect(() => A.updateUser(u("u-admin"), "u-admin", { roles: ["manager"] })).toThrow();
    expect(() => A.updateUser(u("u-admin"), "u-itmgr", { managerId: "u-sp1" })).toThrow(); // circular (sp1 → supmgr → itmgr)
    const e = A.searchAudit(u("u-admin"), { action: "admin.user.update" })[0];
    expect(A.auditDiff(e).map((d) => d.key)).toEqual(["teamIds"]);
  });

  it("BR-16-02 uploading to another employee's ticket is refused; malware blocked", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    expect(() => saveAttachment(u("u-emp2"), "ticket", t.id, { name: "a.txt", type: "text/plain", bytes: Buffer.from("hi") })).toThrow();
    expect(col<any>("audit").some((a) => a.action === "attachment.upload" && a.actorId === "u-emp2" && a.result === "denied")).toBe(true);
    expect(() => saveAttachment(u("u-emp1"), "ticket", t.id, { name: "a.txt", type: "text/plain", bytes: Buffer.from(EICAR) })).toThrow(/malware/);
    expect(col<any>("attachments").find((a) => a.entityId === t.id)!.scanStatus).toBe("infected");
    expect(saveAttachment(u("u-emp1"), "ticket", t.id, { name: "b.txt", type: "text/plain", bytes: Buffer.from("ok") }).scanStatus).toBe("clean");
  });

  it("BR-16-02 audit log filtering (actor/action/entity/result/date) and auditor is read-only", () => {
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    expect(() => T.assign(u("u-sp1"), t.id, "u-sp1")).toThrow();
    const denied = A.searchAudit(u("u-audit"), { result: "denied", entityType: "ticket", entityId: t.id });
    expect(denied.length).toBeGreaterThanOrEqual(1);
    expect(denied.every((a) => a.result === "denied" && a.entityId === t.id)).toBe(true);
    expect(A.searchAudit(u("u-audit"), { actor: "u-emp1", action: "ticket.create" }).every((a) => a.actorId === "u-emp1")).toBe(true);
    expect(A.searchAudit(u("u-audit"), { from: "2027-01-01" }).length).toBe(0);
    expect(() => A.searchAudit(u("u-sp1"), {})).toThrow();
    expect(A.exportAudit(u("u-audit"), { entityId: t.id })).toContain(t.id);
    expect(() => A.updateSettings(u("u-audit"), { maxReopens: 9 })).toThrow();
  });

  it("BR-16-03 settings are validated & audited; retention flags but never deletes", () => {
    A.updateSettings(u("u-admin"), { calendar: "islamic-umalqura", retentionYears: 1, maxReopens: 3 });
    expect(getSettings().calendar).toBe("islamic-umalqura");
    const e = A.searchAudit(u("u-admin"), { action: "admin.settings.update" })[0];
    expect(e.before).toEqual({ calendar: "gregory", retentionYears: 7, maxReopens: 2 });
    expect(() => A.updateSettings(u("u-admin"), { attachmentAllowedExt: ["pdf", "exe"] })).toThrow();
    expect(() => A.updateSettings(u("u-admin"), { calendar: "julian" as any })).toThrow();
    const t = T.createTicket(u("u-emp1"), { templateId: "support-incident", form: { category: "Hardware", affectedService: "PC", impact: "Low", urgency: "Low", description: "x" } });
    T.transition(u("u-supmgr"), t.id, "Cancelled", { reason: "dup" });
    const count = T.tickets().length;
    advanceMinutes(60 * 24 * 400);
    A.runRetention();
    expect(A.retentionFlags().some((f) => f.entityId === t.id && f.status === "pending_archive")).toBe(true);
    expect(T.tickets().length).toBe(count);
  });

  it("BR-16-04 release approval is blocked until both security and recovery tests pass", () => {
    const rel = A.createRelease(u("u-admin"), "1.0.0", "Redeploy previous build and restore last snapshot");
    expect(() => A.approveRelease(u("u-admin"), rel.id, "go")).toThrow();
    const sec = A.runSecurityChecks(u("u-admin"));
    expect(sec.passed).toBe(true);
    A.recordReleaseTest(u("u-admin"), "security", sec.passed, "automated + pentest report", sec);
    expect(() => A.approveRelease(u("u-admin"), rel.id, "go")).toThrow();
    A.recordReleaseTest(u("u-admin"), "recovery", false, "restore failed on staging");
    expect(() => A.approveRelease(u("u-admin"), rel.id, "go")).toThrow();
    expect(col<any>("audit").some((a) => a.action === "release.approve" && a.result === "denied")).toBe(true);
    const drill = A.recoveryDrill(u("u-admin"));
    expect(drill.passed).toBe(true);
    expect(drill.counts.find((c) => c.name === "tickets")!.restored).toBe(T.tickets().length);
    A.recordReleaseTest(u("u-admin"), "recovery", drill.passed, "snapshot restore verified");
    A.approveRelease(u("u-admin"), rel.id, "go");
    expect(getSettings().releaseGate.approvedById).toBe("u-admin");
    A.advanceRelease(u("u-admin"), rel.id, "deployed", "");
    expect(() => A.advanceRelease(u("u-admin"), rel.id, "rolled_back", "")).toThrow();
    A.advanceRelease(u("u-admin"), rel.id, "confirmed", "smoke tests OK");
    expect(() => A.recordReleaseTest(u("u-itmgr"), "security", true, "x")).toThrow();
  });

  it("data reset requires admin and explicit confirmation", () => {
    expect(() => A.resetDemoData(u("u-itmgr"), "RESET")).toThrow();
    expect(() => A.resetDemoData(u("u-admin"), "yes")).toThrow();
    A.resetDemoData(u("u-admin"), "RESET");
    expect(col<any>("users").length).toBeGreaterThan(5);
  });
});

describe("demo data", () => {
  it("platform demo created an email ticket with a reply, a rejected request and a retried log", async () => {
    const { seedDemo } = await import("@/lib/seed/demo");
    seedDemo();
    const mails = I.inboundEmails();
    expect(mails.some((m) => m.status === "ticket_created")).toBe(true);
    expect(mails.some((m) => m.status === "reply_added")).toBe(true);
    expect(I.integrationLogs().some((l) => l.status === "rejected")).toBe(true);
    expect(I.integrationLogs().some((l) => l.target === "hr" && l.attempts >= 2)).toBe(true);
  });
});

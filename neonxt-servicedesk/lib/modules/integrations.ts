/**
 * Module 14 – Integrations.
 *  BR-14-01  Inbound support mailbox → tickets, trusted reply threading, de-duplication, loop protection, review queue (flow 27).
 *  BR-14-02  Email / Teams outbox with retry + per-event channel policy (internal notes are never put in notification bodies).
 *  BR-14-03  Approved integration clients (API keys stored as SHA-256 hashes, scopes, enable/disable), idempotency store,
 *            integration log, limited retries with failure log (flow 28). Generic dispatch through lib/registry providers.
 *
 * Production identity: users sign in through the corporate IdP (Azure AD / SAML). The MVP login is a demo user picker.
 */
import crypto from "crypto";
import { col, find, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, isStaff } from "../rbac";
import { fail } from "../errors";
import { registerJob } from "../hooks";
import { hasProvider, provide, query } from "../registry";
import { deliverQueued } from "../notify";
import { getSettings } from "../settings";
import { getUser, users } from "../directory";
import type { Notification, Ticket, User } from "../types";
import { TERMINAL_STATUSES } from "../types";
import { addComment, canView, createTicket, getTicket } from "./tickets";
import { saveAttachment } from "./attachments";
import { registerDemo } from "../seed/demo";

// ======================================================================= types
export const SCOPES = ["hr.events", "monitoring.events", "email.inbound", "licenses.sync"] as const;
export type Scope = (typeof SCOPES)[number];

export interface IntegrationClient {
  id: string;
  name: string;
  keyHash: string; // SHA-256 hex; the plain key is shown once at creation and never stored
  keyHint: string; // last 4 chars for identification
  scopes: string[];
  enabled: boolean;
  createdAt: string;
  createdById: string;
  lastUsedAt?: string;
}

export type LogStatus = "received" | "processed" | "failed" | "rejected" | "duplicate";
export interface IntegrationLog {
  id: string;
  clientId?: string;
  target: string;
  eventId?: string;
  status: LogStatus;
  attempts: number;
  error?: string;
  exhausted?: boolean;
  payload?: any;
  result?: any;
  duplicateOf?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InboundEmail {
  id: string;
  messageId: string;
  from: string;
  subject: string;
  body: string;
  headers: Record<string, string>;
  attachments: { name: string; contentBase64: string }[];
  status: "ticket_created" | "reply_added" | "ignored_duplicate" | "ignored_autoreply" | "review" | "approved" | "discarded";
  reason?: string;
  ticketId?: string;
  attachmentResults?: { name: string; status: "saved" | "blocked" | "rejected"; reason?: string }[];
  receivedAt: string;
  decidedById?: string;
  decidedAt?: string;
}

export interface EmailMessage {
  messageId: string;
  from: string;
  subject: string;
  body: string;
  headers?: Record<string, string>;
  attachments?: { name: string; contentBase64: string }[];
}

export const clients = () => col<IntegrationClient>("integrationClients");
export const integrationLogs = () => col<IntegrationLog>("integrationLogs");
export const inboundEmails = () => col<InboundEmail>("inboundEmails");
const idemKeys = () => col<{ id: string; clientId: string; eventId: string; logId: string; at: string }>("integrationIdempotency");

/** Target → required scope + registry provider (flow 28 dispatch). */
export const TARGETS: Record<string, { scope: Scope; provider: string; labelAr: string; labelEn: string }> = {
  hr: { scope: "hr.events", provider: "hr.handleEvent", labelAr: "نظام الموارد البشرية", labelEn: "HR system" },
  monitoring: { scope: "monitoring.events", provider: "cmdb.ingestEvent", labelAr: "أداة المراقبة", labelEn: "Monitoring" },
  "license-sync": { scope: "licenses.sync", provider: "licenses.importProviderData", labelAr: "مزامنة التراخيص", labelEn: "License sync" },
};

export function hashKey(key: string) {
  return crypto.createHash("sha256").update(key, "utf8").digest("hex");
}
const nid = (p: string) => nextId(p, 6);
function newLog(p: Partial<IntegrationLog> & { target: string; status: LogStatus }): IntegrationLog {
  const l: IntegrationLog = { id: nid("ILOG"), attempts: 0, createdAt: nowIso(), updatedAt: nowIso(), ...p };
  integrationLogs().push(l);
  persist();
  return l;
}

// ======================================================================= clients (admin)
export function createClient(actor: User, input: { name: string; scopes: string[] }) {
  assertCan(actor, "integration.manage", "integrationClient", "new");
  if (!input.name?.trim()) fail("اسم التكامل مطلوب", "Integration name is required");
  const scopes = input.scopes.filter((s) => (SCOPES as readonly string[]).includes(s));
  if (!scopes.length) fail("اختر نطاقًا واحدًا على الأقل", "Select at least one scope");
  const key = "sdk_" + crypto.randomBytes(24).toString("hex");
  const c: IntegrationClient = { id: nid("INT"), name: input.name.trim(), keyHash: hashKey(key), keyHint: key.slice(-4), scopes, enabled: true, createdAt: nowIso(), createdById: actor.id };
  clients().push(c);
  audit(actor.id, "integration.client.create", "integrationClient", c.id, { after: { name: c.name, scopes } });
  persist();
  return { client: c, apiKey: key };
}

export function setClientEnabled(actor: User, id: string, enabled: boolean) {
  assertCan(actor, "integration.manage", "integrationClient", id);
  const c = find<IntegrationClient>("integrationClients", id) ?? fail("التكامل غير موجود", "Integration not found");
  const before = { enabled: c.enabled };
  c.enabled = enabled;
  audit(actor.id, "integration.client.enable", "integrationClient", id, { before, after: { enabled } });
  persist();
}

export function rotateKey(actor: User, id: string) {
  assertCan(actor, "integration.manage", "integrationClient", id);
  const c = find<IntegrationClient>("integrationClients", id) ?? fail("التكامل غير موجود", "Integration not found");
  const key = "sdk_" + crypto.randomBytes(24).toString("hex");
  c.keyHash = hashKey(key);
  c.keyHint = key.slice(-4);
  audit(actor.id, "integration.client.rotate", "integrationClient", id, { detail: "API key rotated" });
  persist();
  return key;
}

/** Authenticate + scope check. Returns the client or an error code; rejections are logged & audited. */
export function authenticate(apiKey: string | null | undefined, scope: Scope, target: string): { client?: IntegrationClient; status: number; error?: string; logId?: string } {
  const c = apiKey ? clients().find((x) => x.keyHash === hashKey(apiKey)) : undefined;
  let error: string | undefined;
  let status = 200;
  if (!c) [error, status] = ["invalid or missing API key", 401];
  else if (!c.enabled) [error, status] = ["integration disabled", 403];
  else if (!c.scopes.includes(scope)) [error, status] = [`scope ${scope} not granted`, 403];
  if (error) {
    const l = newLog({ clientId: c?.id, target, status: "rejected", error });
    audit(c?.id ?? "anonymous", `integration.${target}`, "integration", target, { result: "denied", detail: error });
    return { status, error, logId: l.id };
  }
  c!.lastUsedAt = nowIso();
  return { client: c, status };
}

// ======================================================================= generic events (flow 28)
function dispatch(log: IntegrationLog) {
  log.attempts += 1;
  log.updatedAt = nowIso();
  try {
    const sim = Number(log.payload?.simulateFailures ?? 0); // resilience drill: fail the first N attempts
    if (sim && log.attempts <= sim) throw new Error("simulated transient failure");
    const t = TARGETS[log.target];
    if (!t || !hasProvider(t.provider)) throw new Error(`no handler for ${log.target} (${t?.provider ?? "unknown target"})`);
    log.result = query(t.provider, log.payload, "system") ?? null;
    log.status = "processed";
    log.error = undefined;
    audit("system", `integration.${log.target}.processed`, "integration", log.id, { detail: `${log.clientId}:${log.eventId}` });
  } catch (e: any) {
    log.status = "failed";
    log.error = e?.messageEn ?? e?.message ?? String(e);
    const max = getSettings().integrationMaxRetries;
    if (log.attempts >= max) {
      log.exhausted = true;
      audit("system", `integration.${log.target}.failed`, "integration", log.id, { result: "error", detail: `${log.error} (after ${log.attempts} attempts)` });
    }
  }
  persist();
  return log;
}

export function receiveEvent(apiKey: string | null | undefined, target: string, body: any): { status: number; body: any } {
  const t = TARGETS[target];
  if (!t) return { status: 404, body: { error: "unknown target" } };
  const auth = authenticate(apiKey, t.scope, target);
  if (!auth.client) return { status: auth.status, body: { error: auth.error, logId: auth.logId } };
  const c = auth.client;
  const eventId = typeof body?.eventId === "string" || typeof body?.eventId === "number" ? String(body.eventId) : "";
  if (!eventId) {
    const l = newLog({ clientId: c.id, target, status: "rejected", error: "eventId is required", payload: body });
    return { status: 400, body: { error: "eventId is required", logId: l.id } };
  }
  const key = `${c.id}:${eventId}`;
  const prior = idemKeys().find((k) => k.id === key);
  if (prior) {
    const l = newLog({ clientId: c.id, target, eventId, status: "duplicate", duplicateOf: prior.logId });
    const orig = integrationLogs().find((x) => x.id === prior.logId);
    return { status: 200, body: { status: "duplicate", logId: l.id, originalLogId: prior.logId, originalStatus: orig?.status } };
  }
  const log = newLog({ clientId: c.id, target, eventId, status: "received", payload: body });
  idemKeys().push({ id: key, clientId: c.id, eventId, logId: log.id, at: nowIso() });
  dispatch(log);
  return { status: log.status === "processed" ? 200 : 202, body: { status: log.status, logId: log.id, error: log.error, result: log.result } };
}

/** Retry job: failed events are re-processed until integrationMaxRetries attempts are reached. */
export function retryFailedEvents() {
  const max = getSettings().integrationMaxRetries;
  let n = 0;
  for (const l of integrationLogs()) {
    if (l.status === "failed" && !l.exhausted && l.attempts < max && TARGETS[l.target]) {
      dispatch(l);
      n++;
    }
  }
  return n;
}
registerJob("integrations.retry", retryFailedEvents);

/** Manual retry by an administrator (only within the configured limit). */
export function retryEventManually(actor: User, logId: string) {
  assertCan(actor, "integration.manage", "integration", logId);
  const l = integrationLogs().find((x) => x.id === logId) ?? fail("السجل غير موجود", "Log entry not found");
  if (l.status !== "failed") fail("يمكن إعادة محاولة الأحداث الفاشلة فقط", "Only failed events can be retried");
  if (l.attempts >= getSettings().integrationMaxRetries) fail("تم بلوغ الحد الأقصى لإعادة المحاولة", "Retry limit reached");
  audit(actor.id, "integration.retry", "integration", l.id);
  return dispatch(l);
}

// ======================================================================= inbound email (flow 27)
const TOKEN = /\[((?:INC|REQ|CHG)-\d{3,})\]/i;
const lc = (h: Record<string, string> = {}) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v)]));
const addr = (from: string) => (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();

export function isAutoReply(m: EmailMessage) {
  const h = lc(m.headers);
  const from = addr(m.from);
  if (h["auto-submitted"] && h["auto-submitted"].toLowerCase() !== "no") return true;
  if (h["x-autoreply"] || h["x-autorespond"] || ["bulk", "junk", "list", "auto_reply"].includes((h["precedence"] ?? "").toLowerCase())) return true;
  if (/^(mailer-daemon|postmaster|no-?reply)@/i.test(from)) return true;
  return /(out of (the )?office|automatic reply|auto(-| )?reply|undeliverable|delivery status notification|خارج المكتب|رد تلقائي)/i.test(m.subject);
}

/** Sender must be on an allowed domain AND be a known active user. */
export function authorizedSender(from: string): User | undefined {
  const a = addr(from);
  const domain = a.split("@")[1] ?? "";
  if (!getSettings().allowedEmailDomains.map((d) => d.toLowerCase()).includes(domain)) return undefined;
  const u = users().find((x) => x.email.toLowerCase() === a);
  return u && u.status === "active" ? u : undefined;
}

/** Removes quoted history so replies don't duplicate the whole thread. */
export function stripQuoted(body: string) {
  const lines = (body ?? "").split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    if (/^-{2,}\s*(original message|الرسالة الأصلية)/i.test(line) || /^On .+ wrote:$/.test(line.trim()) || /^From: /.test(line)) break;
    if (line.startsWith(">")) continue;
    out.push(line);
  }
  return out.join("\n").trim() || (body ?? "").trim();
}

function trustedThread(sender: User, m: EmailMessage): Ticket | undefined {
  const h = lc(m.headers);
  let id = m.subject.match(TOKEN)?.[1]?.toUpperCase();
  if (!id) {
    const ref = (h["in-reply-to"] ?? h["references"] ?? "").trim();
    if (ref) id = inboundEmails().find((e) => ref.includes(e.messageId) && e.ticketId)?.ticketId;
  }
  const t = id ? getTicket(id) : undefined;
  if (!t) return undefined;
  const isParty = t.requesterId === sender.id || t.beneficiaryId === sender.id;
  const isStaffOnTicket = isStaff(sender) && canView(sender, t);
  return isParty || isStaffOnTicket ? t : undefined;
}

function saveEmailAttachments(actor: User, ticketId: string, list: EmailMessage["attachments"] = []) {
  const res: NonNullable<InboundEmail["attachmentResults"]> = [];
  for (const a of list) {
    try {
      saveAttachment(actor, "ticket", ticketId, { name: a.name, type: "", bytes: Buffer.from(a.contentBase64 ?? "", "base64") });
      res.push({ name: a.name, status: "saved" });
    } catch (e: any) {
      const blocked = /malware|blocked/i.test(e?.messageEn ?? "");
      res.push({ name: a.name, status: blocked ? "blocked" : "rejected", reason: e?.messageEn ?? e?.message });
    }
  }
  return res;
}

function createFromEmail(actor: User, m: EmailMessage, beneficiaryId?: string, extra: Partial<Ticket> = {}) {
  const body = stripQuoted(m.body);
  return createTicket(actor, {
    templateId: "support-incident",
    channel: "email",
    subject: m.subject.replace(/^(re|fw|fwd)\s*:\s*/i, "").trim() || "Email request",
    form: { category: "Software", affectedService: "Email request", impact: "Medium", urgency: "Medium", description: body || m.subject },
    description: body,
    beneficiaryId,
    skipAudienceCheck: true,
    extra: { emailThreadId: m.messageId, ...extra },
  });
}

export function processInboundEmail(m: EmailMessage, viaClientId?: string): InboundEmail {
  if (!m?.messageId || !m.from) fail("Message-ID والمرسل مطلوبان", "messageId and from are required");
  const rec: InboundEmail = {
    id: nid("MAIL"), messageId: String(m.messageId).trim(), from: m.from, subject: m.subject ?? "", body: m.body ?? "",
    headers: m.headers ?? {}, attachments: [], status: "review", receivedAt: nowIso(),
  };
  const prior = inboundEmails().find((e) => e.messageId === rec.messageId);
  const log = (status: LogStatus, error?: string) =>
    newLog({ clientId: viaClientId, target: "email", eventId: rec.messageId, status, error, attempts: 1, result: { mailId: rec.id, ticketId: rec.ticketId } });
  if (prior) {
    rec.status = "ignored_duplicate";
    rec.reason = `duplicate of ${prior.id}`;
    rec.ticketId = prior.ticketId;
    inboundEmails().push(rec);
    log("duplicate");
    return rec;
  }
  if (isAutoReply(m)) {
    rec.status = "ignored_autoreply";
    rec.reason = "auto-reply / bounce (loop protection)";
    inboundEmails().push(rec);
    log("processed", rec.reason);
    return rec;
  }
  const sender = authorizedSender(m.from);
  if (!sender) {
    rec.status = "review";
    rec.reason = "sender not authorized (unknown user or domain not allowed)";
    rec.attachments = m.attachments ?? [];
    inboundEmails().push(rec);
    audit("system", "email.inbound.review", "inboundEmail", rec.id, { result: "denied", detail: `${addr(m.from)}: ${rec.reason}` });
    log("rejected", rec.reason);
    return rec;
  }
  try {
    const thread = trustedThread(sender, m);
    if (thread && !(TERMINAL_STATUSES.includes(thread.status) && !isStaff(sender))) {
      addComment(sender, thread.id, stripQuoted(m.body) || m.subject, "public", "email");
      rec.status = "reply_added";
      rec.ticketId = thread.id;
    } else {
      const followUp = thread ? { links: [{ type: "follow-up-of", id: thread.id }] } : {};
      const t = createFromEmail(sender, m, undefined, followUp);
      rec.status = "ticket_created";
      rec.ticketId = t.id;
    }
    rec.attachmentResults = saveEmailAttachments(sender, rec.ticketId!, m.attachments);
    inboundEmails().push(rec);
    audit(sender.id, `email.inbound.${rec.status}`, "ticket", rec.ticketId!, { detail: rec.messageId });
    log("processed");
  } catch (e: any) {
    rec.status = "review";
    rec.reason = `processing error: ${e?.messageEn ?? e?.message}`;
    rec.attachments = m.attachments ?? [];
    inboundEmails().push(rec);
    log("failed", rec.reason);
  }
  persist();
  return rec;
}

/** Review queue decision: approve → ticket on behalf of a chosen employee; discard → logged. */
export function decideReviewEmail(actor: User, id: string, decision: "approve" | "discard", beneficiaryId?: string) {
  assertCan(actor, "integration.manage", "inboundEmail", id);
  const rec = inboundEmails().find((e) => e.id === id) ?? fail("الرسالة غير موجودة", "Message not found");
  if (rec.status !== "review") fail("الرسالة ليست في قائمة المراجعة", "Message is not in the review queue");
  if (decision === "approve") {
    const benef = beneficiaryId || users().find((u) => u.email.toLowerCase() === addr(rec.from))?.id || actor.id;
    const t = createFromEmail(actor, rec, benef);
    rec.ticketId = t.id;
    rec.attachmentResults = saveEmailAttachments(actor, t.id, rec.attachments);
    rec.status = "approved";
  } else rec.status = "discarded";
  rec.attachments = [];
  rec.decidedById = actor.id;
  rec.decidedAt = nowIso();
  audit(actor.id, `email.review.${decision}`, "inboundEmail", id, { after: { status: rec.status, ticketId: rec.ticketId } });
  persist();
  return rec;
}

/** Entry used by POST /api/email/inbound (API key with scope email.inbound). */
export function receiveEmailApi(apiKey: string | null | undefined, body: any): { status: number; body: any } {
  const auth = authenticate(apiKey, "email.inbound", "email");
  if (!auth.client) return { status: auth.status, body: { error: auth.error } };
  try {
    const r = processInboundEmail(
      { messageId: body?.messageId, from: body?.from, subject: body?.subject ?? "", body: body?.body ?? "", headers: body?.headers, attachments: Array.isArray(body?.attachments) ? body.attachments : [] },
      auth.client.id,
    );
    return { status: 200, body: { id: r.id, status: r.status, ticketId: r.ticketId, reason: r.reason, attachments: r.attachmentResults } };
  } catch (e: any) {
    return { status: 400, body: { error: e?.messageEn ?? e?.message } };
  }
}

// ======================================================================= outbox & notification policy (BR-14-02)
export interface NotificationPolicy {
  id: "policy";
  defaults: { email: boolean; teams: boolean };
  events: Record<string, { email: boolean; teams: boolean }>;
}
export const KNOWN_EVENTS = [
  "ticket.created", "ticket.new_for_team", "ticket.assigned", "ticket.reply", "ticket.resolved", "ticket.escalated", "ticket.reopened",
  "ticket.reopen_review", "ticket.rejected", "ticket.cancelled", "approval.requested", "approval.reminder", "approval.escalated",
  "approval.rejected", "approval.approved", "approval.no_rule", "approval.delegation", "sla.warning.75", "sla.breached", "task.assigned",
  "task.unblocked", "automation.notify",
];
export function getPolicy(): NotificationPolicy {
  const p = col<NotificationPolicy>("notificationPolicy")[0];
  if (p) return p;
  const d: NotificationPolicy = { id: "policy", defaults: { email: true, teams: true }, events: {} };
  col<NotificationPolicy>("notificationPolicy").push(d);
  return d;
}
/**
 * Policy check. In-app is always allowed. Exposed as provider "notify.channelAllowed" so lib/notify.ts can
 * filter channels (hook requested from core: skip a channel when query("notify.channelAllowed", event, ch) === false).
 */
export function channelAllowed(event: string, channel: Notification["channel"]) {
  if (channel === "inapp") return true;
  const p = getPolicy();
  const rule = p.events[event] ?? p.defaults;
  return !!rule[channel];
}
provide("notify.channelAllowed", channelAllowed);

export function savePolicy(actor: User, events: Record<string, { email: boolean; teams: boolean }>, defaults?: { email: boolean; teams: boolean }) {
  assertCan(actor, "integration.manage", "notificationPolicy", "policy");
  const p = getPolicy();
  const before = JSON.parse(JSON.stringify(p));
  p.events = events;
  if (defaults) p.defaults = defaults;
  audit(actor.id, "notification.policy.update", "notificationPolicy", "policy", { before, after: p });
  persist();
  return p;
}

export function outbox(actor: User, filter: { status?: string; channel?: string } = {}) {
  assertCan(actor, "integration.manage", "notification", "outbox");
  return col<Notification>("notifications")
    .filter((n) => n.channel !== "inapp" && (!filter.status || n.status === filter.status) && (!filter.channel || n.channel === filter.channel))
    .slice()
    .reverse();
}

/** Manual retry of a failed notification – allowed up to integrationMaxRetries manual retries. */
export function retryNotification(actor: User, id: string) {
  assertCan(actor, "integration.manage", "notification", id);
  const n = find<Notification>("notifications", id) ?? fail("الإشعار غير موجود", "Notification not found");
  if (n.status !== "failed") fail("يمكن إعادة إرسال الإشعارات الفاشلة فقط", "Only failed notifications can be retried");
  const m = n as Notification & { manualRetries?: number };
  const max = getSettings().integrationMaxRetries;
  if ((m.manualRetries ?? 0) >= max) fail("تم بلوغ الحد الأقصى لإعادة المحاولة", "Retry limit reached");
  m.manualRetries = (m.manualRetries ?? 0) + 1;
  n.status = "queued";
  deliverQueued();
  audit(actor.id, "notification.retry", "notification", id, { after: { status: n.status, attempts: n.attempts } });
  return n;
}
registerJob("notify.deliver", deliverQueued);

// ======================================================================= demo
registerDemo("integrations", () => {
  const emp = getUser("u-emp1")!;
  const r1 = processInboundEmail({
    messageId: "<demo-1@bcare.example>", from: `Amer Alaliani <${emp.email}>`, subject: "Excel keeps crashing",
    body: "Hello,\nExcel crashes whenever I open the monthly claims workbook.\nThanks",
  });
  if (r1.ticketId) {
    processInboundEmail({
      messageId: "<demo-2@bcare.example>", from: emp.email, subject: `RE: [${r1.ticketId}] Excel keeps crashing`,
      body: "It also happens with smaller files.\n\n> previous message quoted", headers: { "In-Reply-To": "<demo-1@bcare.example>" },
    });
  }
  processInboundEmail({ messageId: "<demo-3@external.example>", from: "someone@external.example", subject: "Please reset my password", body: "I am a vendor." });
  receiveEvent("wrong-key", "hr", { eventId: "HR-EVT-0", type: "employee.updated" }); // rejected: unauthorized
  receiveEvent("dev-hr-key", "hr", { eventId: "HR-EVT-1", type: "employee.updated", employeeNo: emp.employeeNo, simulateFailures: 1 });
  retryFailedEvents();
});

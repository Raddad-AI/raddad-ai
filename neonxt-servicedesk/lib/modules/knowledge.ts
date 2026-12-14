/**
 * Knowledge management (BR-07-03): draft → review → approved → published to an audience
 * (all employees / IT staff only) → search & link to tickets → archive. Reviewer ≠ author.
 */
import { col, find, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can, isStaff } from "../rbac";
import { fail } from "../errors";
import { notify } from "../notify";
import { getUser, userName, usersWithGroup } from "../directory";
import { registerDataset } from "../registry";
import { registerAttachmentViewer } from "./attachments";
import type { User } from "../types";
import { getTicket, logEvent, canView as canViewTicket } from "./tickets";
import { registerDemo } from "../seed/demo";

export type KbStatus = "draft" | "review" | "approved" | "published" | "archived";
export type KbAudience = "all" | "it";
export interface KbArticle {
  id: string;
  title: string;
  body: string;
  category: string;
  tags: string[];
  status: KbStatus;
  audience: KbAudience;
  authorId: string;
  reviewerId?: string;
  reviewNote?: string;
  version: number;
  problemId?: string;
  linkedTicketIds: string[];
  history: { at: string; byId: string; action: string; version: number; note?: string }[];
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  views: number;
}

export const articles = () => col<KbArticle>("kbArticles");
export const getArticle = (id?: string) => find<KbArticle>("kbArticles", id);
const must = (id: string) => getArticle(id) ?? fail("المقال غير موجود", "Article not found");

/** Employees see only published articles for their audience; knowledge staff also see drafts. */
export function canRead(user: User, a: KbArticle) {
  if (can(user, "kb.write") || can(user, "kb.approve")) return true;
  if (!can(user, "kb.read")) return false;
  return a.status === "published" && (a.audience === "all" || isStaff(user));
}
export function visibleArticles(user: User) {
  return articles().filter((a) => canRead(user, a));
}
export function search(user: User, q: string, opts: { publishedOnly?: boolean } = {}) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  return visibleArticles(user)
    .filter((a) => !opts.publishedOnly || a.status === "published")
    .map((a) => {
      const hay = `${a.title} ${a.tags.join(" ")} ${a.category} ${a.body}`.toLowerCase();
      const score = terms.reduce((s, t) => s + (a.title.toLowerCase().includes(t) ? 3 : 0) + (hay.includes(t) ? 1 : 0), 0);
      return { a, score };
    })
    .filter((x) => !terms.length || x.score > 0)
    .sort((x, y) => y.score - x.score || y.a.updatedAt.localeCompare(x.a.updatedAt))
    .map((x) => x.a);
}

function log(a: KbArticle, actor: User, action: string, note?: string) {
  a.history.push({ at: nowIso(), byId: actor.id, action, version: a.version, note });
  a.updatedAt = nowIso();
}

export function createArticle(actor: User, input: { title: string; body: string; category?: string; tags?: string[]; audience?: KbAudience; problemId?: string }) {
  assertCan(actor, "kb.write", "kb", "new");
  if (!input.title?.trim() || !input.body?.trim()) fail("العنوان والمحتوى مطلوبان", "Title and content are required");
  const now = nowIso();
  const a: KbArticle = {
    id: nextId("KB"), title: input.title.trim(), body: input.body.trim(), category: input.category?.trim() || "General", tags: (input.tags ?? []).map((t) => t.trim()).filter(Boolean),
    status: "draft", audience: input.audience ?? "it", authorId: actor.id, version: 1, problemId: input.problemId, linkedTicketIds: [], history: [], createdAt: now, updatedAt: now, views: 0,
  };
  articles().push(a);
  log(a, actor, "created");
  audit(actor.id, "kb.create", "kb", a.id, { after: { title: a.title, audience: a.audience } });
  persist();
  return a;
}

/** Editing a published/approved article starts a new draft version (it must be reviewed again). */
export function updateArticle(actor: User, id: string, patch: { title?: string; body?: string; category?: string; tags?: string[]; audience?: KbAudience }) {
  const a = must(id);
  assertCan(actor, "kb.write", "kb", id);
  if (a.status === "archived") fail("المقال مؤرشف", "Article is archived");
  if (a.status === "review") fail("المقال قيد المراجعة", "Article is under review");
  const before = { title: a.title, body: a.body, status: a.status, version: a.version };
  if (patch.title !== undefined) { if (!patch.title.trim()) fail("العنوان مطلوب", "Title is required"); a.title = patch.title.trim(); }
  if (patch.body !== undefined) { if (!patch.body.trim()) fail("المحتوى مطلوب", "Content is required"); a.body = patch.body.trim(); }
  if (patch.category !== undefined) a.category = patch.category.trim() || "General";
  if (patch.tags) a.tags = patch.tags.map((t) => t.trim()).filter(Boolean);
  if (patch.audience) a.audience = patch.audience;
  if (a.status !== "draft") { a.status = "draft"; a.version += 1; }
  log(a, actor, "edited");
  audit(actor.id, "kb.update", "kb", a.id, { before, after: { title: a.title, status: a.status, version: a.version } });
  persist();
}

export function submitForReview(actor: User, id: string) {
  const a = must(id);
  assertCan(actor, "kb.write", "kb", id);
  if (a.status !== "draft") fail("يمكن إرسال المسودات فقط للمراجعة", "Only drafts can be submitted for review");
  a.status = "review";
  log(a, actor, "submitted");
  audit(actor.id, "kb.submit", "kb", a.id, { after: { status: "review" } });
  notify(usersWithGroup("it_manager").map((u) => u.id), "kb.review", `Article for review: ${a.id}`, a.title, { link: `/kb/${a.id}` });
  persist();
}

export function reviewArticle(actor: User, id: string, decision: "approve" | "reject", note: string) {
  const a = must(id);
  assertCan(actor, "kb.approve", "kb", id);
  if (a.status !== "review") fail("المقال ليس قيد المراجعة", "Article is not under review");
  if (a.authorId === actor.id) fail("لا يمكن للكاتب مراجعة مقاله", "Authors cannot review their own article");
  if (decision === "reject" && !note?.trim()) fail("سبب الإرجاع مطلوب", "A reason is required to return the article");
  a.status = decision === "approve" ? "approved" : "draft";
  a.reviewerId = actor.id;
  a.reviewNote = note?.trim() || undefined;
  log(a, actor, decision === "approve" ? "approved" : "returned", note);
  audit(actor.id, `kb.review.${decision}`, "kb", a.id, { after: { status: a.status, note } });
  notify([a.authorId], "kb.reviewed", `Article ${a.id} ${decision === "approve" ? "approved" : "returned"}`, note || a.title, { link: `/kb/${a.id}` });
  persist();
}

export function publishArticle(actor: User, id: string, audience: KbAudience) {
  const a = must(id);
  assertCan(actor, "kb.approve", "kb", id);
  if (a.status !== "approved") fail("لا يمكن النشر قبل اعتماد المراجعة", "An article must be approved before publishing");
  if (!["all", "it"].includes(audience)) fail("الجمهور غير صالح", "Invalid audience");
  a.status = "published";
  a.audience = audience;
  a.publishedAt = nowIso();
  log(a, actor, "published", audience);
  audit(actor.id, "kb.publish", "kb", a.id, { after: { audience, version: a.version } });
  persist();
}

export function archiveArticle(actor: User, id: string, reason: string) {
  const a = must(id);
  assertCan(actor, "kb.approve", "kb", id);
  if (a.status === "archived") fail("المقال مؤرشف مسبقًا", "Already archived");
  if (!reason?.trim()) fail("سبب الأرشفة مطلوب", "An archive reason is required");
  const before = { status: a.status };
  a.status = "archived";
  log(a, actor, "archived", reason);
  audit(actor.id, "kb.archive", "kb", a.id, { before, after: { status: "archived", reason } });
  persist();
}

/** Link a published article to a ticket (incident/request/change) the actor can see. */
export function linkToTicket(actor: User, id: string, ticketId: string) {
  const a = must(id);
  assertCan(actor, "kb.read", "kb", id);
  if (!isStaff(actor)) fail("الربط متاح لموظفي التقنية", "Only IT staff can link articles");
  if (a.status !== "published") fail("يمكن ربط المقالات المنشورة فقط", "Only published articles can be linked");
  const t = getTicket(ticketId);
  if (!t || !canViewTicket(actor, t)) fail("التذكرة غير موجودة أو غير مصرح بها", "Ticket not found or not authorized");
  if (!a.linkedTicketIds.includes(t.id)) a.linkedTicketIds.push(t.id);
  if (!t.links.some((l) => l.type === "kb" && l.id === a.id)) t.links.push({ type: "kb", id: a.id });
  logEvent(t.id, actor.id, "linked", { note: `kb:${a.id}` });
  log(a, actor, "linked", t.id);
  audit(actor.id, "kb.link", "kb", a.id, { after: { ticketId: t.id } });
  persist();
}

export function recordView(user: User, id: string) {
  const a = getArticle(id);
  if (a && canRead(user, a) && a.status === "published") { a.views += 1; persist(); }
}

registerAttachmentViewer("kb", (u, id) => { const a = getArticle(id); return !!a && canRead(u, a); });

registerDataset({
  key: "itsm.kb", labelAr: "مقالات المعرفة", labelEn: "Knowledge articles", permission: "kb.read",
  columns: [
    { key: "id", labelAr: "الرقم", labelEn: "ID", type: "string" }, { key: "title", labelAr: "العنوان", labelEn: "Title", type: "string" },
    { key: "status", labelAr: "الحالة", labelEn: "Status", type: "string" }, { key: "audience", labelAr: "الجمهور", labelEn: "Audience", type: "string" },
    { key: "author", labelAr: "الكاتب", labelEn: "Author", type: "string" }, { key: "version", labelAr: "الإصدار", labelEn: "Version", type: "number" },
    { key: "linkedTickets", labelAr: "تذاكر مرتبطة", labelEn: "Linked tickets", type: "number" }, { key: "views", labelAr: "المشاهدات", labelEn: "Views", type: "number" },
  ],
  rows: (user) => visibleArticles(user).map((a) => ({ id: a.id, title: a.title, status: a.status, audience: a.audience, author: userName(a.authorId, "en"), version: a.version, linkedTickets: a.linkedTicketIds.length, views: a.views })),
  link: (r) => `/kb/${r.id}`,
});

registerDemo("kb", () => {
  const u = (id: string) => getUser(id)!;
  const a = createArticle(u("u-sp1"), { title: "Fix: Outlook cannot connect (expired token)", body: "1. Close Outlook.\n2. Open Credential Manager and remove entries starting with MicrosoftOffice.\n3. Restart Outlook and sign in again.", category: "Email", tags: ["outlook", "email", "token"], audience: "all" });
  submitForReview(u("u-sp1"), a.id);
  reviewArticle(u("u-supmgr"), a.id, "approve", "Clear and accurate");
  publishArticle(u("u-supmgr"), a.id, "all");
  const outlook = col<any>("tickets").find((t) => t.subject === "Outlook not connecting");
  if (outlook) linkToTicket(u("u-sp1"), a.id, outlook.id);
  const b = createArticle(u("u-sp3"), { title: "Workaround: firewall HA failover for VPN outage", body: "Fail over to the secondary node from the management console, then clear stale VPN sessions. IT staff only.", category: "Network", tags: ["vpn", "firewall", "known-error"], audience: "it" });
  submitForReview(u("u-sp3"), b.id);
  reviewArticle(u("u-infmgr"), b.id, "approve", "OK");
  publishArticle(u("u-infmgr"), b.id, "it");
  createArticle(u("u-sp4"), { title: "Draft: rotating SSL certificates on the load balancer", body: "Work in progress.", category: "Infrastructure", tags: ["ssl"] });
});

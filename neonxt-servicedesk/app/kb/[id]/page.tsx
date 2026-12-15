import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can, isStaff } from "@/lib/rbac";
import * as K from "@/lib/modules/knowledge";
import { visibleTickets } from "@/lib/modules/tickets";
import { userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Notice, Req } from "@/components/ui";

export default async function Article({ params, searchParams }: { params: { id: string }; searchParams: { edit?: string } }) {
  await syncDb();
  const user = requireUser("kb.read");
  const { t, lang, calendar } = i18n();
  const a = K.getArticle(params.id);
  if (!a) notFound();
  if (!K.canRead(user, a)) return <Notice tone="error">{t("هذا المقال غير متاح لك", "This article is not available to you")}</Notice>;
  K.recordView(user, a.id);
  const back = `/kb/${a.id}`;
  const writer = can(user, "kb.write");
  const approver = can(user, "kb.approve");
  const ok = lang === "ar" ? "تم" : "Done";
  async function save(fd: FormData) { "use server"; await run(back, (u) => K.updateArticle(u, params.id, { title: str(fd, "title"), body: str(fd, "body"), category: str(fd, "category"), tags: str(fd, "tags").split(","), audience: str(fd, "audience") === "all" ? "all" : "it" }), ok); }
  async function submit() { "use server"; await run(back, (u) => K.submitForReview(u, params.id), ok); }
  async function review(fd: FormData) { "use server"; await run(back, (u) => K.reviewArticle(u, params.id, str(fd, "decision") === "approve" ? "approve" : "reject", str(fd, "note")), ok); }
  async function publish(fd: FormData) { "use server"; await run(back, (u) => K.publishArticle(u, params.id, str(fd, "audience") === "all" ? "all" : "it"), ok); }
  async function archive(fd: FormData) { "use server"; await run(back, (u) => K.archiveArticle(u, params.id, str(fd, "reason")), ok); }
  async function link(fd: FormData) { "use server"; await run(back, (u) => K.linkToTicket(u, params.id, str(fd, "ticketId")), ok); }
  return (
    <div>
      <PageHeader code="07" title={a.title} subtitle={`${a.id} · v${a.version} · ${a.category} · ${userName(a.authorId, lang)}`}
        actions={<><Badge tone={a.status === "published" ? "published" : "draft"}>{a.status}</Badge><Badge tone="Normal">{a.audience === "all" ? t("جميع الموظفين", "All employees") : t("موظفو التقنية", "IT staff")}</Badge></>} />
      {a.reviewNote && a.status === "draft" && <Notice tone="warn">{t("ملاحظة المراجع", "Reviewer note")}: {a.reviewNote}</Notice>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={<>{t("المحتوى", "Content")}<Req ids="BR-07-03" /></>}>
          {searchParams.edit && writer ? (
            <form action={save} className="space-y-2">
              <input name="title" className="input" defaultValue={a.title} />
              <textarea name="body" className="input min-h-[220px]" defaultValue={a.body} />
              <div className="grid gap-2 sm:grid-cols-3"><input name="category" className="input" defaultValue={a.category} /><input name="tags" className="input" defaultValue={a.tags.join(", ")} />
                <select name="audience" className="input" defaultValue={a.audience}><option value="it">{t("موظفو التقنية", "IT staff")}</option><option value="all">{t("جميع الموظفين", "All employees")}</option></select></div>
              <p className="text-xs text-slate-500">{t("تعديل مقال منشور ينشئ إصدارًا جديدًا يتطلب المراجعة.", "Editing a published article creates a new version that must be reviewed.")}</p>
              <button className="btn-primary">{t("حفظ", "Save")}</button>
            </form>) : <div className="whitespace-pre-wrap text-sm leading-7">{a.body}</div>}
          <div className="mt-3 flex flex-wrap gap-1">{a.tags.map((x) => <span key={x} className="rounded bg-slate-100 px-2 text-xs">#{x}</span>)}</div>
        </Card>
        <div className="space-y-4">
          {(writer || approver) && (
            <Card title={t("سير العمل", "Workflow")}>
              <div className="space-y-2">
                {writer && a.status !== "archived" && a.status !== "review" && !searchParams.edit && <Link href={`${back}?edit=1`} className="btn-secondary btn-sm">{t("تعديل", "Edit")}</Link>}
                {writer && a.status === "draft" && <form action={submit}><button className="btn-primary btn-sm">{t("إرسال للمراجعة", "Submit for review")}</button></form>}
                {approver && a.status === "review" && a.authorId !== user.id && (
                  <form action={review} className="space-y-2"><input name="note" className="input" placeholder={t("ملاحظة", "Note")} />
                    <div className="flex gap-2"><button name="decision" value="approve" className="btn-primary btn-sm">{t("اعتماد", "Approve")}</button><button name="decision" value="reject" className="btn-danger btn-sm">{t("إرجاع", "Return")}</button></div></form>)}
                {approver && a.status === "approved" && (
                  <form action={publish} className="flex gap-2"><select name="audience" className="input" defaultValue={a.audience}><option value="it">{t("موظفو التقنية", "IT staff")}</option><option value="all">{t("جميع الموظفين", "All employees")}</option></select><button className="btn-primary btn-sm">{t("نشر", "Publish")}</button></form>)}
                {approver && a.status !== "archived" && <form action={archive} className="flex gap-2"><input name="reason" className="input" placeholder={t("سبب الأرشفة", "Archive reason")} /><button className="btn-secondary btn-sm">{t("أرشفة", "Archive")}</button></form>}
              </div>
            </Card>)}
          {isStaff(user) && (
            <Card title={t("التذاكر المرتبطة", "Linked tickets")}>
              <ul className="space-y-1 text-sm">{a.linkedTicketIds.map((id) => <li key={id}><Link className="link" href={`/tickets/${id}`}>{id}</Link></li>)}</ul>
              {a.status === "published" && (
                <form action={link} className="mt-2 flex gap-1"><select name="ticketId" className="input" required><option value="">…</option>{visibleTickets(user).filter((x) => !a.linkedTicketIds.includes(x.id)).slice(0, 200).map((x) => <option key={x.id} value={x.id}>{x.id} · {x.subject}</option>)}</select><button className="btn-secondary btn-sm">{t("ربط", "Link")}</button></form>)}
            </Card>)}
          {(writer || approver) && (
            <Card title={t("السجل", "History")}><ul className="space-y-1 text-xs">{[...a.history].reverse().map((h, i) => <li key={i}>{fmtDate(h.at, lang, calendar)} · v{h.version} · {userName(h.byId, lang)} · {h.action} {h.note ? `– ${h.note}` : ""}</li>)}</ul></Card>)}
        </div>
      </div>
    </div>
  );
}

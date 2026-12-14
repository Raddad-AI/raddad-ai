import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import * as T from "@/lib/modules/tickets";
import * as I from "@/lib/modules/incidents";
import { cis, getCi, affectedServicesOfTicket } from "@/lib/modules/cmdb";
import { problems } from "@/lib/modules/problems";
import { articles, linkToTicket } from "@/lib/modules/knowledge";
import { changes } from "@/lib/modules/changes";
import { can } from "@/lib/rbac";
import { users, userName } from "@/lib/directory";
import { fmtDate, fmtMinutes, label } from "@/lib/i18n";
import { PageHeader, Card, Badge, KV, Notice, Req, Empty } from "@/components/ui";
import { TERMINAL_STATUSES } from "@/lib/types";

export default function IncidentWorkspace({ params }: { params: { id: string } }) {
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const tk = T.getTicket(params.id);
  if (!tk || tk.kind !== "incident") notFound();
  if (!T.canView(user, tk)) return <Notice tone="error">{t("ليس لديك صلاحية على هذا الحادث", "You are not authorized to view this incident")}</Notice>;
  const inc = tk.incident ?? { detectedAt: tk.createdAt, affectedCiIds: [] };
  const back = `/incidents/${tk.id}`;
  const staff = can(user, "incident.manage");
  const isMgr = can(user, "incident.major");
  const isLead = inc.majorLeadId === user.id;
  const open = !TERMINAL_STATUSES.includes(tk.status);
  const impact = affectedServicesOfTicket(tk);
  const children = I.childIncidents(tk.id);
  const candidates = I.incidents().filter((x) => x.id !== tk.id && !x.incident?.isMajor && !x.incident?.parentMajorId && !TERMINAL_STATUSES.includes(x.status));
  const leads = users().filter((u) => u.status === "active" && can(u, "incident.manage"));
  const mttr = I.mttrMinutes(tk);

  async function restore(fd: FormData) { "use server"; await run(back, (u) => I.recordRestoration(u, params.id, str(fd, "restoredAt") || undefined, str(fd, "note")), lang === "ar" ? "تم تسجيل الاستعادة وإيقاف عداد الاستعادة" : "Restoration recorded; restore clock stopped"); }
  async function setCis(fd: FormData) { "use server"; await run(back, (u) => I.setAffectedCis(u, params.id, fd.getAll("ciIds").map(String)), lang === "ar" ? "تم التحديث" : "Updated"); }
  async function detected(fd: FormData) { "use server"; await run(back, (u) => I.setDetectedAt(u, params.id, str(fd, "detectedAt")), lang === "ar" ? "تم التحديث" : "Updated"); }
  async function major(fd: FormData) { "use server"; await run(back, (u) => I.declareMajor(u, params.id, { leadId: str(fd, "leadId"), ciIds: fd.getAll("ciIds").map(String), reason: str(fd, "reason") }), lang === "ar" ? "تم إعلان حادث رئيسي وإشعار المعنيين" : "Major incident declared; stakeholders notified"); }
  async function child(fd: FormData) { "use server"; await run(back, (u) => I.linkChild(u, params.id, str(fd, "childId")), lang === "ar" ? "تم ربط الحادث الفرعي" : "Child incident linked"); }
  async function update(fd: FormData) { "use server"; await run(back, (u) => I.stakeholderUpdate(u, params.id, str(fd, "text")), lang === "ar" ? "تم إرسال التحديث" : "Update sent"); }
  async function pir(fd: FormData) { "use server"; await run(back, (u) => I.completePir(u, params.id, { summary: str(fd, "summary"), rootCause: str(fd, "rootCause"), actions: str(fd, "actions") }), lang === "ar" ? "اكتملت المراجعة بعد الحادث" : "PIR completed"); }
  async function link(fd: FormData) {
    "use server";
    await run(back, (u) => {
      const type = str(fd, "type") as "problem" | "change" | "kb";
      const id = str(fd, "targetId");
      if (type === "kb") linkToTicket(u, id, params.id);
      else I.linkIncident(u, params.id, type, id);
    }, lang === "ar" ? "تم الربط (دون إغلاق السجل المرتبط)" : "Linked (the linked record is not closed)");
  }

  const ciOptions = cis().filter((c) => c.status === "active");
  return (
    <div>
      <PageHeader code="06" title={`${tk.id} · ${tk.subject}`} subtitle={`${label(tk.status, lang)} · ${tk.priority} · ${userName(tk.assigneeId, lang)}`}
        actions={<Link href={`/tickets/${tk.id}`} className="btn-secondary">{t("تفاصيل التذكرة والإجراءات", "Ticket detail & actions")}</Link>} />
      {inc.isMajor && <Notice tone="error"><b>{t("حادث رئيسي", "MAJOR INCIDENT")}</b> · {t("القائد", "Lead")}: {userName(inc.majorLeadId, lang)} · {t("أُعلن", "Declared")} {fmtDate(inc.declaredAt, lang, calendar)}
        {!inc.pir?.completedAt && <> · {t("الإغلاق محجوب حتى اكتمال المراجعة بعد الحادث", "Closure blocked until the PIR is complete")}</>}</Notice>}
      {inc.parentMajorId && <Notice tone="warn">{t("هذا الحادث جزء من الحادث الرئيسي", "This incident is part of major incident")} <Link className="link" href={`/incidents/${inc.parentMajorId}`}>{inc.parentMajorId}</Link></Notice>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={<>{t("الأوقات", "Timeline")}<Req ids="BR-06-01 · Flow 11" /></>}>
            <KV items={[
              [t("وقت الاكتشاف", "Detected at"), fmtDate(inc.detectedAt, lang, calendar)],
              [t("وقت الاستعادة", "Restored at"), inc.restoredAt ? fmtDate(inc.restoredAt, lang, calendar) : <Badge tone="Pending">{t("لم تُستعد", "Not restored")}</Badge>],
              [t("زمن الاستعادة", "Time to restore"), mttr !== undefined ? fmtMinutes(mttr, lang) : "—"],
              [t("وقت الحل", "Resolved at"), fmtDate(tk.resolvedAt, lang, calendar)],
              [t("وقت الإغلاق", "Closed at"), fmtDate(tk.closedAt, lang, calendar)],
              [t("القناة", "Channel"), tk.channel],
            ]} />
            {tk.resolution && <p className="mt-3 text-sm"><b>{t("الحل", "Resolution")}:</b> {tk.resolution}</p>}
            {staff && open && !inc.restoredAt && (
              <form action={restore} className="mt-4 grid gap-2 sm:grid-cols-3">
                <input type="datetime-local" name="restoredAt" className="input" />
                <input name="note" className="input" placeholder={t("كيف تمت الاستعادة؟", "How was service restored?")} />
                <button className="btn-primary">{t("تسجيل الاستعادة", "Record restoration")}</button>
              </form>)}
            {staff && open && (
              <form action={detected} className="mt-2 flex gap-2"><input type="datetime-local" name="detectedAt" className="input" /><button className="btn-secondary btn-sm">{t("تصحيح وقت الاكتشاف", "Correct detection time")}</button></form>)}
          </Card>

          <Card title={<>{t("الخدمات وعناصر التكوين المتأثرة", "Affected services & CIs")}<Req ids="BR-06-01 · BR-10-02" /></>}>
            <div className="mb-2 flex flex-wrap gap-1">{inc.affectedCiIds.map((c) => <Link key={c} href={`/cmdb/${c}`} className="rounded bg-slate-100 px-2 py-0.5 text-xs">{getCi(c)?.name ?? c}</Link>)}{!inc.affectedCiIds.length && <span className="text-sm text-slate-500">—</span>}</div>
            <div className="text-xs font-semibold text-slate-500">{t("خدمات قد تتأثر", "Potentially affected services")}</div>
            <ul className="mt-1 text-sm">{impact.services.map((s) => <li key={s.ci.id}>{s.ci.name} {s.unknown && <Badge tone="Pending">{t("غير معروف", "Unknown")}</Badge>}</li>)}{!impact.services.length && <li className="text-slate-500">—</li>}</ul>
            {staff && open && (
              <form action={setCis} className="mt-3 flex gap-2">
                <select name="ciIds" multiple className="input min-h-[100px]" defaultValue={inc.affectedCiIds}>{ciOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <button className="btn-secondary btn-sm self-end">{t("حفظ", "Save")}</button>
              </form>)}
          </Card>

          {inc.isMajor && (
            <Card title={<>{t("الحوادث الفرعية والتحديثات", "Child incidents & stakeholder updates")}<Req ids="BR-06-02 · Flow 12" /></>}>
              {children.length ? <ul className="mb-3 text-sm">{children.map((c) => <li key={c.id}><Link className="link" href={`/incidents/${c.id}`}>{c.id}</Link> · {c.subject} · <Badge>{label(c.status, lang)}</Badge></li>)}</ul> : <Empty>{t("لا توجد حوادث فرعية", "No child incidents")}</Empty>}
              {staff && open && (
                <form action={child} className="my-3 flex gap-2">
                  <select name="childId" className="input" required><option value="">{t("اختر حادثًا لربطه…", "Select an incident to link…")}</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.subject}</option>)}</select>
                  <button className="btn-secondary btn-sm">{t("ربط كفرعي", "Link as child")}</button>
                </form>)}
              <ul className="space-y-2 text-sm">{(inc.stakeholderUpdates ?? []).map((x, i) => <li key={i} className="rounded bg-slate-50 p-2"><div className="text-xs text-slate-500">{fmtDate(x.at, lang, calendar)} · {userName(x.byId, lang)}</div>{x.text}</li>)}</ul>
              {(isLead || isMgr) && tk.status !== "Closed" && (
                <form action={update} className="mt-3 flex gap-2"><input name="text" className="input" placeholder={t("تحديث للمعنيين…", "Stakeholder update…")} required /><button className="btn-primary btn-sm">{t("إرسال", "Send")}</button></form>)}
            </Card>)}

          {inc.isMajor && (
            <Card title={<>{t("المراجعة بعد الحادث (PIR)", "Post-incident review (PIR)")}<Req ids="BR-06-02" /></>}>
              {inc.pir?.completedAt ? <KV items={[[t("اكتملت", "Completed"), `${fmtDate(inc.pir.completedAt, lang, calendar)} · ${userName(inc.pir.byId, lang)}`], [t("الملخص", "Summary"), inc.pir.summary], [t("السبب الجذري", "Root cause"), inc.pir.rootCause], [t("الإجراءات", "Actions"), inc.pir.actions]]} />
                : (isLead || isMgr) ? (
                  <form action={pir} className="space-y-2">
                    <textarea name="summary" className="input" placeholder={t("الملخص", "Summary")} required />
                    <textarea name="rootCause" className="input" placeholder={t("السبب الجذري", "Root cause")} required />
                    <textarea name="actions" className="input" placeholder={t("الإجراءات التصحيحية", "Follow-up actions")} required />
                    <button className="btn-primary">{t("إكمال المراجعة", "Complete PIR")}</button>
                    {!inc.restoredAt && <p className="text-xs text-amber-700">{t("تتطلب استعادة الخدمة أولاً", "Requires the service to be restored first")}</p>}
                  </form>) : <Empty>{t("لم تكتمل بعد", "Not completed yet")}</Empty>}
            </Card>)}
        </div>

        <div className="space-y-4">
          {isMgr && open && !inc.isMajor && !inc.parentMajorId && tk.status !== "Resolved" && (
            <Card title={<>{t("إعلان حادث رئيسي", "Declare major incident")}<Req ids="BR-06-02" /></>}>
              <form action={major} className="space-y-2">
                <select name="leadId" className="input" required><option value="">{t("قائد الحادث…", "Incident lead…")}</option>{leads.map((u) => <option key={u.id} value={u.id}>{lang === "ar" ? u.nameAr : u.nameEn}</option>)}</select>
                <select name="ciIds" multiple className="input min-h-[90px]">{ciOptions.filter((c) => c.type === "business_service").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <input name="reason" className="input" placeholder={t("السبب", "Reason")} required />
                <button className="btn-danger w-full">{t("إعلان", "Declare")}</button>
              </form>
            </Card>)}
          <Card title={<>{t("الروابط", "Links")}<Req ids="BR-06-03" /></>}>
            <ul className="mb-3 space-y-1 text-sm">{tk.links.map((l, i) => <li key={i}><Badge tone="Normal">{l.type}</Badge> <Link className="link" href={l.type === "problem" ? `/problems/${l.id}` : l.type === "kb" ? `/kb/${l.id}` : l.type === "change" ? `/changes/${l.id}` : `/incidents/${l.id}`}>{l.id}</Link></li>)}{!tk.links.length && <li className="text-slate-500">—</li>}</ul>
            <p className="mb-2 text-xs text-slate-500">{t("الربط لا يغلق المشكلة أو التغيير أو المقال تلقائيًا.", "Linking never closes the problem, change or article automatically.")}</p>
            {staff && (
              <form action={link} className="space-y-2">
                <select name="type" className="input"><option value="problem">{t("مشكلة", "Problem")}</option><option value="change">{t("تغيير", "Change")}</option><option value="kb">{t("مقال معرفة", "KB article")}</option></select>
                <input name="targetId" className="input" list="link-targets" placeholder="PRB-… / CHG-… / KB-…" required />
                <datalist id="link-targets">{[...problems().filter((p) => p.status !== "Closed").map((p) => [p.id, p.title]), ...changes().map((c) => [c.id, c.subject]), ...articles().filter((a) => a.status === "published").map((a) => [a.id, a.title])].map(([id, n]) => <option key={id} value={id}>{n}</option>)}</datalist>
                <button className="btn-secondary btn-sm">{t("ربط", "Link")}</button>
              </form>)}
          </Card>
        </div>
      </div>
    </div>
  );
}

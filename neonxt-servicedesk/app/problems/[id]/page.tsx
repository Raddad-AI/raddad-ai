import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser, i18n, run, str, getLang } from "@/lib/session";
import { can } from "@/lib/rbac";
import * as P from "@/lib/modules/problems";
import { incidents } from "@/lib/modules/incidents";
import { changes } from "@/lib/modules/changes";
import { articles } from "@/lib/modules/knowledge";
import { getCi } from "@/lib/modules/cmdb";
import { getTicket } from "@/lib/modules/tickets";
import { completeTask, startTask } from "@/lib/modules/tasks";
import { users, userName } from "@/lib/directory";
import { fmtDate, label } from "@/lib/i18n";
import { PageHeader, Card, Badge, KV, Notice, Req, Empty } from "@/components/ui";

/** Success message, resolved at action time (a captured local function cannot be serialized into a server action). */
function done(m: string) {
  return getLang() === "ar" ? "تم" : m;
}

const FLOW = ["Open", "Investigating", "KnownError", "FixVerification", "Closed"];

export default async function ProblemDetail({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser();
  if (!P.canViewProblems(user)) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const p = P.getProblem(params.id);
  if (!p) notFound();
  const back = `/problems/${p.id}`;
  const edit = can(user, "problem.manage") && p.status !== "Closed";
  const actions = P.correctiveActions(p.id);
  const staff = users().filter((u) => u.status === "active" && can(u, "task.work"));

  async function analysis(fd: FormData) { "use server"; await run(back, (u) => P.updateAnalysis(u, params.id, { rootCause: str(fd, "rootCause"), workaround: str(fd, "workaround"), permanentFix: str(fd, "permanentFix"), knownError: fd.get("knownError") === "on" }), done("Saved")); }
  async function linkInc(fd: FormData) { "use server"; await run(back, (u) => P.linkIncident(u, params.id, str(fd, "incidentId")), done("Linked")); }
  async function linkChg(fd: FormData) { "use server"; await run(back, (u) => P.linkChange(u, params.id, str(fd, "changeId")), done("Linked")); }
  async function linkKb(fd: FormData) { "use server"; await run(back, (u) => P.linkKb(u, params.id, str(fd, "kbId")), done("Linked")); }
  async function addAction(fd: FormData) { "use server"; await run(back, (u) => P.addCorrectiveAction(u, params.id, { title: str(fd, "title"), assigneeId: str(fd, "assigneeId"), dueAt: str(fd, "dueAt") }), done("Action added")); }
  async function taskStart(fd: FormData) { "use server"; await run(back, (u) => startTask(u, str(fd, "taskId")), done("Started")); }
  async function taskDone(fd: FormData) { "use server"; await run(back, (u) => completeTask(u, str(fd, "taskId"), str(fd, "evidence")), done("Completed")); }
  async function startVerify() { "use server"; await run(back, (u) => P.startVerification(u, params.id), done("Verification started")); }
  async function verify(fd: FormData) { "use server"; await run(back, (u) => P.verifyFix(u, params.id, str(fd, "effective") === "yes", str(fd, "notes")), done("Recorded")); }
  async function close(fd: FormData) { "use server"; await run(back, (u) => P.closeProblem(u, params.id, str(fd, "note")), done("Problem closed")); }

  return (
    <div>
      <PageHeader code="07" title={`${p.id} · ${p.title}`} subtitle={`${userName(p.ownerId, lang)} · ${p.priority}`} />
      <div className="mb-4 flex flex-wrap gap-1 text-xs">{FLOW.map((s) => <span key={s} className={`rounded px-2 py-1 ${s === p.status ? "bg-brand-600 font-bold text-white" : "bg-slate-100 text-slate-500"}`}>{s}</span>)}<Req ids="Flow 13" /></div>
      {p.knownError && <Notice tone="warn"><b>{t("خطأ معروف", "Known error")}</b> · {t("الحل المؤقت", "Workaround")}: {p.workaround}</Notice>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={<>{t("تحليل السبب الجذري", "Root-cause analysis")}<Req ids="BR-07-01" /></>}>
            <p className="mb-3 whitespace-pre-wrap text-sm">{p.description}</p>
            {edit ? (
              <form action={analysis} className="space-y-2">
                <textarea name="rootCause" className="input" defaultValue={p.rootCause} placeholder={t("السبب الجذري", "Root cause")} />
                <textarea name="workaround" className="input" defaultValue={p.workaround} placeholder={t("الحل المؤقت", "Temporary workaround")} />
                <textarea name="permanentFix" className="input" defaultValue={p.permanentFix} placeholder={t("الحل الدائم", "Permanent fix")} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="knownError" defaultChecked={p.knownError} />{t("خطأ معروف", "Known error")}</label>
                <button className="btn-primary btn-sm">{t("حفظ", "Save")}</button>
              </form>) : <KV items={[[t("السبب الجذري", "Root cause"), p.rootCause], [t("الحل المؤقت", "Workaround"), p.workaround], [t("الحل الدائم", "Permanent fix"), p.permanentFix]]} />}
          </Card>
          <Card title={<>{t("الإجراءات التصحيحية", "Corrective actions")}<Req ids="BR-07-02" /></>}>
            {!actions.length ? <Empty>{t("لا توجد إجراءات", "No actions")}</Empty> : (
              <table className="table"><thead><tr><th>{t("المهمة", "Task")}</th><th>{t("المالك", "Owner")}</th><th>{t("الاستحقاق", "Due")}</th><th>{t("الحالة", "Status")}</th><th></th></tr></thead>
                <tbody>{actions.map((a) => (
                  <tr key={a.id}><td><Link className="link" href={`/tasks/${a.id}`}>{a.id}</Link> · {a.title}{a.evidence && <div className="text-xs text-slate-500">{a.evidence}</div>}</td>
                    <td className="text-xs">{userName(a.assigneeId, lang)}</td><td className="text-xs">{fmtDate(a.dueAt, lang, calendar, false)}</td><td><Badge>{label(a.status, lang)}</Badge></td>
                    <td>{a.status === "Open" && <form action={taskStart}><input type="hidden" name="taskId" value={a.id} /><button className="btn-secondary btn-sm">{t("بدء", "Start")}</button></form>}
                      {a.status === "InProgress" && <form action={taskDone} className="flex gap-1"><input type="hidden" name="taskId" value={a.id} /><input name="evidence" className="input w-32" placeholder={t("الدليل", "Evidence")} /><button className="btn-primary btn-sm">{t("إكمال", "Done")}</button></form>}</td></tr>))}</tbody></table>)}
            {edit && (
              <form action={addAction} className="mt-3 grid gap-2 sm:grid-cols-4">
                <input name="title" className="input sm:col-span-2" placeholder={t("الإجراء", "Action")} required />
                <select name="assigneeId" className="input" required><option value="">{t("المالك", "Owner")}</option>{staff.map((u) => <option key={u.id} value={u.id}>{lang === "ar" ? u.nameAr : u.nameEn}</option>)}</select>
                <input type="date" name="dueAt" className="input" required />
                <button className="btn-secondary btn-sm sm:col-span-4">{t("إضافة إجراء", "Add action")}</button>
              </form>)}
          </Card>
          <Card title={<>{t("التحقق من فعالية الحل والإغلاق", "Fix verification & closure")}<Req ids="BR-07-02" /></>}>
            <ul className="mb-3 space-y-1 text-sm">{p.verifications.map((v, i) => <li key={i}><Badge tone={v.effective ? "approved" : "rejected"}>{v.effective ? t("فعّال", "Effective") : t("غير فعّال", "Not effective")}</Badge> {fmtDate(v.at, lang, calendar)} · {userName(v.byId, lang)} · {v.notes}</li>)}</ul>
            {edit && p.status !== "FixVerification" && !p.fixVerified && <form action={startVerify}><button className="btn-secondary">{t("بدء التحقق من الحل الدائم", "Start permanent-fix verification")}</button></form>}
            {edit && p.status === "FixVerification" && !p.fixVerified && (
              <form action={verify} className="flex flex-wrap gap-2"><select name="effective" className="input w-40"><option value="yes">{t("فعّال", "Effective")}</option><option value="no">{t("غير فعّال – عودة للتحليل", "Not effective – back to RCA")}</option></select>
                <input name="notes" className="input flex-1" placeholder={t("ملاحظات التحقق", "Verification notes")} required /><button className="btn-primary">{t("تسجيل", "Record")}</button></form>)}
            {edit && p.fixVerified && <form action={close} className="flex gap-2"><input name="note" className="input" placeholder={t("ملاحظة الإغلاق", "Closure note")} /><button className="btn-primary">{t("إغلاق المشكلة", "Close problem")}</button></form>}
            {p.status === "Closed" && <Notice tone="ok">{t("أُغلقت في", "Closed on")} {fmtDate(p.closedAt, lang, calendar)} – {p.closeNote}</Notice>}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title={t("الحوادث المرتبطة", "Linked incidents")}>
            <ul className="space-y-1 text-sm">{p.incidentIds.map((id) => { const x = getTicket(id); return <li key={id}><Link className="link" href={`/incidents/${id}`}>{id}</Link> · {x?.subject} <Badge>{label(x?.status, lang)}</Badge></li>; })}</ul>
            {edit && <form action={linkInc} className="mt-2 flex gap-1"><select name="incidentId" className="input" required><option value="">…</option>{incidents().filter((x) => !p.incidentIds.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.id} · {x.subject}</option>)}</select><button className="btn-secondary btn-sm">{t("ربط", "Link")}</button></form>}
            {p.ciIds.length > 0 && <div className="mt-3 text-xs text-slate-500">CIs: {p.ciIds.map((c) => getCi(c)?.name ?? c).join("، ")}</div>}
          </Card>
          <Card title={t("التغييرات (الحل الدائم)", "Changes (permanent fix)")}>
            <ul className="space-y-1 text-sm">{p.changeIds.map((id) => <li key={id}><Link className="link" href={`/changes/${id}`}>{id}</Link> · {getTicket(id)?.subject} <Badge>{label(getTicket(id)?.status, lang)}</Badge></li>)}</ul>
            {edit && <form action={linkChg} className="mt-2 flex gap-1"><select name="changeId" className="input" required><option value="">…</option>{changes().map((x) => <option key={x.id} value={x.id}>{x.id} · {x.subject}</option>)}</select><button className="btn-secondary btn-sm">{t("ربط", "Link")}</button></form>}
            {can(user, "change.request") && <Link href="/changes/new" className="link mt-2 block text-xs">{t("طلب تغيير جديد", "Request a new change")}</Link>}
          </Card>
          <Card title={t("مقالات المعرفة", "Knowledge articles")}>
            <ul className="space-y-1 text-sm">{p.kbIds.map((id) => <li key={id}><Link className="link" href={`/kb/${id}`}>{id}</Link> · {articles().find((a) => a.id === id)?.title}</li>)}</ul>
            {edit && <form action={linkKb} className="mt-2 flex gap-1"><select name="kbId" className="input" required><option value="">…</option>{articles().filter((a) => a.status !== "archived").map((a) => <option key={a.id} value={a.id}>{a.id} · {a.title}</option>)}</select><button className="btn-secondary btn-sm">{t("ربط", "Link")}</button></form>}
            {can(user, "kb.write") && <Link href={`/kb/new?problemId=${p.id}`} className="link mt-2 block text-xs">{t("توثيق الخطأ المعروف كمقال", "Document known error as article")}</Link>}
          </Card>
          <Card title={t("السجل", "History")}>
            <ul className="space-y-1 text-xs">{[...p.history].reverse().map((h, i) => <li key={i}>{fmtDate(h.at, lang, calendar)} · {userName(h.byId, lang)} · {h.action} {h.note && `– ${h.note}`}</li>)}</ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

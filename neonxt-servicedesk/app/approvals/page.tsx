import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str } from "@/lib/session";
import { pendingFor, decide, delegations, addDelegation, actingFor, approvalRuns } from "@/lib/modules/approvals";
import { getTicket } from "@/lib/modules/tickets";
import { users, userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Empty, Req } from "@/components/ui";
import { nowIso } from "@/lib/clock";

export default async function Approvals() {
  await syncDb();
  const user = requireUser("approval.decide");
  const { t, lang, calendar } = i18n();
  const pending = pendingFor(user);
  const mine = delegations().filter((d) => d.fromUserId === user.id || d.toUserId === user.id);
  const history = approvalRuns().filter((r) => r.decisions.some((d) => d.approverId === user.id)).slice(-15).reverse();
  async function doDecide(fd: FormData) {
    "use server";
    await run("/approvals", (u) => decide(u, str(fd, "runId"), str(fd, "decision") as any, str(fd, "reason")), lang === "ar" ? "تم تسجيل القرار" : "Decision recorded");
  }
  async function doDelegate(fd: FormData) {
    "use server";
    await run("/approvals", (u) => addDelegation(u, { fromUserId: u.id, toUserId: str(fd, "toUserId"), start: new Date(str(fd, "start")).toISOString(), end: new Date(str(fd, "end")).toISOString(), reason: str(fd, "reason") }), lang === "ar" ? "تم إنشاء التفويض المؤقت" : "Temporary delegation created");
  }
  return (
    <div>
      <PageHeader code="04" title={t("الموافقات المعلقة", "Pending approvals")} subtitle={t("لا تُنفّذ الخدمة قبل اكتمال الموافقات المطلوبة؛ الرفض يتطلب سببًا ويُبلّغ المستفيد", "No fulfillment before required approvals; rejection requires a reason and notifies the requester")} />
      {actingFor(user.id).length > 0 && <div className="mb-3 text-sm text-brand-700">{t("تعمل حاليًا بالنيابة عن", "You are currently acting on behalf of")}: {actingFor(user.id).map((id) => userName(id, lang)).join("، ")}</div>}
      <Card title={<>{t("بانتظار قرارك", "Awaiting your decision")} ({pending.length})<Req ids="BR-04-02 · BR-04-03" /></>}>
        {pending.length ? (
          <div className="space-y-3">
            {pending.map((r) => {
              const tk = getTicket(r.ticketId)!;
              const st = r.ruleSnapshot.stages[r.stageIndex];
              return (
                <div key={r.id} className="rounded-md border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <Link className="link font-mono" href={`/tickets/${tk.id}`}>{tk.id}</Link> · <b>{tk.subject}</b>
                      <div className="text-xs text-slate-500">{lang === "ar" ? tk.serviceNameAr : tk.serviceNameEn} · {lang === "ar" ? tk.requesterSnapshot.nameAr : tk.requesterSnapshot.nameEn} · {fmtDate(tk.createdAt, lang, calendar)}</div>
                      <div className="text-xs">{t("المرحلة", "Stage")} {r.stageIndex + 1}/{r.ruleSnapshot.stages.length}: {lang === "ar" ? st.nameAr : st.nameEn} ({st.mode})</div>
                    </div>
                    <Badge>{tk.priority}</Badge>
                  </div>
                  <form action={doDecide} className="mt-2 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="runId" value={r.id} />
                    <input name="reason" className="input w-80" placeholder={t("ملاحظة / سبب الرفض", "Comment / rejection reason")} />
                    <button name="decision" value="approved" className="btn-primary">{t("موافقة", "Approve")}</button>
                    <button name="decision" value="rejected" className="btn-danger">{t("رفض", "Reject")}</button>
                  </form>
                </div>
              );
            })}
          </div>
        ) : <Empty>{t("لا توجد موافقات معلقة", "Nothing pending")}</Empty>}
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("التفويض المؤقت", "Temporary delegation")}<Req ids="BR-04-02" /></>}>
          <form action={doDelegate} className="grid gap-2 sm:grid-cols-2">
            <select name="toUserId" className="input sm:col-span-2" required>
              <option value="">{t("فوّض إلى…", "Delegate to…")}</option>
              {users().filter((u) => u.id !== user.id && u.roles.includes("approver")).map((u) => <option key={u.id} value={u.id}>{lang === "ar" ? u.nameAr : u.nameEn}</option>)}
            </select>
            <input type="date" name="start" required className="input" defaultValue={nowIso().slice(0, 10)} />
            <input type="date" name="end" required className="input" />
            <input name="reason" required className="input sm:col-span-2" placeholder={t("السبب (إجازة…)", "Reason (leave…)")} />
            <button className="btn-primary sm:col-span-2">{t("إنشاء تفويض", "Create delegation")}</button>
          </form>
          <ul className="mt-3 space-y-1 text-xs">{mine.map((d) => <li key={d.id}>{userName(d.fromUserId, lang)} → {userName(d.toUserId, lang)} · {d.start.slice(0, 10)} – {d.end.slice(0, 10)} · {d.reason}</li>)}</ul>
        </Card>
        <Card title={t("قراراتي الأخيرة", "My recent decisions")}>
          {history.length ? <ul className="space-y-1 text-sm">{history.map((r) => { const d = r.decisions.filter((x) => x.approverId === user.id).pop()!; return <li key={r.id}><Link className="link font-mono" href={`/tickets/${r.ticketId}`}>{r.ticketId}</Link> · <Badge tone={d.decision}>{d.decision}</Badge> · {fmtDate(d.at, lang, calendar)}</li>; })}</ul> : <Empty>{t("لا يوجد", "None")}</Empty>}
        </Card>
      </div>
    </div>
  );
}

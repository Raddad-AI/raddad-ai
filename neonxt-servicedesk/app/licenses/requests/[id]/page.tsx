import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate, fmtMoney, label } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import { getTicket } from "@/lib/modules/tickets";
import { purchases, getPurchase } from "@/lib/modules/vendors";
import * as L from "@/lib/modules/licenses";
import { PageHeader, Card, Badge, Req, KV, Notice } from "@/components/ui";

export default async function RequestPage({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const r = L.getRequest(params.id);
  if (!r) notFound();
  if (!can(user, "license.view") && r.requesterId !== user.id && r.userId !== user.id) redirect("/forbidden");
  const back = `/licenses/requests/${r.id}`;
  const tk = getTicket(r.ticketId);
  const a = L.getAssignment(r.assignmentId);
  const seat = L.seatState(r);
  async function execute(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.executeAllocation(u, params.id, { providerRef: str(fd, "providerRef"), method: str(fd, "method") as any }), t("تم التنفيذ – بانتظار التحقق", "Executed – awaiting verification")); }
  async function verify(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.verifyAllocation(u, str(fd, "id"), { source: str(fd, "source"), success: str(fd, "ok") === "1", error: str(fd, "error") }), t("تم", "Done")); }
  async function purchase(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => `/vendors/purchases/${L.createPurchaseForRequest(u, params.id, { quantity: num(fd, "quantity"), prRef: str(fd, "prRef") }).id}`, t("تم إنشاء طلب الشراء", "Purchase request created")); }
  async function link(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.linkPurchase(u, params.id, str(fd, "purchaseId")), t("تم الربط", "Linked")); }
  async function retry() { "use server"; const { t } = i18n(); await run(back, (u) => L.retryReservation(u, params.id), t("تمت إعادة المحاولة", "Retried")); }
  const assign = can(user, "license.assign");
  return (
    <div>
      <PageHeader code="13" title={`${r.id} – ${r.action}`} subtitle={`${r.fromPlanId ? L.planLabel(r.fromPlanId, lang) + " → " : ""}${L.planLabel(r.planId, lang)}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("الطلب", "Request")}<Req ids="BR-13-15 · BR-13-16 · BR-13-17" /></>}>
          <KV items={[
            [t("الحالة", "Status"), <Badge key="s">{r.status}</Badge>],
            [t("الموافقات", "Approvals"), tk ? <span key="a"><Badge>{label(tk.approvalState, lang)}</Badge> <Link className="link" href={`/tickets/${tk.id}`}>{tk.id}</Link></span> : "—"],
            [t("المقعد", "Seat"), <Badge key="seat" tone={seat === "waiting_supply" ? "warning" : undefined}>{seat}</Badge>],
            [t("المستفيد", "Beneficiary"), r.assetTag ?? userName(r.userId, lang)],
            [t("التكلفة السنوية للمقعد", "Annual seat cost"), can(user, "license.cost.view") || r.requesterId === user.id ? fmtMoney(L.annualSeatCost(r.planId), "SAR", lang) : "—"],
            ...(r.costDelta !== undefined ? [[t("أثر الفوترة (سنوي)", "Billing impact (annual)"), fmtMoney(r.costDelta, "SAR", lang)] as [string, string]] : []),
            [t("السبب", "Reason"), r.reason],
            [t("حجز حتى", "Reserved until"), fmtDate(a?.reservationExpiresAt, lang, calendar)],
            [t("التنفيذ", "Execution"), a?.providerRef ? `${a.providerRef} · ${userName(a.executedById, lang)} · ${fmtDate(a.executedAt, lang, calendar)}` : "—"],
            [t("التحقق", "Verification"), a?.verifiedAt ? `${a.verificationSource} · ${fmtDate(a.verifiedAt, lang, calendar)}` : "—"],
          ]} />
        </Card>
        <Card title={t("الإجراءات", "Actions")}>
          {assign && r.status === "ready" && (
            <form action={execute} className="flex flex-wrap gap-2">
              <select name="method" className="input w-40"><option value="manual">{t("يدوي", "Manual")}</option><option value="integration">{t("تكامل معتمد", "Authorized integration")}</option></select>
              <input name="providerRef" className="input max-w-xs" placeholder={t("مرجع التنفيذ لدى المزود", "Provider reference")} required />
              <button className="btn-primary">{t("تنفيذ التخصيص", "Execute allocation")}</button>
            </form>
          )}
          {assign && a?.status === "pending_verification" && (
            <form action={verify} className="mt-2 flex flex-wrap gap-2"><input type="hidden" name="id" value={a.id} /><input name="source" className="input w-40" placeholder={t("مصدر التحقق", "Verification source")} required /><input name="error" className="input w-40" placeholder={t("الخطأ عند الفشل", "Error if failed")} />
              <button name="ok" value="1" className="btn-primary">{t("تم التحقق", "Verified")}</button><button name="ok" value="0" className="btn-danger">{t("فشل", "Failed")}</button></form>
          )}
          {seat === "waiting_supply" && can(user, "vendor.purchase") && (
            <div className="mt-2 space-y-2">
              <Notice tone="warn">{t("لا توجد مقاعد – لن يزيد الرصيد قبل توثيق الاستحقاقات المستلمة.", "No seats – the balance will not grow until received entitlements are documented.")}<Req ids="BR-13-18" /></Notice>
              <form action={purchase} className="flex flex-wrap gap-2"><input type="number" name="quantity" min={1} defaultValue={1} className="input w-24" /><input name="prRef" className="input w-48" placeholder={t("مرجع PR في ERP", "ERP PR ref")} /><button className="btn-primary">{t("إنشاء طلب شراء مرتبط", "Create linked purchase")}</button></form>
              <form action={link} className="flex gap-2"><select name="purchaseId" className="input">{purchases().filter((p) => p.planId === r.planId && !["rejected", "cancelled"].includes(p.status)).map((p) => <option key={p.id} value={p.id}>{p.id} ({p.status})</option>)}</select><button className="btn-secondary">{t("ربط شراء قائم", "Link existing purchase")}</button></form>
            </div>
          )}
          {assign && r.status === "expired" && <form action={retry}><button className="btn-secondary">{t("إعادة الحجز", "Re-reserve seat")}</button></form>}
          <h3 className="mt-3 text-sm font-bold">{t("المشتريات المرتبطة", "Linked purchases")}</h3>
          <ul className="text-sm">{r.purchaseIds.map((id) => <li key={id}><Link className="link" href={`/vendors/purchases/${id}`}>{id}</Link> – <Badge>{getPurchase(id)?.status}</Badge> {getPurchase(id)?.erp.prRef}</li>)}</ul>
        </Card>
        <Card className="lg:col-span-2" title={t("السجل", "History")}>
          <ul className="text-xs">{r.history.map((h, i) => <li key={i}>{fmtDate(h.at, lang, calendar)} · {userName(h.byId, lang)} · {h.event} {h.note}</li>)}</ul>
        </Card>
      </div>
    </div>
  );
}

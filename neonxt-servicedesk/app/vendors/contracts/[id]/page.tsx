import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import { getContract, getVendor, setContractErp, contractUsage, contractTasks, recordRenewalDecision, openDecision, daysTo } from "@/lib/modules/vendors";
import { PageHeader, Card, Badge, Req, Field, KV, Notice } from "@/components/ui";
import { VenTabs } from "@/app/licenses/_parts/LicTabs";

const ERP = [["prRef", "PR"], ["prStatus", "PR status"], ["poRef", "PO"], ["poStatus", "PO status"], ["invoiceRef", "Invoice"], ["invoiceStatus", "Invoice status"], ["paymentRef", "Payment"], ["paymentStatus", "Payment status"]] as const;

export default async function ContractPage({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser("vendor.view");
  const { t, lang, calendar } = i18n();
  const c = getContract(params.id);
  if (!c) notFound();
  const back = `/vendors/contracts/${c.id}`;
  const manage = can(user, "contract.manage");
  async function erp(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => setContractErp(u, params.id, Object.fromEntries(ERP.map(([k]) => [k, str(fd, k)]))), t("تم ربط مراجع ERP", "ERP references linked"));
  }
  async function decide(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => {
      const d = recordRenewalDecision(u, params.id, { decision: str(fd, "decision") as any, newQuantity: num(fd, "newQuantity"), noticeDate: str(fd, "noticeDate"), reason: str(fd, "reason") });
      return `/tickets/${d.ticketId}`;
    }, t("تم تسجيل القرار وإرساله للموافقات", "Decision recorded and sent for approval"));
  }
  const usage = contractUsage(c.id);
  const open = openDecision(c);
  return (
    <div>
      <PageHeader code="13" title={`${c.number} – ${c.title}`} subtitle={getVendor(c.vendorId)?.name} />
      <VenTabs t={t} active="contracts" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("بيانات العقد", "Contract")}<Req ids="BR-13-02 · BR-13-24" /></>}>
          <KV items={[
            [t("المالك", "Owner"), userName(c.ownerId, lang)],
            [t("الفترة", "Term"), `${fmtDate(c.startDate, lang, calendar, false)} → ${fmtDate(c.endDate, lang, calendar, false)}`],
            [t("تاريخ التجديد", "Renewal date"), `${fmtDate(c.renewalDate, lang, calendar, false)} (${daysTo(c.renewalDate)} ${t("يوم", "days")})`],
            [t("فترات التنبيه", "Alert periods"), c.alertDays.length ? c.alertDays.join(", ") : t("حسب الإعدادات", "Per settings")],
            [t("مهلة الإشعار", "Notice period"), `${c.noticeDays}`],
            [t("الالتزامات", "Obligations"), c.obligations || "—"],
            [t("الحالة", "Status"), <Badge key="s">{c.status}</Badge>],
            [t("مهام التجديد", "Renewal tasks"), <span key="t">{contractTasks(c).map((k) => <span key={k.id} className="me-2">{k.id} <Badge>{k.status}</Badge></span>)}</span>],
          ]} />
        </Card>
        <Card title={<>{t("مراجع ERP (مصدر المبالغ والمدفوعات)", "ERP references (source of truth for amounts & payments)")}<Req ids="BR-13-03 · BR-13-26" /></>}>
          <form action={erp} className="grid grid-cols-2 gap-2">
            {ERP.map(([k, l]) => <Field key={k} label={l}><input name={k} className="input" defaultValue={(c.erp as any)[k] ?? ""} disabled={!manage} /></Field>)}
            {manage && <div className="col-span-2"><button className="btn-primary">{t("حفظ المراجع", "Save references")}</button></div>}
          </form>
          <p className="mt-2 text-xs text-slate-400">{t("لا تُسجل مبالغ أو قيود موازنة هنا.", "No amounts or budget entries are recorded here.")}</p>
        </Card>
        <Card className="lg:col-span-2" title={<>{t("مراجعة الاستخدام قبل التجديد", "Usage review before renewal")}<Req ids="BR-13-25" /></>}>
          <table className="table">
            <thead><tr><th>{t("الخطة", "Plan")}</th><th>{t("السارية", "Valid")}</th><th>{t("المخصصة", "Assigned")}</th><th>{t("المحجوزة", "Reserved")}</th><th>{t("غير المخصصة", "Unassigned")}</th><th>{t("غير المستخدمة", "Unused")}</th></tr></thead>
            <tbody>{usage.map((x) => (
              <tr key={x.planId}><td><Link className="link" href={`/licenses/register/${x.planId}`}>{x.label}</Link></td><td>{x.valid}</td><td>{x.assigned}</td><td>{x.reserved}</td><td className="font-bold text-amber-600">{x.unassigned}</td><td>{x.unused ?? t("غير متاح", "Not available")}</td></tr>
            ))}</tbody>
          </table>
          {open ? (
            <Notice tone="info">{t("تم تسجيل قرار لهذه الدورة", "A decision is recorded for this cycle")}: <b>{open.decision}</b> {open.newQuantity !== undefined && `(${open.newQuantity})`} – <Badge>{open.status}</Badge> <Link className="link" href={`/tickets/${open.ticketId}`}>{open.ticketId}</Link></Notice>
          ) : manage && c.status === "active" ? (
            <form action={decide} className="mt-3 grid gap-3 sm:grid-cols-4">
              <Field label={t("القرار", "Decision")}><select name="decision" className="input"><option value="renew">{t("تجديد", "Renew")}</option><option value="downsize">{t("تخفيض", "Downsize")}</option><option value="cancel">{t("إلغاء", "Cancel")}</option></select></Field>
              <Field label={t("الكمية الجديدة (الخطة الرئيسية)", "New quantity (primary plan)")}><input type="number" name="newQuantity" className="input" defaultValue={usage[0]?.valid ?? 0} min={0} /></Field>
              <Field label={t("تاريخ الإشعار", "Notice date")}><input type="date" name="noticeDate" className="input" required /></Field>
              <Field label={t("المبرر", "Reason")}><input name="reason" className="input" required /></Field>
              <div><button className="btn-primary">{t("تسجيل القرار وطلب الموافقات", "Record decision & request approval")}</button></div>
            </form>
          ) : null}
          <h3 className="mt-4 text-sm font-bold">{t("القرارات السابقة", "Decision history")}</h3>
          <ul className="text-sm">{c.decisions.map((d) => <li key={d.id}>{d.cycleKey}: {d.decision} {d.newQuantity} – <Badge>{d.status}</Badge> {userName(d.recordedById, lang)}</li>)}</ul>
        </Card>
        <Card className="lg:col-span-2" title={<>{t("سجل التغييرات (الأسعار والكميات والتجديد)", "Change history (price, quantity, renewal)")}<Req ids="BR-13-28" /></>}>
          <ul className="space-y-1 text-xs">{[...c.history].reverse().map((h, i) => <li key={i}>{fmtDate(h.at, lang, calendar)} · {userName(h.byId, lang)} · <b>{h.change}</b> · <span className="font-mono">{JSON.stringify(h.after)}</span></li>)}</ul>
        </Card>
      </div>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { users, userName } from "@/lib/directory";
import { contracts, vendors, getVendor, saveContract, daysTo, renewalJob } from "@/lib/modules/vendors";
import { PageHeader, Card, Badge, Req, Field } from "@/components/ui";
import { VenTabs } from "@/app/licenses/_parts/LicTabs";

export default async function ContractsPage() {
  await syncDb();
  const user = requireUser("vendor.view");
  const { t, lang, calendar } = i18n();
  async function create(fd: FormData) {
    "use server"; const { t } = i18n();
    await run("/vendors/contracts", (u) => {
      const c = saveContract(u, { vendorId: str(fd, "vendorId"), title: str(fd, "title"), number: str(fd, "number"), ownerId: str(fd, "ownerId"), startDate: str(fd, "startDate"), endDate: str(fd, "endDate"),
        renewalDate: str(fd, "renewalDate") || undefined, billingCycle: str(fd, "billingCycle") as any, currency: str(fd, "currency") || "SAR", noticeDays: num(fd, "noticeDays"),
        alertDays: str(fd, "alertDays").split(/[\s,]+/).map(Number).filter((n) => n > 0), obligations: str(fd, "obligations") });
      return `/vendors/contracts/${c.id}`;
    }, t("تم إنشاء العقد", "Contract created"));
  }
  async function runJob() {
    "use server"; const { t } = i18n();
    await run("/vendors/contracts", () => renewalJob(), t("تم تقييم مواعيد التجديد", "Renewal dates evaluated"));
  }
  const list = [...contracts()].sort((a, b) => a.renewalDate.localeCompare(b.renewalDate));
  return (
    <div>
      <PageHeader code="13" title={t("العقود والتجديدات", "Contracts & renewals")} actions={can(user, "contract.manage") ? <form action={runJob}><button className="btn-secondary">{t("تقييم التجديدات الآن", "Evaluate renewals now")}</button></form> : undefined} />
      <VenTabs t={t} active="contracts" />
      <Card title={<>{t("العقود", "Contracts")}<Req ids="BR-13-02 · BR-13-24 · BR-13-26" /></>}>
        <table className="table">
          <thead><tr><th>{t("العقد", "Contract")}</th><th>{t("المورد", "Vendor")}</th><th>{t("المالك", "Owner")}</th><th>{t("التجديد", "Renewal")}</th><th>{t("متبقي", "Days left")}</th><th>{t("الحالة", "Status")}</th><th>ERP</th></tr></thead>
          <tbody>{list.map((c) => {
            const d = daysTo(c.renewalDate);
            return (
              <tr key={c.id}>
                <td><Link className="link font-semibold" href={`/vendors/contracts/${c.id}`}>{c.number}</Link><div className="text-xs text-slate-500">{c.title}</div></td>
                <td>{getVendor(c.vendorId)?.name}</td>
                <td>{userName(c.ownerId, lang)}</td>
                <td>{fmtDate(c.renewalDate, lang, calendar, false)}</td>
                <td><Badge tone={d <= 30 ? "breached" : d <= 90 ? "warning" : "ok"}>{d}</Badge></td>
                <td><Badge>{c.status}</Badge></td>
                <td className="font-mono text-xs">{[c.erp.poRef, c.erp.invoiceRef, c.erp.paymentRef].filter(Boolean).join(" · ") || "—"}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </Card>
      {can(user, "contract.manage") && (
        <Card className="mt-4" title={t("عقد جديد", "New contract")}>
          <form action={create} className="grid gap-3 sm:grid-cols-3">
            <Field label={t("المورد", "Vendor")}><select name="vendorId" className="input">{vendors().filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
            <Field label={t("العنوان", "Title")}><input name="title" className="input" required /></Field>
            <Field label={t("رقم العقد", "Contract no.")}><input name="number" className="input" required /></Field>
            <Field label={t("المالك", "Owner")}><select name="ownerId" className="input">{users().filter((u) => u.status === "active" && u.roles.some((r) => ["manager", "specialist", "admin"].includes(r))).map((u) => <option key={u.id} value={u.id}>{lang === "ar" ? u.nameAr : u.nameEn}</option>)}</select></Field>
            <Field label={t("البداية", "Start")}><input type="date" name="startDate" className="input" required /></Field>
            <Field label={t("النهاية", "End")}><input type="date" name="endDate" className="input" required /></Field>
            <Field label={t("تاريخ التجديد", "Renewal date")}><input type="date" name="renewalDate" className="input" /></Field>
            <Field label={t("دورة الفوترة", "Billing cycle")}><select name="billingCycle" className="input"><option>annual</option><option>monthly</option><option>perpetual</option></select></Field>
            <Field label={t("العملة", "Currency")}><input name="currency" className="input" defaultValue="SAR" /></Field>
            <Field label={t("فترات التنبيه (أيام)", "Alert periods (days)")} hint={t("فارغ = الإعدادات العامة", "Empty = global settings")}><input name="alertDays" className="input" placeholder="60,30,7" /></Field>
            <Field label={t("مهلة الإشعار (أيام)", "Notice period (days)")}><input type="number" name="noticeDays" className="input" defaultValue={30} /></Field>
            <Field label={t("الالتزامات التعاقدية", "Contractual obligations")}><input name="obligations" className="input" /></Field>
            <div><button className="btn-primary">{t("إنشاء", "Create")}</button></div>
          </form>
        </Card>
      )}
    </div>
  );
}

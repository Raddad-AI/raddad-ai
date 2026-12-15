import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { vendors, vendorTickets, getVendor, createVendorTicket } from "@/lib/modules/vendors";
import { PageHeader, Card, Badge, Req, Field, Empty } from "@/components/ui";
import { VenTabs } from "@/app/licenses/_parts/LicTabs";

export default async function VendorTickets() {
  await syncDb();
  const user = requireUser("vendor.view");
  const { t, lang, calendar } = i18n();
  async function create(fd: FormData) {
    "use server"; const { t } = i18n();
    await run("/vendors/tickets", (u) => {
      const vt = createVendorTicket(u, { vendorId: str(fd, "vendorId"), externalRef: str(fd, "externalRef"), subject: str(fd, "subject"), waiting: str(fd, "waiting") as any,
        linkedTicketIds: str(fd, "linked").split(/[\s,]+/).filter(Boolean) });
      return `/vendors/tickets/${vt.id}`;
    }, t("تم تسجيل تذكرة المورد", "Vendor ticket recorded"));
  }
  const list = [...vendorTickets()].sort((a, b) => b.lastUpdateAt.localeCompare(a.lastUpdateAt));
  return (
    <div>
      <PageHeader code="13" title={t("تذاكر الموردين", "Vendor tickets")} />
      <VenTabs t={t} active="tickets" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={<>{t("التذاكر الخارجية", "External tickets")}<Req ids="BR-13-01" /></>}>
          {!list.length ? <Empty>{t("لا توجد تذاكر", "No vendor tickets")}</Empty> : (
            <table className="table">
              <thead><tr><th>{t("الرقم", "ID")}</th><th>{t("المورد / المرجع", "Vendor / ref")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("الحالة / الانتظار", "Status / waiting")}</th><th>{t("آخر تحديث", "Last update")}</th><th>{t("مرتبط بـ", "Linked")}</th></tr></thead>
              <tbody>{list.map((v) => (
                <tr key={v.id}>
                  <td><Link className="link" href={`/vendors/tickets/${v.id}`}>{v.id}</Link></td>
                  <td>{getVendor(v.vendorId)?.name}<div className="font-mono text-xs">{v.externalRef}</div></td>
                  <td>{v.subject}{v.lastReply && <div className="text-xs text-slate-500">“{v.lastReply}”</div>}</td>
                  <td><Badge tone={v.status.startsWith("waiting") ? "pending" : "Done"}>{v.status}</Badge></td>
                  <td className="text-xs">{fmtDate(v.lastUpdateAt, lang, calendar)}</td>
                  <td>{v.linkedTicketIds.map((id) => <Link key={id} className="link me-1" href={`/tickets/${id}`}>{id}</Link>)}</td>
                </tr>))}
              </tbody>
            </table>
          )}
        </Card>
        {can(user, "vendor.ticket") && (
          <Card title={t("تسجيل تذكرة مورد", "Record vendor ticket")}>
            <form action={create} className="space-y-3">
              <Field label={t("المورد", "Vendor")}><select name="vendorId" className="input">{vendors().filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{lang === "ar" ? v.nameAr : v.name}</option>)}</select></Field>
              <Field label={t("رقم تذكرة المورد", "Vendor ticket number")}><input name="externalRef" className="input" required /></Field>
              <Field label={t("الموضوع", "Subject")}><input name="subject" className="input" required /></Field>
              <Field label={t("الطلبات/الحوادث المرتبطة", "Linked requests/incidents")} hint="INC-00001 REQ-00002"><input name="linked" className="input" /></Field>
              <Field label={t("بانتظار", "Waiting on")}><select name="waiting" className="input"><option value="vendor">{t("المورد", "Vendor")}</option><option value="internal">{t("فريقنا", "Our team")}</option></select></Field>
              <button className="btn-primary">{t("حفظ", "Save")}</button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}

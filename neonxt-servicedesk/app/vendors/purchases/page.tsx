import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { purchases, vendors, getVendor, createPurchase } from "@/lib/modules/vendors";
import { plans, planLabel } from "@/lib/modules/licenses";
import { PageHeader, Card, Badge, Req, Field } from "@/components/ui";
import { VenTabs } from "@/app/licenses/_parts/LicTabs";

export default async function PurchasesPage() {
  await syncDb();
  const user = requireUser("vendor.view");
  const { t, lang, calendar } = i18n();
  async function create(fd: FormData) {
    "use server"; const { t } = i18n();
    await run("/vendors/purchases", (u) => {
      const p = createPurchase(u, { kind: str(fd, "kind") as any, description: str(fd, "description"), planId: str(fd, "planId") || undefined, quantity: num(fd, "quantity"), ticketId: str(fd, "ticketId") || undefined, vendorId: str(fd, "vendorId") || undefined, erp: { prRef: str(fd, "prRef") } });
      return `/vendors/purchases/${p.id}`;
    }, t("تم إنشاء سجل الشراء", "Purchase record created"));
  }
  return (
    <div>
      <PageHeader code="13" title={t("المشتريات ومراجع ERP", "Purchases & ERP references")} subtitle={t("ربط طلبات الشراء والفواتير والمدفوعات بمراجع ERP بدون نظام مالي موازٍ", "Link purchase requests, invoices and payments to ERP references – no parallel finance system")} />
      <VenTabs t={t} active="purchases" />
      <Card title={<>{t("سجلات الشراء", "Purchases")}<Req ids="BR-13-03 · BR-13-18 · BR-13-26" /></>}>
        <table className="table">
          <thead><tr><th>ID</th><th>{t("الوصف", "Description")}</th><th>{t("الكمية", "Qty")}</th><th>{t("الطلب", "Request")}</th><th>PR / PO / INV / PAY</th><th>{t("الحالة", "Status")}</th><th>{t("أُنشئ", "Created")}</th></tr></thead>
          <tbody>{[...purchases()].reverse().map((p) => (
            <tr key={p.id}>
              <td><Link className="link" href={`/vendors/purchases/${p.id}`}>{p.id}</Link></td>
              <td>{p.description}<div className="text-xs text-slate-500">{p.kind}{p.planId && ` · ${planLabel(p.planId, lang)}`}{p.vendorId && ` · ${getVendor(p.vendorId)?.name}`}</div></td>
              <td>{p.receivedQty}/{p.quantity}</td>
              <td>{p.ticketId ? <Link className="link" href={`/tickets/${p.ticketId}`}>{p.ticketId}</Link> : "—"}</td>
              <td className="font-mono text-xs">{[p.erp.prRef, p.erp.poRef, p.erp.invoiceRef, p.erp.paymentRef].map((x) => x ?? "—").join(" / ")}</td>
              <td><Badge>{p.status}</Badge></td>
              <td className="text-xs">{fmtDate(p.createdAt, lang, calendar)}</td>
            </tr>))}
          </tbody>
        </table>
      </Card>
      {can(user, "vendor.purchase") && (
        <Card className="mt-4" title={t("سجل شراء جديد", "New purchase record")}>
          <form action={create} className="grid gap-3 sm:grid-cols-4">
            <Field label={t("النوع", "Kind")}><select name="kind" className="input"><option value="device">{t("جهاز", "Device")}</option><option value="license">{t("ترخيص", "License")}</option><option value="service">{t("خدمة", "Service")}</option></select></Field>
            <Field label={t("الوصف", "Description")}><input name="description" className="input" required /></Field>
            <Field label={t("الخطة (للتراخيص)", "Plan (licenses)")}><select name="planId" className="input"><option value="">—</option>{plans().map((p) => <option key={p.id} value={p.id}>{planLabel(p.id, lang)}</option>)}</select></Field>
            <Field label={t("الكمية", "Quantity")}><input type="number" name="quantity" min={1} defaultValue={1} className="input" /></Field>
            <Field label={t("المورد", "Vendor")}><select name="vendorId" className="input"><option value="">—</option>{vendors().map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
            <Field label={t("الطلب الداخلي المرتبط", "Linked internal request")}><input name="ticketId" className="input" placeholder="REQ-00004" /></Field>
            <Field label={t("مرجع طلب الشراء في ERP", "ERP PR reference")}><input name="prRef" className="input" /></Field>
            <div className="flex items-end"><button className="btn-primary">{t("إنشاء", "Create")}</button></div>
          </form>
        </Card>
      )}
    </div>
  );
}

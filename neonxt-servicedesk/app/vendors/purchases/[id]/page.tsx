import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import { getPurchase, approvePurchase, setPurchaseErp, receivePurchase } from "@/lib/modules/vendors";
import { planLabel, getRequest } from "@/lib/modules/licenses";
import { PageHeader, Card, Badge, Req, Field, KV } from "@/components/ui";
import { VenTabs } from "@/app/licenses/_parts/LicTabs";

const ERP = [["prRef", "PR"], ["prStatus", "PR status"], ["poRef", "PO"], ["poStatus", "PO status"], ["invoiceRef", "Invoice"], ["invoiceStatus", "Invoice status"], ["paymentRef", "Payment"], ["paymentStatus", "Payment status"]] as const;

export default async function PurchasePage({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser("vendor.view");
  const { t, lang, calendar } = i18n();
  const p = getPurchase(params.id);
  if (!p) notFound();
  const back = `/vendors/purchases/${p.id}`;
  async function approve() { "use server"; const { t } = i18n(); await run(back, (u) => approvePurchase(u, params.id), t("تم الاعتماد", "Approved")); }
  async function erp(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => setPurchaseErp(u, params.id, Object.fromEntries(ERP.map(([k]) => [k, str(fd, k)]))), t("تم الحفظ", "Saved")); }
  async function receive(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => receivePurchase(u, params.id, { quantity: num(fd, "quantity"), documentRef: str(fd, "documentRef") }), t("تم توثيق الاستلام", "Receipt documented")); }
  const edit = can(user, "vendor.purchase");
  return (
    <div>
      <PageHeader code="13" title={`${p.id} – ${p.description}`} />
      <VenTabs t={t} active="purchases" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("الحالة", "Status")}<Req ids="BR-13-03 · BR-13-18" /></>}>
          <KV items={[
            [t("الحالة", "Status"), <Badge key="s">{p.status}</Badge>],
            [t("النوع", "Kind"), p.kind], [t("الخطة", "Plan"), p.planId ? planLabel(p.planId, lang) : "—"],
            [t("الكمية / المستلم", "Quantity / received"), `${p.quantity} / ${p.receivedQty}`],
            [t("الطلب الداخلي", "Internal request"), p.ticketId ? <Link key="t" className="link" href={`/tickets/${p.ticketId}`}>{p.ticketId}</Link> : "—"],
            [t("طلبات التراخيص بانتظار التوريد", "License requests waiting"), p.requestIds.map((r) => <Link key={r} className="link me-1" href={`/licenses/requests/${r}`}>{r} ({getRequest(r)?.status})</Link>)],
            [t("أنشأه", "Created by"), userName(p.createdById, lang)],
          ]} />
          {p.status === "pending_approval" && can(user, "license.purchase.approve") && <form action={approve} className="mt-3"><button className="btn-primary">{t("اعتماد الشراء", "Approve purchase")}</button></form>}
        </Card>
        <Card title={t("مراجع ERP", "ERP references")}>
          <form action={erp} className="grid grid-cols-2 gap-2">
            {ERP.map(([k, l]) => <Field key={k} label={l}><input name={k} className="input" defaultValue={(p.erp as any)[k] ?? ""} disabled={!edit} /></Field>)}
            {edit && <div className="col-span-2"><button className="btn-primary">{t("حفظ", "Save")}</button></div>}
          </form>
        </Card>
        <Card className="lg:col-span-2" title={t("توثيق الاستلام (يزيد الرصيد فقط بعد التوثيق)", "Document receipt (balance grows only once documented)")}>
          {edit && ["approved", "ordered", "received"].includes(p.status) && p.receivedQty < p.quantity && (
            <form action={receive} className="mb-3 flex flex-wrap gap-2">
              <input type="number" name="quantity" min={1} max={p.quantity - p.receivedQty} defaultValue={p.quantity - p.receivedQty} className="input w-28" />
              <input name="documentRef" className="input max-w-sm" placeholder={t("مرجع المستند (شهادة الاشتراك/الاستلام)", "Document ref (subscription / delivery)")} required />
              <button className="btn-primary">{t("استلام", "Receive")}</button>
            </form>
          )}
          <ul className="text-sm">{p.receipts.map((r, i) => <li key={i}>{fmtDate(r.at, lang, calendar)} · {r.quantity} · {r.documentRef} · {userName(r.byId, lang)}</li>)}</ul>
        </Card>
      </div>
    </div>
  );
}

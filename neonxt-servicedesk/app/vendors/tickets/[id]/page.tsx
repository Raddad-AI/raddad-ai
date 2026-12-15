import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import { getVendorTicket, getVendor, addVendorTicketUpdate, linkVendorTicket } from "@/lib/modules/vendors";
import { PageHeader, Card, Badge, Req, Field, KV } from "@/components/ui";
import { VenTabs } from "@/app/licenses/_parts/LicTabs";

export default async function VendorTicketPage({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser("vendor.view");
  const { t, lang, calendar } = i18n();
  const vt = getVendorTicket(params.id);
  if (!vt) notFound();
  const back = `/vendors/tickets/${vt.id}`;
  async function update(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => addVendorTicketUpdate(u, params.id, { from: str(fd, "from") as any, text: str(fd, "text"), status: (str(fd, "status") || undefined) as any }), t("تم التحديث", "Updated"));
  }
  async function link(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => linkVendorTicket(u, params.id, str(fd, "ticketId")), t("تم الربط", "Linked"));
  }
  const edit = can(user, "vendor.ticket") && vt.status !== "closed";
  return (
    <div>
      <PageHeader code="13" title={`${getVendor(vt.vendorId)?.name} #${vt.externalRef}`} subtitle={vt.subject} />
      <VenTabs t={t} active="tickets" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("الحالة", "Status")}<Req ids="BR-13-01" /></>}>
          <KV items={[
            [t("الحالة / حالة الانتظار", "Status / waiting state"), <Badge key="s" tone="pending">{vt.status}</Badge>],
            [t("آخر تحديث", "Last update"), fmtDate(vt.lastUpdateAt, lang, calendar)],
            [t("آخر رد", "Last reply"), vt.lastReply ? `${vt.lastReplyFrom}: ${vt.lastReply}` : "—"],
            [t("المسؤول", "Owner"), userName(vt.ownerId, lang)],
            [t("السجلات الداخلية", "Internal records"), <span key="l">{vt.linkedTicketIds.map((id) => <Link key={id} className="link me-2" href={`/tickets/${id}`}>{id}</Link>)}</span>],
          ]} />
          {edit && (
            <form action={link} className="mt-3 flex gap-2">
              <input name="ticketId" className="input" placeholder="INC-00003" /><button className="btn-secondary">{t("ربط", "Link")}</button>
            </form>
          )}
        </Card>
        {edit && (
          <Card title={t("تسجيل تحديث / رد", "Record update / reply")}>
            <form action={update} className="space-y-3">
              <Field label={t("من", "From")}><select name="from" className="input"><option value="vendor">{t("المورد", "Vendor")}</option><option value="internal">{t("فريقنا", "Our team")}</option></select></Field>
              <Field label={t("النص", "Text")}><textarea name="text" className="input" required /></Field>
              <Field label={t("الحالة (اختياري)", "Status (optional)")}>
                <select name="status" className="input"><option value="">{t("تلقائي حسب المرسل", "Automatic from sender")}</option>{["waiting_vendor", "waiting_internal", "open", "resolved", "closed"].map((s) => <option key={s}>{s}</option>)}</select>
              </Field>
              <button className="btn-primary">{t("حفظ", "Save")}</button>
            </form>
          </Card>
        )}
        <Card className="lg:col-span-2" title={t("السجل", "History")}>
          <ul className="space-y-2 text-sm">{[...vt.updates].reverse().map((x, i) => (
            <li key={i} className="border-b border-slate-100 pb-2"><b>{x.from}</b> · {fmtDate(x.at, lang, calendar)} · {userName(x.byId, lang)} → <Badge>{x.status}</Badge><div>{x.text}</div></li>
          ))}</ul>
        </Card>
      </div>
    </div>
  );
}

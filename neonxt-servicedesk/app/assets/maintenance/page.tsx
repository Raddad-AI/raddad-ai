import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { getAsset, maintenanceReport, al } from "@/lib/modules/assets";
import { branches } from "@/lib/directory";
import { fmtDate, fmtMoney } from "@/lib/i18n";
import { PageHeader, Card, Req, Stat, Empty } from "@/components/ui";
import { SBadge } from "../_shared";

export default async function MaintenancePage({ searchParams }: { searchParams: { from?: string; to?: string; branch?: string } }) {
  await syncDb();
  const user = requireUser("asset.view");
  const { t, lang, calendar } = i18n();
  const { rows, total } = maintenanceReport(user, searchParams);
  const open = rows.filter((m) => m.status === "Open");
  return (
    <div>
      <PageHeader code="09" title={t("سجل الصيانة والتكاليف", "Maintenance history & costs")} actions={<Link href="/assets" className="btn-secondary">{t("السجل", "Register")}</Link>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("سجلات الصيانة", "Maintenance records")} value={rows.length} />
        <Stat label={t("مفتوحة", "Open")} value={open.length} tone="amber" href="/assets?view=maintenance" />
        <Stat label={t("إجمالي التكلفة", "Total cost")} value={fmtMoney(total, "SAR", lang)} tone="slate" />
        <Stat label={t("ضمن الضمان", "Under warranty")} value={rows.filter((m) => m.underWarranty).length} tone="green" />
      </div>
      <form className="mb-3 flex flex-wrap gap-2">
        <select name="branch" defaultValue={searchParams.branch ?? ""} className="input max-w-xs"><option value="">{t("كل الفروع", "All branches")}</option>{branches().map((b) => <option key={b.id} value={b.id}>{lang === "ar" ? b.nameAr : b.nameEn}</option>)}</select>
        <input type="date" name="from" defaultValue={searchParams.from} className="input max-w-xs" /><input type="date" name="to" defaultValue={searchParams.to} className="input max-w-xs" />
        <button className="btn-secondary">{t("تطبيق", "Apply")}</button>
      </form>
      <Card title={<>{t("السجلات", "Records")}<Req ids="BR-09-17 · BR-09-20" /></>}>
        {rows.length === 0 ? <Empty>{t("لا توجد سجلات", "No records")}</Empty> : (
          <table className="table text-sm"><thead><tr><th>#</th><th>{t("الأصل", "Asset")}</th><th>{t("النوع", "Kind")}</th><th>{t("العطل", "Fault")}</th><th>{t("المورد", "Vendor")}</th><th>{t("القطع", "Parts")}</th><th>{t("التكلفة", "Cost")}</th><th>{t("فتح", "Opened")}</th><th>{t("إغلاق", "Closed")}</th><th>{t("الحالة", "Status")}</th><th>{t("التذكرة", "Ticket")}</th></tr></thead>
            <tbody>{rows.map((m) => { const a = getAsset(m.assetId); return (
              <tr key={m.id}><td>{m.id}</td><td><Link className="link" href={`/assets/${m.assetId}`}>{a?.tag}</Link></td><td>{al(m.kind, lang)}</td><td>{m.fault}</td><td>{m.vendor ?? "—"}</td><td>{m.parts ?? "—"}</td><td>{fmtMoney(m.cost, "SAR", lang)}</td>
                <td>{fmtDate(m.openedAt, lang, calendar)}</td><td>{fmtDate(m.completedAt, lang, calendar)}</td><td><SBadge v={m.status} lang={lang} /> {m.result ?? ""}</td><td>{m.ticketId ? <Link className="link" href={`/tickets/${m.ticketId}`}>{m.ticketId}</Link> : "—"}</td></tr>); })}</tbody></table>
        )}
      </Card>
    </div>
  );
}

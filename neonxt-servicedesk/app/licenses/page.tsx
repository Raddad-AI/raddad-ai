import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate, fmtMoney } from "@/lib/i18n";
import { planRows, discrepancies, sources, sourceStale, upcomingRenewals, licRequests, departedRows } from "@/lib/modules/licenses";
import { vendors, licSettings, getVendor, daysTo } from "@/lib/modules/vendors";
import { PageHeader, Card, Stat, Badge, Req } from "@/components/ui";
import { LicTabs } from "./_parts/LicTabs";

export default async function LicenseDashboard({ searchParams }: { searchParams: { vendorId?: string; unit?: string } }) {
  await syncDb();
  const user = requireUser("license.view");
  const { t, lang, calendar } = i18n();
  const cost = can(user, "license.cost.view");
  const rows = planRows({ vendorId: searchParams.vendorId || undefined, unit: searchParams.unit || undefined });
  const units: { key: string; ar: string; en: string }[] = licSettings().units ?? [];
  const openDisc = discrepancies().filter((d) => d.status === "open").length;
  const waiting = licRequests().filter((r) => r.status === "waiting_supply").length;
  const stale = sources().filter((s) => sourceStale(s) || s.lastError).length;
  const monthly = rows.reduce((a, r) => a + r.cost.monthly, 0);
  return (
    <div>
      <PageHeader code="13" title={t("لوحة متابعة التراخيص", "License dashboard")} subtitle={t("لمدير تقنية المعلومات – مع التصفية والتعمق للسجلات", "IT manager dashboard – filter and drill down to records")}
        actions={<><a className="btn-secondary" href="/licenses/reports/export?r=seats">CSV</a><a className="btn-secondary" href="/licenses/reports?r=seats&print=1">PDF</a></>} />
      <LicTabs t={t} active="dash" />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <select name="vendorId" defaultValue={searchParams.vendorId ?? ""} className="input max-w-xs"><option value="">{t("كل الموردين", "All vendors")}</option>{vendors().map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
        <select name="unit" defaultValue={searchParams.unit ?? ""} className="input max-w-xs"><option value="">{t("كل النماذج", "All license models")}</option>{units.map((u) => <option key={u.key} value={u.key}>{lang === "ar" ? u.ar : u.en}</option>)}</select>
        <button className="btn-secondary">{t("تصفية", "Filter")}</button><Req ids="BR-13-38" />
      </form>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label={t("فروقات مفتوحة", "Open discrepancies")} value={openDisc} tone={openDisc ? "red" : "green"} href="/licenses/reconciliation" />
        <Stat label={t("طلبات بانتظار التوريد", "Requests waiting for supply")} value={waiting} tone={waiting ? "amber" : "slate"} href="/licenses/requests?status=waiting_supply" />
        <Stat label={t("مصادر متأخرة/فاشلة", "Stale / failed sources")} value={stale} tone={stale ? "red" : "green"} href="/licenses/reconciliation" />
        <Stat label={t("تراخيص موظفين مغادرين", "Departed employees' licenses")} value={departedRows().length} href="/licenses/reports?r=departed" />
        {cost && <Stat label={t("التكلفة الشهرية (تقديري+فعلي)", "Monthly cost (actual+estimated)")} value={fmtMoney(monthly, "SAR", lang)} href="/licenses/reports?r=cost" />}
      </div>
      <Card title={<>{t("المقاعد حسب الخطة", "Seats by plan")}<Req ids="BR-13-07 · BR-13-35" /></>}>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>{t("المنتج / الخطة", "Product / plan")}</th><th>{t("النموذج", "Model")}</th><th>{t("مشتراة", "Purchased")}</th><th>{t("سارية", "Valid")}</th><th>{t("مخصصة", "Assigned")}</th><th>{t("محجوزة", "Reserved")}</th><th>{t("متاحة", "Available")}</th><th>{t("منتهية/موقوفة", "Expired/suspended")}</th><th>{t("التخصيص", "Allocation")}</th><th>{t("الاستخدام الفعلي", "Actual usage")}</th><th>{t("آخر تحديث / المصدر", "Last update / source")}</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.plan.id}>
                <td><Link className="link font-semibold" href={`/licenses/register/${r.plan.id}`}>{lang === "ar" ? `${r.product.nameAr} – ${r.plan.nameAr}` : `${r.product.name} – ${r.plan.name}`}</Link><div className="text-xs text-slate-400">{r.vendor?.name}{r.plan.status !== "published" && <> · <Badge>{r.plan.status}</Badge></>}</div></td>
                <td className="text-xs">{r.plan.unit} / {r.plan.billingCycle}</td>
                <td>{r.counts.purchased}</td><td>{r.counts.valid}</td><td>{r.counts.assigned}</td><td>{r.counts.reserved}</td>
                <td><Badge tone={r.counts.available === 0 ? "breached" : r.belowReorder ? "warning" : "ok"}>{r.counts.available}</Badge></td>
                <td>{r.counts.expired}/{r.counts.suspended}</td>
                <td>{r.counts.valid ? `${r.allocationPct}%` : "—"}</td>
                <td>{r.usage.usagePct === null ? <span className="text-slate-400">{t("غير متاح", "Not available")}</span> : `${r.usage.usagePct}%`}</td>
                <td className="text-xs">{fmtDate(r.lastUpdate, lang, calendar)}<div>{r.sources.join(", ")}</div></td>
              </tr>))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-400">{t("نسبة التخصيص = المخصصة ÷ السارية لكل خطة؛ لا تُجمع النسب عبر نماذج ترخيص مختلفة. الاستخدام الفعلي يتطلب بيانات نشاط موثوقة.", "Allocation % = assigned ÷ valid per plan; percentages are never aggregated across license models. Actual usage requires trusted activity data.")}</p>
      </Card>
      <Card className="mt-4" title={<>{t("التجديدات القادمة", "Upcoming renewals")}<Req ids="BR-13-24 · BR-13-37" /></>}>
        <ul className="text-sm">{upcomingRenewals(180).map((c) => <li key={c.id}><Link className="link" href={`/vendors/contracts/${c.id}`}>{c.number}</Link> – {getVendor(c.vendorId)?.name} – {fmtDate(c.renewalDate, lang, calendar, false)} <Badge tone={daysTo(c.renewalDate) <= 30 ? "breached" : "warning"}>{daysTo(c.renewalDate)} {t("يوم", "d")}</Badge></li>)}</ul>
      </Card>
    </div>
  );
}

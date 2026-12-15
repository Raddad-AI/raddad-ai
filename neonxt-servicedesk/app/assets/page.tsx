import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { assetKpis, assetTypes, assetVendors, filterAssets, getAssetType, ALLOCATIONS, CONDITIONS, SERVICES, VIEWS, al } from "@/lib/modules/assets";
import { branches, departments, getBranch, userName, users } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Stat, Req, Empty } from "@/components/ui";
import { SBadge, pickFilter, qs } from "./_shared";

export default async function AssetsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await syncDb();
  const user = requireUser("asset.view");
  const { t, lang, calendar } = i18n();
  const f = pickFilter(searchParams);
  const view = f.view ?? "all";
  const list = filterAssets(user, f);
  const { view: _v, ...rest } = f;
  const kpis = assetKpis(user, rest);
  const L = (x: { nameAr: string; nameEn: string }) => (lang === "ar" ? x.nameAr : x.nameEn);
  const sel = (name: string, opts: [string, string][], all: string) => (
    <select name={name} defaultValue={(f as any)[name] ?? ""} className="input">
      <option value="">{all}</option>
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  const manage = can(user, "asset.manage");
  return (
    <div>
      <PageHeader code="09" title={t("سجل الأصول", "Asset register")} subtitle={t("الأصول والعهد والمواقع والصيانة والضمان والتكهين", "Assets, custody, locations, maintenance, warranty and retirement")}
        actions={<>
          {manage && <Link href="/assets/new" className="btn-primary">{t("أصل جديد / استيراد", "New asset / import")}</Link>}
          <Link href="/assets/reports" className="btn-secondary">{t("التقارير", "Reports")}</Link>
          <Link href="/assets/maintenance" className="btn-secondary">{t("الصيانة", "Maintenance")}</Link>
          <Link href="/assets/stocktake" className="btn-secondary">{t("الجرد", "Stocktake")}</Link>
          {manage && <Link href="/assets/types" className="btn-secondary">{t("أنواع الأصول", "Asset types")}</Link>}
        </>} />
      <h2 className="mb-2 text-sm font-bold text-brand-700">{t("لوحة الأصول", "Asset dashboard")}<Req ids="BR-09-21" /></h2>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        {kpis.map((k) => (
          <Stat key={k.key} label={lang === "ar" ? k.ar : k.en} value={k.count} href={`/assets${qs(rest as any, { view: k.key })}`}
            tone={k.key === view ? "green" : ["lost", "damaged"].includes(k.key) ? "red" : ["maintenance", "inspection", "warranty"].includes(k.key) ? "amber" : "brand"} />
        ))}
      </div>
      <Card title={<>{t("تصفية", "Filter")}<Req ids="BR-09-22" /></>} className="mb-4">
        <form className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <input type="hidden" name="view" value={view} />
          <input name="q" defaultValue={f.q} className="input" placeholder={t("رقم/تسلسلي/باركود…", "Tag/serial/barcode…")} />
          {sel("type", assetTypes().map((x) => [x.id, L(x)]), t("كل الأنواع", "All types"))}
          {sel("branch", branches().map((b) => [b.id, L(b)]), t("كل الفروع", "All branches"))}
          {sel("department", departments().map((d) => [d.id, L(d)]), t("كل الإدارات", "All departments"))}
          {sel("employee", users().map((u) => [u.id, `${L(u)} (${u.employeeNo})`]), t("كل الموظفين", "All employees"))}
          {sel("vendor", assetVendors().map((v) => [v.name, v.name]), t("كل الموردين", "All vendors"))}
          {sel("allocation", ALLOCATIONS.map((x) => [x, al(x, lang)]), t("التخصيص", "Allocation"))}
          {sel("service", SERVICES.map((x) => [x, al(x, lang)]), t("حالة الخدمة", "Service status"))}
          {sel("condition", CONDITIONS.map((x) => [x, al(x, lang)]), t("الحالة المادية", "Condition"))}
          <input type="date" name="from" defaultValue={f.from} className="input" title={t("شراء من", "Purchased from")} />
          <input type="date" name="to" defaultValue={f.to} className="input" title={t("شراء إلى", "Purchased to")} />
          <div className="flex gap-2"><button className="btn-primary">{t("تطبيق", "Apply")}</button><Link href="/assets" className="btn-secondary">{t("مسح", "Clear")}</Link></div>
        </form>
      </Card>
      <Card title={<>{lang === "ar" ? VIEWS[view]?.ar : VIEWS[view]?.en} · {list.length} {t("سجل", "records")}</>}
        actions={<div className="flex gap-2">
          {can(user, "export") && <a className="btn-secondary btn-sm" href={`/assets/export${qs(f as any)}`}>{t("تصدير Excel", "Export Excel (CSV)")}</a>}
          <Link className="btn-secondary btn-sm" href={`/assets/print${qs(f as any)}`}>PDF</Link>
        </div>}>
        {list.length === 0 ? <Empty>{t("لا توجد أصول مطابقة", "No matching assets")}</Empty> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr>
                <th>{t("رقم الأصل", "Asset no.")}</th><th>{t("النوع", "Type")}</th><th>{t("الماركة/الطراز", "Brand/model")}</th><th>{t("الفرع/الموقع", "Branch/location")}</th>
                <th>{t("التخصيص", "Allocation")}</th><th>{t("الحالة المادية", "Condition")}</th><th>{t("الخدمة", "Service")}</th><th>{t("الحائز", "Holder")}</th><th>{t("الضمان", "Warranty")}</th>
              </tr></thead>
              <tbody>
                {list.map((a) => {
                  const ty = getAssetType(a.typeId);
                  const b = getBranch(a.branchId);
                  return (
                    <tr key={a.id}>
                      <td><Link className="link font-mono" href={`/assets/${a.id}`}>{a.tag}</Link><div className="text-xs text-slate-400">{a.serial}</div></td>
                      <td>{ty ? L(ty) : a.typeId}</td>
                      <td>{a.brand} {a.model}</td>
                      <td>{b ? L(b) : a.branchId}<div className="text-xs text-slate-400">{a.location}</div></td>
                      <td><SBadge v={a.allocation} lang={lang} /></td>
                      <td><SBadge v={a.condition} lang={lang} /></td>
                      <td><SBadge v={a.service} lang={lang} /></td>
                      <td>{a.holderId ? <Link className="link" href={`/custody/${a.custodyId}`}>{userName(a.holderId, lang)}</Link> : "—"}</td>
                      <td>{fmtDate(a.warrantyEnd, lang, calendar, false)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

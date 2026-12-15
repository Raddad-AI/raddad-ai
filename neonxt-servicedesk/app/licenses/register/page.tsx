import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate, fmtMoney } from "@/lib/i18n";
import { getDept, departments, branches } from "@/lib/directory";
import { entitlements, assignmentRows, planLabel, isExpired, plans } from "@/lib/modules/licenses";
import { getContract } from "@/lib/modules/vendors";
import { PageHeader, Card, Badge, Req } from "@/components/ui";
import { LicTabs } from "../_parts/LicTabs";

export default async function Register({ searchParams }: { searchParams: { planId?: string; departmentId?: string; branchId?: string; status?: string; q?: string } }) {
  await syncDb();
  const user = requireUser("license.view");
  const { t, lang, calendar } = i18n();
  const cost = can(user, "license.cost.view");
  const rows = assignmentRows({ planId: searchParams.planId || undefined, departmentId: searchParams.departmentId || undefined, branchId: searchParams.branchId || undefined, status: searchParams.status || undefined, q: searchParams.q || undefined });
  return (
    <div>
      <PageHeader code="13" title={t("سجل التراخيص", "License register")} actions={<a className="btn-secondary" href="/licenses/reports/export?r=register">CSV</a>} />
      <LicTabs t={t} active="register" />
      <Card title={<>{t("الاستحقاقات المشتراة (حسب المنتج والخطة والعقد)", "Purchased entitlements (per product, plan & contract)")}<Req ids="BR-13-04 · BR-13-06" /></>}>
        <div className="overflow-x-auto"><table className="table">
          <thead><tr><th>{t("الخطة", "Plan")}</th><th>{t("رقم الاشتراك", "Subscription")}</th><th>{t("العقد", "Contract")}</th><th>{t("النوع/النطاق", "Type / scope")}</th><th>{t("الكمية", "Qty")}</th>{cost && <th>{t("السعر", "Unit cost")}</th>}<th>{t("الدورة", "Cycle")}</th><th>{t("البداية – النهاية", "Start – end")}</th><th>{t("الحالة", "Status")}</th><th>{t("المصدر", "Source")}</th></tr></thead>
          <tbody>{entitlements().map((e) => (
            <tr key={e.id}>
              <td><Link className="link" href={`/licenses/register/${e.planId}`}>{planLabel(e.planId, lang)}</Link></td>
              <td className="font-mono text-xs">{e.subscriptionNo}{e.hasKey && <span className="ms-1.5 text-2xs text-slate-400">key</span>}</td>
              <td>{e.contractId ? <Link className="link" href={`/vendors/contracts/${e.contractId}`}>{getContract(e.contractId)?.number}</Link> : "—"}</td>
              <td className="text-xs">{e.entitlementType} / {e.usageScope}</td>
              <td>{e.quantity}</td>
              {cost && <td className="text-xs">{fmtMoney(e.unitCost, e.currency, lang)} {e.discountPct ? `−${e.discountPct}%` : ""} +{e.taxPct}% {t("ضريبة", "tax")}</td>}
              <td>{e.billingCycle}</td>
              <td className="text-xs">{fmtDate(e.startDate, lang, calendar, false)} – {fmtDate(e.endDate, lang, calendar, false)}</td>
              <td><Badge tone={isExpired(e) ? "breached" : e.suspended ? "warning" : "ok"}>{isExpired(e) ? t("منتهي", "Expired") : e.suspended ? t("موقوف", "Suspended") : t("ساري", "Valid")}</Badge></td>
              <td className="text-xs">{e.source} · {fmtDate(e.lastUpdateAt, lang, calendar)}</td>
            </tr>))}
          </tbody>
        </table></div>
      </Card>
      <Card className="mt-4" title={<>{t("التخصيصات (لكل موظف أو جهاز)", "Assignments (per employee or device)")}<Req ids="BR-13-05 · BR-13-34" /></>}>
        <form className="mb-3 flex flex-wrap gap-2">
          <select name="planId" defaultValue={searchParams.planId ?? ""} className="input max-w-xs"><option value="">{t("كل الخطط", "All plans")}</option>{plans().map((p) => <option key={p.id} value={p.id}>{planLabel(p.id, lang)}</option>)}</select>
          <select name="departmentId" defaultValue={searchParams.departmentId ?? ""} className="input max-w-xs"><option value="">{t("كل الإدارات", "All departments")}</option>{departments().map((d) => <option key={d.id} value={d.id}>{lang === "ar" ? d.nameAr : d.nameEn}</option>)}</select>
          <select name="branchId" defaultValue={searchParams.branchId ?? ""} className="input max-w-xs"><option value="">{t("كل الفروع", "All branches")}</option>{branches().map((d) => <option key={d.id} value={d.id}>{lang === "ar" ? d.nameAr : d.nameEn}</option>)}</select>
          <select name="status" defaultValue={searchParams.status ?? ""} className="input max-w-xs"><option value="">{t("كل الحالات", "All statuses")}</option>{["reserved", "pending_verification", "active", "revoke_pending", "revoked", "released"].map((s) => <option key={s}>{s}</option>)}</select>
          <input name="q" defaultValue={searchParams.q} className="input max-w-xs" placeholder={t("رقم وظيفي / أصل", "Employee no. / asset")} />
          <button className="btn-secondary">{t("بحث", "Search")}</button>
        </form>
        <div className="overflow-x-auto"><table className="table">
          <thead><tr><th>ID</th><th>{t("الترخيص", "License")}</th><th>{t("الموظف/الأصل", "Employee / asset")}</th><th>{t("الإدارة", "Department")}</th><th>{t("الحالة", "Status")}</th><th>{t("التخصيص/التحقق", "Assigned / verified")}</th><th>{t("مصدر التحقق", "Verification source")}</th><th>{t("الإلغاء", "Revoked")}</th></tr></thead>
          <tbody>{rows.slice(0, 300).map((a) => (
            <tr key={a.id}>
              <td className="font-mono text-xs">{a.id}</td><td><Link className="link" href={`/licenses/register/${a.planId}`}>{planLabel(a.planId, lang)}</Link></td>
              <td>{a.employeeNo ?? a.assetTag}</td><td className="text-xs">{lang === "ar" ? getDept(a.departmentId)?.nameAr : getDept(a.departmentId)?.nameEn}</td>
              <td><Badge>{a.status}</Badge></td><td className="text-xs">{fmtDate(a.verifiedAt ?? a.reservedAt, lang, calendar, false)}</td>
              <td className="text-xs">{a.verificationSource ?? "—"}</td><td className="text-xs">{fmtDate(a.revokedAt, lang, calendar, false)}</td>
            </tr>))}
          </tbody>
        </table></div>
        {rows.length > 300 && <p className="mt-2 text-xs text-slate-400">{t("عرض أول 300 سجل – استخدم التصفية أو التصدير", "Showing first 300 – use filters or export")} ({rows.length})</p>}
      </Card>
    </div>
  );
}

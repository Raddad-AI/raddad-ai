import { syncDb } from "@/lib/remote";
import { requireUser, i18n } from "@/lib/session";
import { assetRow, filterAssets, VIEWS, al } from "@/lib/modules/assets";
import { audit } from "@/lib/audit";
import { fmtDate } from "@/lib/i18n";
import { nowIso } from "@/lib/clock";
import { PrintButton } from "../PrintButton";
import { pickFilter } from "../_shared";

/** BR-09-22 printable (PDF) asset report for the current filter. */
export default async function PrintAssets({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await syncDb();
  const user = requireUser("asset.view");
  const { t, lang, calendar } = i18n();
  const f = pickFilter(searchParams);
  const rows = filterAssets(user, f).map(assetRow);
  audit(user.id, "asset.print", "asset", "*", { detail: `${rows.length} rows` });
  const v = VIEWS[f.view ?? "all"];
  return (
    <div className="bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">{t("تقرير سجل الأصول", "Asset register report")} – {lang === "ar" ? v?.ar : v?.en}</h1>
          <div className="text-xs text-slate-500">{fmtDate(nowIso(), lang, calendar)} · {rows.length} {t("سجل", "records")} · {Object.entries(f).filter(([k]) => k !== "view").map(([k, x]) => `${k}=${x}`).join(", ")}</div>
        </div>
        <PrintButton label={t("طباعة / حفظ PDF", "Print / save PDF")} />
      </div>
      <table className="table text-xs">
        <thead><tr><th>{t("رقم الأصل", "Asset no.")}</th><th>{t("التسلسلي", "Serial")}</th><th>{t("النوع", "Type")}</th><th>{t("الماركة/الطراز", "Brand/model")}</th><th>{t("المورد", "Vendor")}</th><th>{t("الفرع/الموقع", "Branch/location")}</th><th>{t("التخصيص", "Allocation")}</th><th>{t("الحالة", "Condition")}</th><th>{t("الخدمة", "Service")}</th><th>{t("الحائز", "Holder")}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td>{r.tag}</td><td>{r.serial}</td><td>{r.type}</td><td>{r.brand} {r.model}</td><td>{r.vendor}</td><td>{r.branch} / {r.location}</td><td>{al(r.allocation, lang)}</td><td>{al(r.condition, lang)}</td><td>{al(r.service, lang)}</td><td>{r.holder} {r.holderNo}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import { notFound, redirect } from "next/navigation";
import { requireUser, i18n } from "@/lib/session";
import { canViewCustody, getCustody } from "@/lib/modules/custody";
import { getAssetType, al } from "@/lib/modules/assets";
import { getBranch, getDept, userName } from "@/lib/directory";
import { audit } from "@/lib/audit";
import { fmtDate } from "@/lib/i18n";
import { PrintButton } from "../../../assets/PrintButton";

/** BR-09-09 printable paper handover form (assets, condition, accessories, terms, signatures). */
export default async function HandoverForm({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const c = getCustody(params.id);
  if (!c) notFound();
  if (!canViewCustody(user, c)) redirect("/forbidden");
  audit(user.id, "custody.form.print", "custody", c.id);
  const L = (x?: { nameAr: string; nameEn: string }) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : "—");
  const terms = Array.from(new Set(c.items.map((i) => { const ty = getAssetType(i.typeId); return lang === "ar" ? ty?.handoverTemplate.termsAr : ty?.handoverTemplate.termsEn; }).filter(Boolean)));
  return (
    <div className="mx-auto max-w-3xl bg-white p-6 text-sm">
      <div className="mb-4 flex items-start justify-between">
        <div><h1 className="text-xl font-bold">{t("نموذج تسليم عهدة", "Custody handover form")}</h1><div className="text-slate-500">BCare IT · {c.id}</div></div>
        <PrintButton label={t("طباعة", "Print")} />
      </div>
      <table className="table mb-4"><tbody>
        <tr><th>{t("الموظف", "Employee")}</th><td>{L(c.employeeSnapshot)}</td><th>{t("الرقم الوظيفي", "Employee no.")}</th><td>{c.employeeSnapshot.employeeNo}</td></tr>
        <tr><th>{t("الإدارة", "Department")}</th><td>{L(getDept(c.employeeSnapshot.departmentId))}</td><th>{t("الفرع", "Branch")}</th><td>{L(getBranch(c.employeeSnapshot.branchId))}</td></tr>
        <tr><th>{t("الموقع", "Location")}</th><td>{c.location}</td><th>{t("تاريخ التسليم", "Handover date")}</th><td>{fmtDate(c.handoverDate, lang, calendar, false)}</td></tr>
        <tr><th>{t("المسؤول عن التسليم", "Responsible")}</th><td>{userName(c.responsibleId, lang)}</td><th>{t("طريقة التأكيد", "Method")}</th><td>{al(c.method, lang)}</td></tr>
      </tbody></table>
      <table className="table mb-4"><thead><tr><th>#</th><th>{t("رقم الأصل", "Asset no.")}</th><th>{t("الوصف", "Description")}</th><th>{t("الحالة", "Condition")}</th><th>{t("الملحقات", "Accessories")}</th></tr></thead>
        <tbody>{c.items.map((i, n) => <tr key={i.assetId}><td>{n + 1}</td><td className="font-mono">{i.tag}</td><td>{i.description}</td><td>{al(i.condition, lang)}</td><td>{i.accessories.join("، ") || "—"}</td></tr>)}</tbody></table>
      {terms.map((x, i) => <p key={i} className="mb-2">{x}</p>)}
      <div className="mt-10 grid grid-cols-2 gap-10">
        <div className="border-t border-slate-400 pt-1">{t("توقيع الموظف والتاريخ", "Employee signature & date")}</div>
        <div className="border-t border-slate-400 pt-1">{t("توقيع مسؤول IT", "IT officer signature")}</div>
      </div>
    </div>
  );
}

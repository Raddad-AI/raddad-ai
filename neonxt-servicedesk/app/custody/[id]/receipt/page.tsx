import { syncDb } from "@/lib/remote";
import { notFound, redirect } from "next/navigation";
import { requireUser, i18n } from "@/lib/session";
import { canViewCustody, getCustody } from "@/lib/modules/custody";
import { al } from "@/lib/modules/assets";
import { getBranch, getDept, userName } from "@/lib/directory";
import { audit } from "@/lib/audit";
import { fmtDate } from "@/lib/i18n";
import { Notice } from "@/components/ui";
import { PrintButton } from "../../../assets/PrintButton";

/** BR-09-12 / BR-09-16: PDF-style handover receipt or return proof (printable), per permission. */
export default async function Receipt({ params, searchParams }: { params: { id: string }; searchParams: { proof?: string } }) {
  await syncDb();
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const c = getCustody(params.id);
  if (!c) notFound();
  if (!canViewCustody(user, c)) redirect("/forbidden");
  const proof = searchParams.proof ? c.returnProofs.find((p) => p.no === searchParams.proof) : undefined;
  if (!proof && !c.confirmation) return <Notice tone="warn">{t("لا يوجد إيصال: العهدة غير مؤكدة بعد", "No receipt: custody is not confirmed yet")}</Notice>;
  audit(user.id, proof ? "custody.returnproof.view" : "custody.receipt.view", "custody", c.id, { detail: proof?.no ?? c.confirmation?.receiptNo });
  const L = (x?: { nameAr: string; nameEn: string }) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : "—");
  const items = proof ? c.items.filter((i) => proof.assetIds.includes(i.assetId)) : c.items;
  return (
    <div className="mx-auto max-w-3xl bg-white p-6 text-sm">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold">{proof ? t("إثبات إرجاع عهدة", "Custody return proof") : t("إيصال استلام عهدة", "Custody handover receipt")}</h1>
          <div className="font-mono text-slate-500">{proof ? proof.no : c.confirmation!.receiptNo} · {c.id}</div>
        </div>
        <PrintButton label={t("طباعة / حفظ PDF", "Print / save PDF")} />
      </div>
      <table className="table mb-4"><tbody>
        <tr><th>{t("الموظف", "Employee")}</th><td>{L(c.employeeSnapshot)} ({c.employeeSnapshot.employeeNo})</td></tr>
        <tr><th>{t("الإدارة / الفرع", "Department / branch")}</th><td>{L(getDept(c.employeeSnapshot.departmentId))} / {L(getBranch(c.employeeSnapshot.branchId))} · {c.location}</td></tr>
        <tr><th>{t("تاريخ التسليم", "Handover date")}</th><td>{fmtDate(c.handoverDate, lang, calendar, false)}</td></tr>
        {proof ? <tr><th>{t("تاريخ الاستلام الفعلي", "Actual receipt")}</th><td>{fmtDate(proof.at, lang, calendar)} · {t("بواسطة", "by")} {userName(proof.byId, lang)}</td></tr>
          : <tr><th>{t("التأكيد", "Confirmation")}</th><td>{fmtDate(c.confirmation!.at, lang, calendar)} · {al(c.confirmation!.method, lang)} · {t("بواسطة", "by")} {userName(c.confirmation!.actorId, lang)}{c.paper?.verifiedById ? ` · ${t("راجعه", "verified by")} ${userName(c.paper.verifiedById, lang)}` : ""}</td></tr>}
      </tbody></table>
      <table className="table"><thead><tr><th>{t("رقم الأصل", "Asset no.")}</th><th>{t("الوصف", "Description")}</th><th>{t("الحالة", "Condition")}</th><th>{t("الملحقات", "Accessories")}</th>{proof && <th>{t("الفحص", "Inspection")}</th>}</tr></thead>
        <tbody>{items.map((i) => (
          <tr key={i.assetId}><td className="font-mono">{i.tag}</td><td>{i.description}</td><td>{al(proof ? i.returnCondition : i.condition, lang)}</td><td>{(proof ? i.returnAccessories ?? [] : i.accessories).join("، ") || "—"}</td>
            {proof && <td>{i.inspectionPassed ? t("اجتاز", "Passed") : t("لم يجتز", "Failed")}{i.returnNotes ? ` – ${i.returnNotes}` : ""}</td>}</tr>
        ))}</tbody></table>
      <p className="mt-6 text-xs text-slate-400">{t("وثيقة صادرة إلكترونيًا من NEONXT ITSM.", "Electronically issued by NEONXT ITSM.")} {fmtDate(new Date().toISOString(), lang, calendar)}</p>
    </div>
  );
}

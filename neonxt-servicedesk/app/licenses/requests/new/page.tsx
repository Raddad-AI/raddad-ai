import { syncDb } from "@/lib/remote";
import { redirect } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can, isStaff } from "@/lib/rbac";
import { fmtMoney } from "@/lib/i18n";
import { users } from "@/lib/directory";
import { planCounts, annualSeatCost, requestLicense, products, plans, eligibilityError, getPlan } from "@/lib/modules/licenses";
import { vendors, contracts, licSettings } from "@/lib/modules/vendors";
import { licenseTemplateFields } from "@/lib/seed/licenses";
import { DynamicForm } from "@/components/DynamicForm";
import { PageHeader, Card, Req, Notice, Field } from "@/components/ui";

export default async function NewLicenseRequest({ searchParams }: { searchParams: { for?: string } }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "license.request") && !can(user, "license.assign")) redirect("/forbidden");
  const { t, lang } = i18n();
  const canOnBehalf = isStaff(user) || users().some((u) => u.managerId === user.id);
  const subject = (canOnBehalf && users().find((u) => u.id === searchParams.for)) || user;
  // employee/device first, then vendor → product → plan dependent lists with live availability, cost & eligibility (BR-13-14)
  const fields = licenseTemplateFields("new", { vendors: vendors(), products: products(), plans: plans().filter((p) => p.unit === "per_device" || !eligibilityError(p, { user: subject })), contracts: contracts(), modelFields: licSettings().modelFields ?? {} });
  const planField = fields.find((f) => f.key === "planId")!;
  planField.options = planField.options!.map((o) => {
    const p = getPlan(o.value);
    if (!p) return o;
    const c = planCounts(p.id);
    const cost = annualSeatCost(p.id);
    const extra = ` — ${c.available} ${lang === "ar" ? "متاح" : "available"} · ${fmtMoney(cost, "SAR", lang)}/${lang === "ar" ? "سنة" : "yr"} · ${p.unit}/${p.billingCycle}${c.available ? "" : lang === "ar" ? " (سينتظر التوريد)" : " (will wait for supply)"}`;
    return { ...o, labelAr: o.labelAr + extra, labelEn: o.labelEn + extra };
  });
  async function submit(fd: FormData) {
    "use server"; const { t } = i18n();
    await run("/licenses/requests/new", (u) => {
      const extra: Record<string, any> = {};
      for (const k of ["vendorId", "productId", "usageUnits", "sharedPool"]) if (str(fd, "f_" + k)) extra[k] = str(fd, "f_" + k);
      const r = requestLicense(u, { planId: str(fd, "f_planId"), beneficiaryId: str(fd, "beneficiaryId") || undefined, assetTag: str(fd, "f_assetTag") || undefined, reason: str(fd, "f_reason"), extra });
      return `/licenses/requests/${r.id}`;
    }, t("تم إرسال الطلب", "Request submitted"));
  }
  return (
    <div>
      <PageHeader code="13" title={t("طلب ترخيص جديد", "New license request")} />
      <Notice>{t("يُحجز مقعد تلقائيًا إن توفر؛ وإلا ينتظر الطلب التوريد. لا يتم التنفيذ قبل اكتمال الموافقات.", "A seat is reserved automatically if available; otherwise the request waits for supply. Nothing is executed before approvals.")}</Notice>
      {canOnBehalf && (
        <form className="mb-4 flex items-end gap-2">
          <Field label={t("الموظف المستفيد", "Employee")}><select name="for" defaultValue={subject.id} className="input">{users().filter((u) => u.status === "active").map((u) => <option key={u.id} value={u.id}>{lang === "ar" ? u.nameAr : u.nameEn}</option>)}</select></Field>
          <button className="btn-secondary">{t("تحديث الخطط المؤهلة", "Refresh eligible plans")}</button>
        </form>
      )}
      <form action={submit}>
        <input type="hidden" name="beneficiaryId" value={subject.id} />
        <Card title={<>{t("المورد ← المنتج ← الخطة", "Vendor → product → plan")}<Req ids="BR-13-14 · BR-13-10" /></>}>
          <DynamicForm fields={fields} lang={lang} namePrefix="f_" />
          <button className="btn-primary mt-4">{t("إرسال", "Submit")}</button>
        </Card>
      </form>
    </div>
  );
}

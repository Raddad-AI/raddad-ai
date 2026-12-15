import { syncDb } from "@/lib/remote";
import { requireUser, i18n } from "@/lib/session";
import { revealActivationKey, getEntitlement, canExplicit } from "@/lib/modules/licenses";
import { PageHeader, Card, Notice, Req } from "@/components/ui";

/** Restricted secure-store view: rendered on demand, never in lists/reports/notifications; each view is audited without the value. */
export default async function RevealKey({ params }: { params: { planId: string; entId: string } }) {
  await syncDb();
  const user = requireUser("license.view");
  const { t } = i18n();
  if (!canExplicit(user, "license.key.view")) return <Notice tone="error">{t("غير مصرح", "Not authorized")}</Notice>;
  const e = getEntitlement(params.entId);
  let value = "";
  try { value = revealActivationKey(user, params.entId); } catch { value = ""; }
  return (
    <div>
      <PageHeader code="13" title={t("مفتاح التفعيل", "Activation key")} subtitle={e?.subscriptionNo} />
      <Card title={<>{t("قيمة سرية", "Secret value")}<Req ids="BR-13-08" /></>}>
        <Notice tone="warn">{t("تم تسجيل عملية الكشف في سجل التدقيق دون القيمة.", "This reveal was recorded in the audit log without the value.")}</Notice>
        <code className="block rounded bg-slate-900 p-3 font-mono text-emerald-300">{value || "—"}</code>
        <a className="link mt-3 inline-block" href={`/licenses/register/${params.planId}`}>{t("رجوع", "Back")}</a>
      </Card>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { i18n } from "@/lib/session";
import { Icon } from "@/components/Icon";

export default async function Forbidden() {
  await syncDb();
  const { t } = i18n();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-500"><Icon name="shield" size={20} /></span>
      <h1 className="mt-4 text-[18px] font-semibold text-slate-900">{t("لا تملك صلاحية الوصول", "You don't have access")}</h1>
      <p className="mt-1.5 text-[13.5px] text-slate-500">{t("هذه الصفحة غير متاحة لدورك الحالي، وتم تسجيل المحاولة في سجل التدقيق.", "This page isn't available for your role. The attempt was recorded in the audit log.")}</p>
      <Link href="/" className="btn-secondary mt-6">{t("العودة للرئيسية", "Back to home")}</Link>
    </div>
  );
}

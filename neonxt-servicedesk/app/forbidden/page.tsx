import { i18n } from "@/lib/session";
export default function Forbidden() {
  const { t } = i18n();
  return <div className="card p-10 text-center"><div className="text-4xl">⛔</div><h1 className="mt-3 text-xl font-bold">{t("غير مصرح", "Not authorized")}</h1><p className="mt-2 text-sm text-slate-500">{t("ليس لديك صلاحية للوصول لهذه الصفحة. تم تسجيل المحاولة.", "You do not have access to this page. The attempt was logged.")}</p></div>;
}

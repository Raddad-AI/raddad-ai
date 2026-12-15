import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { requestableTypes, typeVersion } from "@/lib/modules/changes";
import { PageHeader, Card, Badge, Empty, Req } from "@/components/ui";

export default async function NewChange() {
  await syncDb();
  const user = requireUser("change.request");
  const { t, lang } = i18n();
  const list = requestableTypes(user);
  return (
    <div>
      <PageHeader code="08" title={t("طلب تغيير تقني", "Request an IT change")} subtitle={t("الأنواع المنشورة والمتاحة لصلاحياتك", "Published change types available to you")} />
      <Card title={<>{t("أنواع التغيير", "Change types")}<Req ids="BR-08-01 · BR-08-02" /></>}>
        {!list.length ? <Empty>{t("لا توجد أنواع متاحة", "No change types available")}</Empty> : (
          <ul className="grid gap-3 md:grid-cols-2">{list.map((ct) => { const b = typeVersion(ct.id)!.body; return (
            <li key={ct.id} className="rounded border border-slate-200 p-3">
              <Link href={`/changes/new/${ct.key}`} className="link font-semibold">{lang === "ar" ? b.nameAr : b.nameEn}</Link>
              <div className="mt-1 flex gap-1"><Badge tone={b.classification === "Standard" ? "Low" : "Normal"}>{b.classification}</Badge><Badge>{b.risk}</Badge><span className="text-xs text-slate-400">v{ct.currentVersion}</span></div>
              {(b.descriptionAr || b.descriptionEn) && <p className="mt-1 text-xs text-slate-500">{lang === "ar" ? b.descriptionAr : b.descriptionEn}</p>}
            </li>); })}</ul>)}
        <p className="mt-4 text-xs text-slate-500">{t("لطلب تغيير عام أو طارئ استخدم", "For a general or emergency change use")} <Link className="link" href="/changes/new/general">{t("التغيير العام", "General infrastructure change")}</Link></p>
      </Card>
    </div>
  );
}

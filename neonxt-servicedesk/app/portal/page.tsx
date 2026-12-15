import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { categories, visibleTemplates } from "@/lib/modules/catalog";
import { PageHeader, Card, Req, Badge } from "@/components/ui";

export default async function Portal({ searchParams }: { searchParams: { q?: string } }) {
  await syncDb();
  const user = requireUser("portal.use");
  const { t, lang } = i18n();
  const q = (searchParams.q ?? "").toLowerCase();
  const list = visibleTemplates(user).filter((x) => !q || x.nameAr.includes(q) || x.nameEn.toLowerCase().includes(q) || x.key.includes(q));
  const cats = categories().filter((c) => !c.parentId && list.some((x) => x.categoryId === c.id)).sort((a, b) => a.order - b.order);
  return (
    <div>
      <PageHeader code="01" title={t("بوابة الخدمات", "Service portal")} subtitle={t("أبلغ عن عطل أو اطلب خدمة حسب صلاحياتك", "Report an issue or request a service based on your permissions")} />
      <form className="mb-5 flex gap-2">
        <input name="q" defaultValue={searchParams.q} className="input max-w-md" placeholder={t("ابحث عن خدمة…", "Search services…")} />
        <button className="btn-secondary">{t("بحث", "Search")}</button>
        <Req ids="BR-01-01 · BR-01-02 · BR-03-01" />
      </form>
      <div className="grid gap-4 lg:grid-cols-2">
        {cats.map((c) => (
          <Card key={c.id} title={lang === "ar" ? c.nameAr : c.nameEn}>
            <ul className="divide-y divide-slate-100">
              {list.filter((x) => x.categoryId === c.id).map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <Link href={`/portal/new/${x.key}`} className="link font-semibold">{lang === "ar" ? x.nameAr : x.nameEn}</Link>
                    {(x.descriptionAr || x.descriptionEn) && <div className="text-xs text-slate-500">{lang === "ar" ? x.descriptionAr : x.descriptionEn}</div>}
                  </div>
                  <Badge tone={x.kind === "incident" ? "High" : x.kind === "change" ? "Medium" : "Normal"}>{x.kind === "incident" ? t("عطل", "Incident") : x.kind === "change" ? t("تغيير", "Change") : t("طلب", "Request")}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str } from "@/lib/session";
import { categories, templates, createTemplate, createCategory, latestDraft } from "@/lib/modules/catalog";
import { teams } from "@/lib/directory";
import { slaPolicies } from "@/lib/modules/sla";
import { PageHeader, Card, Badge, Req } from "@/components/ui";

export default async function CatalogAdmin() {
  await syncDb();
  requireUser("catalog.manage");
  const { t, lang } = i18n();
  const cats = categories();
  async function addTemplate(fd: FormData) {
    "use server";
    await run("/admin/catalog", (u) => "/admin/catalog/" + createTemplate(u, { key: str(fd, "key"), kind: str(fd, "kind") as any, categoryId: str(fd, "categoryId"), nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), descriptionAr: str(fd, "descriptionAr"), teamId: str(fd, "teamId"), slaPolicyId: str(fd, "slaPolicyId") }).id);
  }
  async function addCategory(fd: FormData) {
    "use server";
    await run("/admin/catalog", (u) => createCategory(u, { nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), parentId: str(fd, "parentId") || undefined }), lang === "ar" ? "تمت إضافة التصنيف" : "Category added");
  }
  return (
    <div>
      <PageHeader code="03" title={t("إدارة كتالوج الخدمات", "Service catalog administration")} subtitle={t("التصنيف ← الفرع ← نوع الطلب ← النموذج ← الموافقة/SLA. كل تعديل يُنشئ إصدارًا جديدًا.", "Category → Subcategory → Request type → Form → Approval/SLA. Every change creates a new version.")} />
      <Card title={<>{t("أنواع الخدمات", "Service types")} ({templates().length})<Req ids="BR-03-01 · BR-03-02 · BR-03-03" /></>}>
        <table className="table">
          <thead><tr><th>{t("الرمز", "Code")}</th><th>{t("الخدمة", "Service")}</th><th>{t("التصنيف", "Category")}</th><th>{t("النوع", "Kind")}</th><th>{t("الإصدار المنشور", "Published")}</th><th>{t("مسودة", "Draft")}</th><th>{t("الحالة", "State")}</th></tr></thead>
          <tbody>{templates().map((s) => {
            const c = cats.find((x) => x.id === s.categoryId);
            return (
              <tr key={s.id}>
                <td className="font-mono text-xs">{s.id}</td>
                <td><Link className="link" href={`/admin/catalog/${s.id}`}>{lang === "ar" ? s.nameAr : s.nameEn}</Link><div className="text-xs text-slate-500">{s.key}</div></td>
                <td>{lang === "ar" ? c?.nameAr : c?.nameEn}</td>
                <td>{s.kind}</td>
                <td>{s.currentVersion ? `v${s.currentVersion}` : "—"}</td>
                <td>{latestDraft(s.id) ? <Badge tone="warning">v{latestDraft(s.id)!.version}</Badge> : "—"}</td>
                <td><Badge tone={s.active ? "ok" : "slate"}>{s.active ? t("فعّال", "Active") : t("موقوف", "Disabled")}</Badge></td>
              </tr>
            );
          })}</tbody>
        </table>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t("نوع خدمة جديد", "New service type")}>
          <form action={addTemplate} className="grid gap-2 sm:grid-cols-2">
            <input name="key" required className="input" placeholder="key (e.g. access-new-system)" dir="ltr" />
            <select name="kind" className="input"><option value="request">request</option><option value="incident">incident</option><option value="change">change</option></select>
            <input name="nameAr" required className="input" placeholder="الاسم بالعربية" />
            <input name="nameEn" required className="input" placeholder="English name" dir="ltr" />
            <select name="categoryId" className="input" required>{cats.map((c) => <option key={c.id} value={c.id}>{c.parentId ? "— " : ""}{lang === "ar" ? c.nameAr : c.nameEn}</option>)}</select>
            <select name="teamId" className="input">{teams().map((x) => <option key={x.id} value={x.id}>{lang === "ar" ? x.nameAr : x.nameEn}</option>)}</select>
            <select name="slaPolicyId" className="input">{slaPolicies().map((p) => <option key={p.id} value={p.id}>{lang === "ar" ? p.nameAr : p.nameEn}</option>)}</select>
            <input name="descriptionAr" className="input" placeholder={t("وصف مختصر", "Short description")} />
            <button className="btn-primary sm:col-span-2">{t("إنشاء (كمسودة)", "Create (as draft)")}</button>
          </form>
        </Card>
        <Card title={t("تصنيف جديد", "New category")}>
          <form action={addCategory} className="grid gap-2">
            <input name="nameAr" required className="input" placeholder="الاسم بالعربية" />
            <input name="nameEn" required className="input" placeholder="English name" dir="ltr" />
            <select name="parentId" className="input"><option value="">{t("تصنيف رئيسي", "Top-level")}</option>{cats.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>{lang === "ar" ? c.nameAr : c.nameEn}</option>)}</select>
            <button className="btn-secondary">{t("إضافة", "Add")}</button>
          </form>
        </Card>
      </div>
    </div>
  );
}

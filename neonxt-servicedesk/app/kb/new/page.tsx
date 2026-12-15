import { syncDb } from "@/lib/remote";
import { requireUser, i18n, run, str } from "@/lib/session";
import { createArticle } from "@/lib/modules/knowledge";
import { PageHeader, Card, Req } from "@/components/ui";

export default async function NewArticle({ searchParams }: { searchParams: { problemId?: string } }) {
  await syncDb();
  requireUser("kb.write");
  const { t, lang } = i18n();
  async function create(fd: FormData) {
    "use server";
    await run("/kb/new", (u) => `/kb/${createArticle(u, { title: str(fd, "title"), body: str(fd, "body"), category: str(fd, "category"), tags: str(fd, "tags").split(","), audience: str(fd, "audience") === "all" ? "all" : "it", problemId: str(fd, "problemId") || undefined }).id}`, lang === "ar" ? "تم حفظ المسودة" : "Draft saved");
  }
  return (
    <div>
      <PageHeader code="07" title={t("مقال معرفة جديد (مسودة)", "New knowledge article (draft)")} />
      <Card title={<>{t("المحتوى", "Content")}<Req ids="BR-07-03" /></>}>
        <form action={create} className="space-y-3">
          <input type="hidden" name="problemId" value={searchParams.problemId ?? ""} />
          <input name="title" className="input" placeholder={t("العنوان", "Title")} required />
          <textarea name="body" className="input min-h-[200px]" placeholder={t("الخطوات / الحل", "Steps / solution")} required />
          <div className="grid gap-3 sm:grid-cols-3">
            <input name="category" className="input" placeholder={t("التصنيف", "Category")} />
            <input name="tags" className="input" placeholder={t("وسوم مفصولة بفواصل", "Tags, comma separated")} />
            <select name="audience" className="input"><option value="it">{t("موظفو التقنية فقط", "IT staff only")}</option><option value="all">{t("جميع الموظفين", "All employees")}</option></select>
          </div>
          <button className="btn-primary">{t("حفظ كمسودة", "Save draft")}</button>
        </form>
      </Card>
    </div>
  );
}

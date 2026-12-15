import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { search, visibleArticles } from "@/lib/modules/knowledge";
import { userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Empty, Req, Tabs } from "@/components/ui";

export default async function Kb({ searchParams }: { searchParams: { q?: string; view?: string } }) {
  await syncDb();
  const user = requireUser("kb.read");
  const { t, lang, calendar } = i18n();
  const editor = can(user, "kb.write") || can(user, "kb.approve");
  const view = editor ? searchParams.view ?? "published" : "published";
  const base = searchParams.q ? search(user, searchParams.q) : [...visibleArticles(user)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const list = base.filter((a) => (view === "published" ? a.status === "published" : view === "workflow" ? ["draft", "review", "approved"].includes(a.status) : view === "archived" ? a.status === "archived" : true));
  return (
    <div>
      <PageHeader code="07" title={t("قاعدة المعرفة", "Knowledge base")} subtitle={t("حلول ومقالات منشورة حسب الجمهور المصرح له", "Solutions and articles published to your audience")}
        actions={can(user, "kb.write") ? <Link href="/kb/new" className="btn-primary">{t("مقال جديد", "New article")}</Link> : undefined} />
      <form className="mb-4 flex gap-2"><input type="hidden" name="view" value={view} /><input name="q" defaultValue={searchParams.q} className="input max-w-md" placeholder={t("ابحث في المعرفة…", "Search knowledge…")} /><button className="btn-secondary">{t("بحث", "Search")}</button><Req ids="BR-07-03" /></form>
      {editor && <Tabs active={view} tabs={[
        { key: "published", href: "/kb?view=published", label: t("المنشورة", "Published") },
        { key: "workflow", href: "/kb?view=workflow", label: t("مسودات ومراجعة", "Drafts & review"), count: visibleArticles(user).filter((a) => ["draft", "review", "approved"].includes(a.status)).length },
        { key: "archived", href: "/kb?view=archived", label: t("المؤرشفة", "Archived") },
      ]} />}
      <Card>
        {!list.length ? <Empty>{t("لا توجد مقالات", "No articles")}</Empty> : (
          <ul className="divide-y divide-slate-100">{list.map((a) => (
            <li key={a.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2"><Link href={`/kb/${a.id}`} className="link font-semibold">{a.title}</Link>
                <Badge tone={a.status === "published" ? "published" : a.status === "archived" ? "retired" : "draft"}>{a.status}</Badge>
                <Badge tone="Normal">{a.audience === "all" ? t("جميع الموظفين", "All employees") : t("موظفو التقنية", "IT staff")}</Badge>
                <span className="text-xs text-slate-400">{a.id} · {a.category} · {userName(a.authorId, lang)} · {fmtDate(a.updatedAt, lang, calendar, false)}</span></div>
              <p className="mt-1 line-clamp-2 text-sm text-slate-600">{a.body}</p>
            </li>))}</ul>)}
      </Card>
    </div>
  );
}

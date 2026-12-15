import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import { problems, createProblem, canViewProblems, correctiveActions } from "@/lib/modules/problems";
import { incidents } from "@/lib/modules/incidents";
import { users, userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Stat, Badge, Empty, Req } from "@/components/ui";
import { TERMINAL_STATUSES } from "@/lib/types";

export default async function Problems() {
  await syncDb();
  const user = requireUser();
  if (!canViewProblems(user)) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const list = [...problems()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const owners = users().filter((u) => u.status === "active" && can(u, "problem.manage"));
  const openInc = incidents().filter((x) => !TERMINAL_STATUSES.includes(x.status) || x.closedAt);
  async function create(fd: FormData) {
    "use server";
    await run("/problems", (u) => `/problems/${createProblem(u, { title: str(fd, "title"), description: str(fd, "description"), priority: (str(fd, "priority") || "Medium") as any, ownerId: str(fd, "ownerId") || undefined, incidentIds: fd.getAll("incidentIds").map(String) }).id}`, lang === "ar" ? "تم إنشاء المشكلة" : "Problem created");
  }
  return (
    <div>
      <PageHeader code="07" title={t("إدارة المشكلات", "Problem management")} subtitle={t("تجميع الحوادث المتكررة وتحليل السبب الجذري والإجراءات التصحيحية", "Group recurring incidents, root-cause analysis and corrective actions")} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("مفتوحة", "Open")} value={list.filter((p) => p.status !== "Closed").length} />
        <Stat label={t("أخطاء معروفة", "Known errors")} value={list.filter((p) => p.knownError && p.status !== "Closed").length} tone="amber" />
        <Stat label={t("بانتظار التحقق", "Awaiting verification")} value={list.filter((p) => p.status === "FixVerification").length} tone="slate" />
        <Stat label={t("مغلقة", "Closed")} value={list.filter((p) => p.status === "Closed").length} tone="green" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={<>{t("المشكلات", "Problems")}<Req ids="BR-07-01 · BR-07-02" /></>}>
          {!list.length ? <Empty>{t("لا توجد مشكلات", "No problems")}</Empty> : (
            <table className="table"><thead><tr><th>{t("الرقم", "No.")}</th><th>{t("العنوان", "Title")}</th><th>{t("الحالة", "Status")}</th><th>{t("الحوادث", "Incidents")}</th><th>{t("إجراءات مفتوحة", "Open actions")}</th><th>{t("المالك", "Owner")}</th><th>{t("أنشئت", "Created")}</th></tr></thead>
              <tbody>{list.map((p) => (
                <tr key={p.id}><td className="font-mono"><Link className="link" href={`/problems/${p.id}`}>{p.id}</Link></td>
                  <td>{p.title} {p.knownError && <Badge tone="Medium">{t("خطأ معروف", "Known error")}</Badge>}</td>
                  <td><Badge tone={p.status === "Closed" ? "Closed" : "InProgress"}>{p.status}</Badge></td><td>{p.incidentIds.length}</td>
                  <td>{correctiveActions(p.id).filter((x) => !["Done", "Cancelled"].includes(x.status)).length}</td>
                  <td className="text-xs">{userName(p.ownerId, lang)}</td><td className="text-xs">{fmtDate(p.createdAt, lang, calendar, false)}</td></tr>))}</tbody></table>)}
        </Card>
        {can(user, "problem.manage") && (
          <Card title={t("مشكلة جديدة", "New problem")}>
            <form action={create} className="space-y-2">
              <input name="title" className="input" placeholder={t("العنوان", "Title")} required />
              <textarea name="description" className="input" placeholder={t("الوصف", "Description")} />
              <select name="priority" className="input" defaultValue="Medium">{["High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select>
              <select name="ownerId" className="input" defaultValue={user.id}>{owners.map((u) => <option key={u.id} value={u.id}>{lang === "ar" ? u.nameAr : u.nameEn}</option>)}</select>
              <label className="label">{t("الحوادث المرتبطة", "Related incidents")}</label>
              <select name="incidentIds" multiple className="input min-h-[120px]">{openInc.map((x) => <option key={x.id} value={x.id}>{x.id} · {x.subject}</option>)}</select>
              <button className="btn-primary w-full">{t("إنشاء", "Create")}</button>
            </form>
          </Card>)}
      </div>
    </div>
  );
}

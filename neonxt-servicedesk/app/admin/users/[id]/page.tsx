import { syncDb } from "@/lib/remote";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { departments, getUser, teams, users } from "@/lib/directory";
import { ROLES } from "@/lib/types";
import { APPROVER_GROUPS, searchAudit, updateUser } from "@/lib/modules/admin";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Req, KV } from "@/components/ui";

export default async function EditUser({ params }: { params: { id: string } }) {
  await syncDb();
  const me = requireUser("admin.users.manage");
  const { t, lang, calendar } = i18n();
  const u = getUser(params.id);
  if (!u) notFound();
  async function save(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run(`/admin/users/${params.id}`, (actor) =>
      updateUser(actor, params.id, {
        roles: fd.getAll("roles").map(String) as any,
        approverGroups: fd.getAll("groups").map(String) as any,
        teamIds: fd.getAll("teams").map(String),
        managerId: str(fd, "managerId"),
        departmentId: str(fd, "departmentId"),
        status: str(fd, "status") as any,
      }), t("تم الحفظ وتسجيله في التدقيق", "Saved and audited"));
  }
  const history = searchAudit(me, { entityType: "user", entityId: u.id }, 20);
  const box = (name: string, value: string, checked: boolean, label: string) => (
    <label key={value} className="flex items-center gap-1 text-sm"><input type="checkbox" name={name} value={value} defaultChecked={checked} /> {label}</label>
  );
  return (
    <div>
      <PageHeader code="16" title={lang === "ar" ? u.nameAr : u.nameEn} subtitle={`${u.email} · ${u.employeeNo} · ${u.jobTitle}`} />
      <form action={save} className="space-y-4">
        <Card title={<>{t("الأدوار والصلاحيات", "Roles & permissions")}<Req ids="BR-16-01" /></>}>
          <div className="space-y-3">
            <div><span className="label">{t("الأدوار", "Roles")}</span><div className="flex flex-wrap gap-3">{ROLES.map((r) => box("roles", r, u.roles.includes(r), r))}</div></div>
            <div><span className="label">{t("مجموعات الاعتماد", "Approver groups")}</span><div className="flex flex-wrap gap-3">{APPROVER_GROUPS.map((g) => box("groups", g, u.approverGroups.includes(g), g))}</div></div>
            <div><span className="label">{t("الفرق", "Teams")}</span><div className="flex flex-wrap gap-3">{teams().map((x) => box("teams", x.id, u.teamIds.includes(x.id), lang === "ar" ? x.nameAr : x.nameEn))}</div></div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label><span className="label">{t("المدير المباشر", "Line manager")}</span>
                <select name="managerId" defaultValue={u.managerId ?? ""} className="input"><option value="">—</option>{users().filter((x) => x.id !== u.id).map((x) => <option key={x.id} value={x.id}>{lang === "ar" ? x.nameAr : x.nameEn}</option>)}</select></label>
              <label><span className="label">{t("الإدارة", "Department")}</span>
                <select name="departmentId" defaultValue={u.departmentId} className="input">{departments().map((d) => <option key={d.id} value={d.id}>{lang === "ar" ? d.nameAr : d.nameEn}</option>)}</select></label>
              <label><span className="label">{t("الحالة", "Status")}</span>
                <select name="status" defaultValue={u.status} className="input"><option value="active">active</option><option value="terminated">terminated</option></select></label>
            </div>
          </div>
          <button className="btn-primary mt-4">{t("حفظ", "Save")}</button>
        </Card>
      </form>
      <Card title={t("سجل التغييرات", "Change history")} className="mt-4">
        {history.length === 0 ? <p className="text-sm text-slate-500">—</p> : <KV items={history.map((a) => [fmtDate(a.at, lang, calendar), `${a.action} · ${a.actorId} · ${JSON.stringify(a.after ?? {})}`])} />}
      </Card>
    </div>
  );
}

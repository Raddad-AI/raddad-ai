import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { getDept, getTeam, userName, users } from "@/lib/directory";
import { permissionMatrix } from "@/lib/modules/admin";
import { PageHeader, Card, Badge, Req, Tabs } from "@/components/ui";

export default async function Users({ searchParams }: { searchParams: { tab?: string; q?: string } }) {
  await syncDb();
  requireUser("admin.users.manage");
  const { t, lang } = i18n();
  const tab = searchParams.tab ?? "users";
  const q = (searchParams.q ?? "").toLowerCase();
  const list = users().filter((u) => !q || `${u.nameEn} ${u.nameAr} ${u.email} ${u.employeeNo}`.toLowerCase().includes(q));
  const m = permissionMatrix();
  return (
    <div>
      <PageHeader code="16" title={t("المستخدمون والأدوار", "Users & roles")} subtitle={t("الصلاحية = الإجراء + نطاق الإدارة/الفريق + حالة السجل", "Permission = action + department/team scope + record state")} />
      <Tabs active={tab} tabs={[{ key: "users", label: t("المستخدمون", "Users"), href: "/admin/users" }, { key: "matrix", label: t("مصفوفة الصلاحيات", "Permission matrix"), href: "/admin/users?tab=matrix" }]} />
      {tab === "users" ? (
        <Card title={<>{t("المستخدمون", "Users")}<Req ids="BR-16-01" /></>}>
          <form className="mb-3 flex gap-2"><input name="q" defaultValue={searchParams.q} className="input max-w-sm" placeholder={t("بحث…", "Search…")} /><button className="btn-secondary">{t("بحث", "Search")}</button></form>
          <table className="table">
            <thead><tr><th>{t("الاسم", "Name")}</th><th>{t("الأدوار", "Roles")}</th><th>{t("مجموعات الاعتماد", "Approver groups")}</th><th>{t("الفرق", "Teams")}</th><th>{t("الإدارة", "Department")}</th><th>{t("المدير", "Manager")}</th><th>{t("الحالة", "Status")}</th></tr></thead>
            <tbody>{list.map((u) => (
              <tr key={u.id}>
                <td><Link className="link font-semibold" href={`/admin/users/${u.id}`}>{lang === "ar" ? u.nameAr : u.nameEn}</Link><div className="text-xs text-slate-400">{u.email} · {u.employeeNo}</div></td>
                <td className="text-xs">{u.roles.join(", ")}</td>
                <td className="text-xs">{u.approverGroups.join(", ") || "—"}</td>
                <td className="text-xs">{u.teamIds.map((x) => (lang === "ar" ? getTeam(x)?.nameAr : getTeam(x)?.nameEn)).join(", ") || "—"}</td>
                <td className="text-xs">{lang === "ar" ? getDept(u.departmentId)?.nameAr : getDept(u.departmentId)?.nameEn}</td>
                <td className="text-xs">{u.managerId ? userName(u.managerId, lang) : "—"}</td>
                <td><Badge tone={u.status === "active" ? "active" : "inactive"}>{u.status}</Badge></td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      ) : (
        <Card title={<>{t("مصفوفة الصلاحيات (للقراءة فقط)", "Permission matrix (read-only)")}<Req ids="BR-16-01" /></>}>
          <p className="mb-2 text-xs text-slate-500">{t("المسؤول يملك كل الصلاحيات (*). المراجع لا يستطيع تنفيذ أي إجراء تعديلي حتى لو طابق النمط.", "Admin holds every permission (*). The auditor can never perform mutating actions even when a pattern matches.")}</p>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{t("الصلاحية", "Permission")}</th>{m.roles.map((r) => <th key={r}>{r}</th>)}</tr></thead>
              <tbody>{m.perms.map((p) => <tr key={p}><td className="font-mono text-xs">{p}</td>{m.roles.map((r) => <td key={r} className="text-center">{m.has(r, p) ? "✓" : ""}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import { requireUser, i18n } from "@/lib/session";
import { getUser, getDept, getBranch, users } from "@/lib/directory";
import { profileSections } from "@/lib/registry";
import { queues } from "@/lib/modules/tickets";
import { isStaff, can } from "@/lib/rbac";
import { PageHeader, Card, KV, Empty, Badge, Req } from "@/components/ui";
import { label } from "@/lib/i18n";

/** Employee IT profile (BR-13-23, BR-09-07): licenses, assets/custody, access & requests in one view. */
export default async function MyProfile({ searchParams }: { searchParams: { userId?: string } }) {
  await syncDb();
  const viewer = requireUser();
  const { t, lang } = i18n();
  const canOthers = isStaff(viewer) || can(viewer, "hr.view");
  const subject = (canOthers && searchParams.userId && getUser(searchParams.userId)) || viewer;
  const sections = profileSections();
  const reqs = queues(subject).myRequests.slice(-10).reverse();
  return (
    <div>
      <PageHeader code="13" title={t("الملف التقني للموظف", "Employee IT profile")} subtitle={lang === "ar" ? subject.nameAr : subject.nameEn}
        actions={canOthers ? (
          <form className="flex gap-2"><select name="userId" defaultValue={subject.id} className="input">{users().map((u) => <option key={u.id} value={u.id}>{lang === "ar" ? u.nameAr : u.nameEn} ({u.employeeNo})</option>)}</select><button className="btn-secondary">{t("عرض", "View")}</button></form>
        ) : undefined} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t("البيانات الوظيفية (من الموارد البشرية)", "Employment data (from HR)")}>
          <KV items={[
            [t("الرقم الوظيفي", "Employee no."), subject.employeeNo], [t("الوظيفة", "Job title"), subject.jobTitle],
            [t("الإدارة", "Department"), lang === "ar" ? getDept(subject.departmentId)?.nameAr : getDept(subject.departmentId)?.nameEn],
            [t("الفرع", "Branch"), lang === "ar" ? getBranch(subject.branchId)?.nameAr : getBranch(subject.branchId)?.nameEn],
            [t("المدير المباشر", "Line manager"), subject.managerId ? (lang === "ar" ? getUser(subject.managerId)?.nameAr : getUser(subject.managerId)?.nameEn) : "—"],
            [t("الحالة", "Status"), subject.status], [t("البريد", "Email"), subject.email], [t("مركز التكلفة", "Cost center"), subject.costCenter],
          ]} />
        </Card>
        <Card title={t("آخر الطلبات", "Recent requests")}>
          {reqs.length ? <ul className="space-y-1 text-sm">{reqs.map((r) => <li key={r.id}><a className="link font-mono" href={`/tickets/${r.id}`}>{r.id}</a> · {r.subject} · <Badge tone={r.status}>{label(r.status, lang)}</Badge></li>)}</ul> : <Empty>{t("لا يوجد", "None")}</Empty>}
        </Card>
        {sections.map((s) => {
          const rows = s.rows(subject.id, viewer, lang);
          return (
            <Card key={s.key} title={<>{s.title(lang)}<Req ids="BR-13-23" /></>}>
              {rows.length ? (
                <table className="table"><tbody>{rows.map((r, i) => (
                  <tr key={i}><td>{r.href ? <a className="link" href={r.href}>{r.label}</a> : r.label}</td><td className="text-end">{r.value} {r.status && <Badge>{r.status}</Badge>}</td></tr>
                ))}</tbody></table>
              ) : <Empty>{t("لا يوجد", "None")}</Empty>}
            </Card>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-slate-500">{t("ملاحظة: وجود ترخيص لا يُعد دليلاً تلقائيًا على صلاحية الدخول.", "Note: holding a license is not automatic proof of access rights.")}</p>
    </div>
  );
}

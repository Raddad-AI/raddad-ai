import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { filterCustody } from "@/lib/modules/custody";
import { al } from "@/lib/modules/assets";
import { branches, departments, getBranch, getDept, users } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Req, Stat, Empty } from "@/components/ui";
import { SBadge, qs } from "../assets/_shared";

const KEYS = ["status", "method", "employee", "department", "branch", "location", "from", "to"] as const;

export default async function CustodyList({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "custody.manage") && !can(user, "asset.view")) redirect("/custody/mine");
  const { t, lang, calendar } = i18n();
  const f: Record<string, string> = {};
  for (const k of KEYS) if (searchParams[k]) f[k] = searchParams[k]!;
  const list = filterCustody(user, f);
  const { status: _s, ...noStatus } = f;
  const base = filterCustody(user, noStatus);
  const L = (x?: { nameAr: string; nameEn: string }) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : "—");
  const sel = (name: string, opts: [string, string][], all: string) => (
    <select name={name} defaultValue={f[name] ?? ""} className="input"><option value="">{all}</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  );
  return (
    <div>
      <PageHeader code="09" title={t("العهد والتسليم", "Custody & handover")} subtitle={t("سجلات التسليم المستقلة وحالات التأكيد والإرجاع", "Independent handover records, confirmation and return status")}
        actions={<>{can(user, "custody.manage") && <Link href="/custody/new" className="btn-primary">{t("تسليم جديد", "New handover")}</Link>}<Link href="/custody/mine" className="btn-secondary">{t("عهدتي", "My custody")}</Link></>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {(["Reserved", "Pending", "Confirmed", "Returned", "Cancelled"] as const).map((s) => (
          <Stat key={s} label={al(s, lang)} value={base.filter((c) => c.status === s).length} href={`/custody${qs({ ...noStatus, status: s })}`} tone={f.status === s ? "green" : s === "Pending" || s === "Reserved" ? "amber" : "brand"} />
        ))}
      </div>
      <Card title={<>{t("تصفية", "Filter")}<Req ids="BR-09-19 · BR-09-22" /></>} className="mb-4">
        <form className="grid gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {sel("status", ["Reserved", "Pending", "Confirmed", "Returned", "Cancelled"].map((s) => [s, al(s, lang)]), t("كل الحالات", "All statuses"))}
          {sel("method", [["digital", al("digital", lang)], ["paper", al("paper", lang)]], t("كل الطرق", "All methods"))}
          {sel("employee", users().map((u) => [u.id, `${L(u)} (${u.employeeNo})`]), t("كل الموظفين", "All employees"))}
          {sel("department", departments().map((d) => [d.id, L(d)]), t("كل الإدارات", "All departments"))}
          {sel("branch", branches().map((b) => [b.id, L(b)]), t("كل الفروع", "All branches"))}
          <input name="location" defaultValue={f.location} className="input" placeholder={t("الموقع", "Location")} />
          <input type="date" name="from" defaultValue={f.from} className="input" /><input type="date" name="to" defaultValue={f.to} className="input" />
          <div className="flex gap-2"><button className="btn-primary">{t("تطبيق", "Apply")}</button><Link href="/custody" className="btn-secondary">{t("مسح", "Clear")}</Link></div>
        </form>
      </Card>
      <Card title={`${list.length} ${t("سجل", "records")}`} actions={can(user, "export") ? <a className="btn-secondary btn-sm" href={`/custody/export${qs(f)}`}>{t("تصدير Excel", "Export Excel (CSV)")}</a> : undefined}>
        {list.length === 0 ? <Empty>{t("لا توجد سجلات", "No records")}</Empty> : (
          <div className="overflow-x-auto"><table className="table text-sm">
            <thead><tr><th>#</th><th>{t("الموظف", "Employee")}</th><th>{t("الإدارة/الفرع", "Dept/branch")}</th><th>{t("الموقع", "Location")}</th><th>{t("الأصول", "Assets")}</th><th>{t("الحالة", "Status")}</th><th>{t("طريقة الإثبات", "Proof method")}</th><th>{t("التسليم", "Handover")}</th><th>{t("التأكيد", "Confirmed")}</th><th>{t("الإرجاع", "Returned")}</th></tr></thead>
            <tbody>{list.map((c) => (
              <tr key={c.id}>
                <td><Link className="link" href={`/custody/${c.id}`}>{c.id}</Link></td>
                <td>{lang === "ar" ? c.employeeSnapshot.nameAr : c.employeeSnapshot.nameEn}<div className="text-xs text-slate-400">{c.employeeSnapshot.employeeNo}</div></td>
                <td>{L(getDept(c.employeeSnapshot.departmentId))}<div className="text-xs text-slate-400">{L(getBranch(c.employeeSnapshot.branchId))}</div></td>
                <td>{c.location}</td><td className="font-mono text-xs">{c.items.map((i) => i.tag).join(" ")}</td>
                <td><SBadge v={c.status} lang={lang} />{c.rejection && !c.rejection.handledAt && <div className="text-xs text-red-600">{t("مرفوضة من الموظف", "Rejected by employee")}</div>}</td>
                <td>{al(c.method, lang)}</td><td>{fmtDate(c.handoverDate, lang, calendar, false)}</td><td>{fmtDate(c.confirmation?.at, lang, calendar)}</td><td>{fmtDate(c.returnedAt, lang, calendar)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}

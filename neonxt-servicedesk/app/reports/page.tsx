import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtMinutes } from "@/lib/i18n";
import { dashboard, drill, monthPeriod, listSavedReports, defToQuery } from "@/lib/modules/reports";
import { PageHeader, Card, Stat, Req, Empty } from "@/components/ui";

export default async function Reports({ searchParams }: { searchParams: { from?: string; to?: string } }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "reports.view.own") && !can(user, "reports.view")) redirect("/forbidden");
  const { t, lang } = i18n();
  const def = monthPeriod();
  const p = { from: searchParams.from || def.from, to: searchParams.to || def.to };
  const k = dashboard(user, p);
  const per = { dateField: "resolvedAt", from: p.from, to: p.to };
  return (
    <div>
      <PageHeader code="15" title={t("التقارير ولوحات المتابعة", "Reports & dashboards")}
        subtitle={k.scopeAll ? t("نطاق العرض: كل السجلات المصرح بها", "Scope: all authorized records") : t("نطاق العرض: سجلاتك وسجلات فريقك المصرح بها فقط", "Scope: only your / your team's permitted records")}
        actions={<><Link href="/reports/builder" className="btn-primary">{t("منشئ التقارير", "Report builder")}</Link><Link href={`/reports/monthly?month=${p.from.slice(0, 7)}`} className="btn-secondary">{t("تقرير الأداء الشهري", "Monthly performance report")}</Link></>} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label><span className="label">{t("من", "From")}</span><input type="date" name="from" defaultValue={p.from} className="input" /></label>
        <label><span className="label">{t("إلى", "To")}</span><input type="date" name="to" defaultValue={p.to} className="input" /></label>
        <button className="btn-secondary">{t("تطبيق", "Apply")}</button>
        <Req ids="BR-15-01" />
      </form>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Stat label={t("مفتوحة", "Open")} value={k.open} href={drill({ open: "true" })} />
        <Stat label={t("غير مسندة", "Unassigned")} value={k.unassigned} tone="amber" href={drill({ unassigned: "true" })} />
        <Stat label={t("متأخرة (تجاوز SLA)", "Overdue (SLA)")} value={k.overdue} tone="red" href={drill({ overdue: "true" })} />
        <Stat label={t("حرجة", "Critical")} value={k.critical} tone="red" href={drill({ open: "true", priority: "Critical" })} />
        <Stat label={t("بانتظار موافقة", "Pending approvals")} value={k.pendingApprovals} tone="amber" href={drill({ pendingApproval: "true" })} />
        <Stat label={t("مسندة لي", "Assigned to me")} value={k.myOpen} href={drill({ open: "true", assigneeId: user.id })} />
        <Stat label={t("أُنشئت في الفترة", "Created in period")} value={k.createdInPeriod} href={drill({}, { from: p.from, to: p.to })} />
        <Stat label={t("حُلّت في الفترة", "Resolved in period")} value={k.resolvedInPeriod} tone="green" href={drill({}, per)} />
        <Stat label={t("الالتزام بـ SLA", "SLA compliance")} value={k.slaCompliance === null ? "—" : `${k.slaCompliance}%`} tone={k.slaCompliance !== null && k.slaCompliance < 90 ? "red" : "green"} href={drill({ breached: "true" }, per)} hint={t("المتجاوزة المحلولة", "breached among resolved")} />
        <Stat label={t("متوسط الاستجابة", "Avg response")} value={fmtMinutes(k.avgResponseMin, lang)} href={`/reports/builder?${defToQuery({ dataset: "tickets", filters: {}, metric: "avg", metricField: "responseMin", dateField: "respondedAt", groupBy: "team", from: p.from, to: p.to })}`} />
        <Stat label={t("متوسط الحل", "Avg resolution")} value={fmtMinutes(k.avgResolutionMin, lang)} href={`/reports/builder?${defToQuery({ dataset: "tickets", filters: {}, metric: "avg", metricField: "resolutionMin", groupBy: "team", ...per })}`} />
        <Stat label={t("الجهد (دقائق)", "Effort (min)")} value={k.effortMin} href={`/reports/builder?ds=worklogs&from=${p.from}&to=${p.to}`} />
        {k.assets !== undefined && <Stat label={t("الأصول", "Assets")} value={k.assets} href="/reports/builder?ds=assets" />}
        {k.licenses !== undefined && <Stat label={t("التراخيص", "Licenses")} value={k.licenses} href="/reports/builder?ds=licenses" />}
        <Stat label={t("تجهيز موظفين (مفتوح)", "Onboarding (open)")} value={k.onboarding} href={drill({ open: "true", templateKey: "hr-onboarding" })} />
        <Stat label={t("إجمالي المرئي", "Total visible")} value={k.visible} tone="slate" href={drill({})} />
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("المتراكم حسب الفريق", "Backlog by team")}<Req ids="BR-15-01" /></>}>
          {k.backlogByTeam.length === 0 ? <Empty>{t("لا يوجد متراكم", "No backlog")}</Empty> : (
            <table className="table">
              <thead><tr><th>{t("الفريق", "Team")}</th><th>{t("مفتوحة", "Open")}</th><th>{t("متأخرة", "Overdue")}</th></tr></thead>
              <tbody>{k.backlogByTeam.map((b) => (
                <tr key={b.teamId || "none"}>
                  <td><Link className="link" href={drill({ open: "true", teamId: b.teamId })}>{lang === "ar" ? b.nameAr : b.nameEn}</Link></td>
                  <td>{b.count}</td>
                  <td><Link className="link text-red-600" href={drill({ overdue: "true", teamId: b.teamId })}>{b.overdue}</Link></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Card>
        <Card title={<>{t("التقارير المحفوظة", "Saved reports")}<Req ids="BR-15-02" /></>}>
          {listSavedReports(user).length === 0 ? <Empty>{t("لا توجد تقارير محفوظة", "No saved reports")}</Empty> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {listSavedReports(user).map((r) => <li key={r.id} className="py-2"><Link className="link" href={`/reports/builder?${defToQuery(r.def)}`}>{r.name}</Link> <span className="text-xs text-slate-400">{r.def.dataset}{r.shared ? ` · ${t("مشترك", "shared")}` : ""}</span></li>)}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

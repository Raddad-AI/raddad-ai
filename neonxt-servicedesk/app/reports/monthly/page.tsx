import { syncDb } from "@/lib/remote";
import { redirect } from "next/navigation";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate, fmtMinutes } from "@/lib/i18n";
import { nowIso } from "@/lib/clock";
import { userName } from "@/lib/directory";
import { METRIC_DEFINITIONS, monthlyReport, drill } from "@/lib/modules/reports";
import { PageHeader, Card, Req } from "@/components/ui";
import { PrintButton } from "./PrintButton";

export default async function Monthly({ searchParams }: { searchParams: { month?: string } }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "reports.view.own")) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const m = monthlyReport(user, searchParams.month);
  const p = m.period;
  const na = t("غير متاح", "n/a");
  const rows: [string, string, string | number, string?][] = [
    ["unique", t("الطلبات الفريدة", "Unique requests"), m.unique.total, `${t("طلبات", "requests")} ${m.unique.request} · ${t("حوادث", "incidents")} ${m.unique.incident} · ${t("تغييرات", "changes")} ${m.unique.change} · ${t("مكررة مستبعدة", "duplicates excluded")} ${m.unique.duplicates}`],
    ["backlog", t("المتراكم في نهاية الشهر", "Backlog at month end"), m.backlog.total, `${t("متأخرة", "overdue")} ${m.backlog.overdue}`],
    ["response", t("متوسط الاستجابة", "Avg response"), fmtMinutes(m.response.avgMin, lang), `${m.response.count} ${t("تذكرة", "tickets")} · ${t("تجاوز", "breached")} ${m.response.breached}`],
    ["resolution", t("متوسط الحل", "Avg resolution"), fmtMinutes(m.resolution.avgMin, lang), `${m.resolution.count} ${t("تذكرة", "tickets")}`],
    ["restoration", t("متوسط الاستعادة", "Avg restoration"), fmtMinutes(m.restoration.avgMin, lang), `${m.restoration.count} ${t("حادث", "incidents")}`],
    ["sla", t("الالتزام بـ SLA", "SLA compliance"), m.sla.compliance === null ? na : `${m.sla.compliance}%`],
    ["effort", t("الجهد", "Effort"), fmtMinutes(m.effort.minutes, lang)],
    ["assets", t("الأصول", "Assets"), m.assets.total ?? na],
    ["licenses", t("التراخيص", "Licenses"), m.licenses.total ?? na],
    ["onboarding", t("تجهيز الموظفين", "Onboarding"), m.onboarding.created, `${t("مكتمل", "completed")} ${m.onboarding.completed}`],
  ];
  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap items-end gap-2">
        <form className="flex items-end gap-2">
          <label><span className="label">{t("الشهر", "Month")}</span><input type="month" name="month" defaultValue={p.from.slice(0, 7)} className="input" /></label>
          <button className="btn-secondary">{t("عرض", "Show")}</button>
        </form>
        <PrintButton label={t("طباعة / PDF", "Print / PDF")} />
      </div>
      <PageHeader code="15" title={`${t("تقرير الأداء الشهري", "Monthly performance report")} — ${p.from.slice(0, 7)}`}
        subtitle={`${fmtDate(p.from, lang, calendar, false)} → ${fmtDate(p.to, lang, calendar, false)} · ${t("أُعد بواسطة", "Prepared by")} ${userName(user.id, lang)} · ${fmtDate(nowIso(), lang, calendar)}`} />
      <Card title={<>{t("المؤشرات", "Metrics")}<Req ids="BR-15-03" /></>}>
        <table className="table">
          <thead><tr><th>{t("المؤشر", "Metric")}</th><th>{t("القيمة", "Value")}</th><th>{t("التفاصيل", "Details")}</th></tr></thead>
          <tbody>{rows.map(([k, l, v, d]) => <tr key={k}><td className="font-semibold">{l}</td><td className="text-lg font-bold text-brand-700">{v}</td><td className="text-xs text-slate-500">{d ?? ""}</td></tr>)}</tbody>
        </table>
      </Card>
      <Card title={t("حسب الفريق", "By team")} className="mt-4">
        <table className="table">
          <thead><tr><th>{t("الفريق", "Team")}</th><th>{t("أُنشئت", "Created")}</th><th>{t("حُلّت", "Resolved")}</th><th>{t("المتراكم", "Backlog")}</th></tr></thead>
          <tbody>{m.byTeam.map((b) => <tr key={b.nameEn}><td>{lang === "ar" ? b.nameAr : b.nameEn}</td><td>{b.created}</td><td>{b.resolved}</td><td>{b.backlog}</td></tr>)}</tbody>
        </table>
        <a className="link no-print mt-2 inline-block text-sm" href={drill({}, { from: p.from, to: p.to, groupBy: "team" })}>{t("تفصيل التذاكر", "Drill down to tickets")}</a>
      </Card>
      <Card title={t("تعريفات المؤشرات المعتمدة", "Approved metric definitions")} className="mt-4">
        <dl className="space-y-2 text-sm">
          {METRIC_DEFINITIONS.map((d) => <div key={d.key}><dt className="font-semibold">{lang === "ar" ? d.ar : d.en}</dt><dd className="text-slate-600">{lang === "ar" ? d.defAr : d.defEn}</dd></div>)}
        </dl>
        <p className="mt-3 text-xs text-slate-400">{t("جميع الأرقام محسوبة من السجلات المصرح للمستخدم برؤيتها فقط.", "All figures are computed only from records the user is authorized to see.")}</p>
      </Card>
    </div>
  );
}

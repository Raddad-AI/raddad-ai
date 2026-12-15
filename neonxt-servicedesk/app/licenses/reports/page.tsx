import { syncDb } from "@/lib/remote";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { nowIso } from "@/lib/clock";
import { PageHeader, Card, Req, Tabs, Notice } from "@/components/ui";
import { LicTabs } from "../_parts/LicTabs";
import { REPORTS, COST_REPORTS, buildReport, type ReportKey } from "./data";
import { PrintButton } from "./PrintButton";

const NAMES: Record<ReportKey, [string, string]> = {
  register: ["سجل التخصيص والإلغاء والنقل", "Allocation / revocation / transfer register"], seats: ["المقاعد والاستغلال", "Seats & utilisation"], usage: ["الاستخدام الفعلي", "Actual usage"],
  discrepancies: ["الفروقات والامتثال", "Discrepancies & compliance"], departed: ["تراخيص الموظفين المغادرين", "Departed employees' licenses"], sync: ["إخفاقات المزامنة", "Sync failures"],
  cost: ["التكلفة الشهرية والسنوية", "Monthly & annual cost"], renewals: ["التجديدات والالتزامات", "Renewals & obligations"], savings: ["الوفورات المحتملة", "Potential savings"],
};

export default async function Reports({ searchParams }: { searchParams: { r?: string; by?: string; print?: string } }) {
  await syncDb();
  const user = requireUser("license.view");
  const { t, lang, calendar } = i18n();
  const r = (REPORTS as readonly string[]).includes(searchParams.r ?? "") ? (searchParams.r as ReportKey) : "seats";
  const by = (["employee", "department", "costCenter"].includes(searchParams.by ?? "") ? searchParams.by : "department") as any;
  const keys = REPORTS.filter((k) => !COST_REPORTS.includes(k) || can(user, "license.cost.view"));
  const rep = buildReport(user, r, by);
  return (
    <div>
      <div className="no-print">
        <PageHeader code="13" title={t("تقارير التراخيص", "License reports")} actions={<>{can(user, "export") && <a className="btn-secondary" href={`/licenses/reports/export?r=${r}&by=${by}`}>CSV</a>}<PrintButton label={t("طباعة / PDF", "Print / PDF")} /></>} />
        <LicTabs t={t} active="reports" />
        <Tabs active={r} tabs={keys.map((k) => ({ key: k, href: `/licenses/reports?r=${k}`, label: lang === "ar" ? NAMES[k][0] : NAMES[k][1] }))} />
        {r === "cost" && <div className="mb-3 flex gap-2 text-sm">{["employee", "department", "costCenter"].map((b) => <a key={b} className={b === by ? "btn-primary btn-sm" : "btn-secondary btn-sm"} href={`/licenses/reports?r=cost&by=${b}`}>{b}</a>)}</div>}
      </div>
      <Card title={<>{lang === "ar" ? NAMES[r][0] : NAMES[r][1]}<Req ids="BR-13-34 · BR-13-35 · BR-13-36 · BR-13-37 · BR-13-38" /></>}>
        {rep.note && <Notice>{rep.note}</Notice>}
        <div className="overflow-x-auto"><table className="table">
          <thead><tr>{rep.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rep.rows.slice(0, 500).map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j}>{c ?? "—"}</td>)}</tr>)}</tbody>
        </table></div>
        <p className="mt-2 text-xs text-slate-400">{t("وقت التوليد", "Generated")}: {fmtDate(nowIso(), lang, calendar)} · {rep.rows.length} {t("سجل", "rows")}</p>
      </Card>
    </div>
  );
}

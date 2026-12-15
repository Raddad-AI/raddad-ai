import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { availableDatasets, defFromParams, defToQuery, runReport, saveReport, listSavedReports, deleteSavedReport } from "@/lib/modules/reports";
import { PageHeader, Card, Req, Empty, Notice } from "@/components/ui";

export default async function Builder({ searchParams }: { searchParams: Record<string, string> }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "reports.view.own") && !can(user, "reports.view")) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const list = availableDatasets(user);
  const def = defFromParams(searchParams);
  const ds = list.find((d) => d.key === def.dataset);
  const query = defToQuery(def);

  async function save(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run(`/reports/builder?${str(fd, "q")}`, (u) => {
      saveReport(u, str(fd, "name"), defFromParams(Object.fromEntries(new URLSearchParams(str(fd, "q")))), str(fd, "shared") === "1");
    }, t("تم حفظ التقرير", "Report saved"));
  }
  async function del(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/reports/builder", (u) => deleteSavedReport(u, str(fd, "id")), t("تم الحذف", "Deleted"));
  }

  if (!ds) {
    return (
      <div>
        <PageHeader code="15" title={t("منشئ التقارير", "Report builder")} />
        <Notice tone="warn">{t("مجموعة البيانات غير متاحة لك", "This dataset is not available to you")}: {def.dataset}</Notice>
        <ul className="list-disc ps-6">{list.map((d) => <li key={d.key}><Link className="link" href={`/reports/builder?ds=${d.key}`}>{lang === "ar" ? d.labelAr : d.labelEn}</Link></li>)}</ul>
      </div>
    );
  }
  const r = runReport(user, def);
  const lbl = (k: string) => {
    const c = ds.columns.find((x) => x.key === k);
    return c ? (lang === "ar" ? c.labelAr : c.labelEn) : k;
  };
  const cell = (v: any, type: string) => (type === "boolean" ? (v ? "✓" : "") : type === "date" ? fmtDate(v, lang, calendar) : v ?? "");
  const shown = ds.columns.slice(0, 12);
  return (
    <div>
      <PageHeader code="15" title={t("منشئ التقارير", "Report builder")} subtitle={t("البيانات مقيدة بصلاحياتك؛ التصدير يطابق المعاينة تمامًا", "Data is limited to your permissions; export equals the preview exactly")}
        actions={<><Link className="btn-secondary" href="/reports">{t("لوحة المتابعة", "Dashboard")}</Link>{can(user, "export") && <a className="btn-primary" href={`/reports/export?${query}`}>{t("تصدير CSV", "Export CSV")}</a>}</>} />
      <Card title={<>{t("التعريف", "Definition")}<Req ids="BR-15-02" /></>}>
        <form className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <label><span className="label">{t("مجموعة البيانات", "Dataset")}</span>
              <select name="ds" defaultValue={ds.key} className="input">{list.map((d) => <option key={d.key} value={d.key}>{lang === "ar" ? d.labelAr : d.labelEn}</option>)}</select></label>
            <label><span className="label">{t("حقل التاريخ", "Date field")}</span>
              <select name="dateField" defaultValue={def.dateField ?? ""} className="input"><option value="">{t("افتراضي", "Default")}</option>{ds.columns.filter((c) => c.type === "date").map((c) => <option key={c.key} value={c.key}>{lbl(c.key)}</option>)}</select></label>
            <label><span className="label">{t("من", "From")}</span><input type="date" name="from" defaultValue={def.from} className="input" /></label>
            <label><span className="label">{t("إلى", "To")}</span><input type="date" name="to" defaultValue={def.to} className="input" /></label>
            <label><span className="label">{t("تجميع حسب", "Group by")}</span>
              <select name="group" defaultValue={def.groupBy ?? ""} className="input"><option value="">—</option>{ds.columns.filter((c) => c.type !== "number").map((c) => <option key={c.key} value={c.key}>{lbl(c.key)}</option>)}</select></label>
            <div className="flex gap-1">
              <label className="flex-1"><span className="label">{t("المقياس", "Metric")}</span>
                <select name="metric" defaultValue={def.metric} className="input"><option value="count">count</option><option value="sum">sum</option><option value="avg">avg</option></select></label>
              <label className="flex-1"><span className="label">{t("الحقل", "Field")}</span>
                <select name="mfield" defaultValue={def.metricField ?? ""} className="input"><option value="">—</option>{ds.columns.filter((c) => c.type === "number").map((c) => <option key={c.key} value={c.key}>{lbl(c.key)}</option>)}</select></label>
            </div>
          </div>
          <details open={Object.keys(def.filters).length > 0}>
            <summary className="cursor-pointer text-sm font-semibold text-brand-700">{t("عوامل التصفية", "Filters")} ({Object.keys(def.filters).length}) <span className="text-xs font-normal text-slate-400">{t("قيم مفصولة بفواصل؛ ~نص للبحث الجزئي؛ true/false", "comma-separated values; ~text for contains; true/false")}</span></summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {ds.columns.filter((c) => c.type !== "date").map((c) => (
                <label key={c.key}><span className="label">{lbl(c.key)}</span><input name={`f.${c.key}`} defaultValue={def.filters[c.key] ?? ""} className="input" /></label>
              ))}
            </div>
          </details>
          <button className="btn-primary">{t("معاينة", "Preview")}</button>
        </form>
      </Card>

      <div className="my-4 grid gap-4 lg:grid-cols-3">
        <Card title={t("النتيجة", "Result")}>
          <div className="text-3xl font-bold text-brand-700">{r.total.value}</div>
          <div className="text-xs text-slate-500">{def.metric}{def.metricField ? `(${lbl(def.metricField)})` : ""} · {r.rows.length} {t("سجل", "records")}</div>
          {r.groups.length > 0 && (
            <table className="table mt-3">
              <thead><tr><th>{lbl(def.groupBy!)}</th><th>{t("عدد", "Count")}</th><th>{def.metric}</th></tr></thead>
              <tbody>{r.groups.map((g) => (
                <tr key={g.key}><td><Link className="link" href={`/reports/builder?${defToQuery({ ...def, groupBy: undefined, filters: { ...def.filters, [def.groupBy!]: g.key === "—" ? "" : g.key } })}`}>{g.key}</Link></td><td>{g.count}</td><td>{g.value}</td></tr>
              ))}</tbody>
            </table>
          )}
        </Card>
        <Card title={t("حفظ التعريف", "Save definition")} className="lg:col-span-2">
          <form action={save} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="q" value={query} />
            <label className="flex-1"><span className="label">{t("الاسم", "Name")}</span><input name="name" className="input" required /></label>
            {can(user, "reports.share") && <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="shared" value="1" /> {t("مشاركة مع المخولين", "Share with authorized users")}</label>}
            <button className="btn-secondary">{t("حفظ", "Save")}</button>
          </form>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {listSavedReports(user).map((s) => (
              <li key={s.id} className="flex items-center justify-between py-1">
                <Link className="link" href={`/reports/builder?${defToQuery(s.def)}`}>{s.name}</Link>
                <span className="flex items-center gap-2 text-xs text-slate-400">{s.shared ? t("مشترك", "shared") : t("خاص", "private")}
                  {s.ownerId === user.id && <form action={del}><input type="hidden" name="id" value={s.id} /><button className="btn-danger btn-sm">{t("حذف", "Delete")}</button></form>}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title={`${t("معاينة السجلات", "Records preview")} (${Math.min(r.rows.length, 300)} / ${r.rows.length})`}>
        {r.rows.length === 0 ? <Empty>{t("لا توجد سجلات ضمن نطاقك", "No records in your scope")}</Empty> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr>{shown.map((c) => <th key={c.key}>{lbl(c.key)}</th>)}</tr></thead>
              <tbody>{r.rows.slice(0, 300).map((row, i) => {
                const href = ds.link?.(row);
                return <tr key={i}>{shown.map((c, j) => <td key={c.key} className="text-xs">{j === 0 && href ? <Link className="link" href={href}>{String(cell(row[c.key], c.type))}</Link> : String(cell(row[c.key], c.type))}</td>)}</tr>;
              })}</tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

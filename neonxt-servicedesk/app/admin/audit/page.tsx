import { syncDb } from "@/lib/remote";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import { auditDiff, searchAudit, type AuditFilter } from "@/lib/modules/admin";
import { PageHeader, Card, Badge, Req, Empty } from "@/components/ui";

const short = (v: any) => (v === undefined ? "—" : JSON.stringify(v).slice(0, 120));

export default async function Audit({ searchParams }: { searchParams: AuditFilter }) {
  await syncDb();
  const user = requireUser("audit.view");
  const { t, lang, calendar } = i18n();
  const f: AuditFilter = Object.fromEntries(Object.entries(searchParams).filter(([k, v]) => ["actor", "action", "entityType", "entityId", "result", "from", "to"].includes(k) && v)) as AuditFilter;
  const rows = searchAudit(user, f, 300);
  const q = new URLSearchParams(f as Record<string, string>).toString();
  return (
    <div>
      <PageHeader code="16" title={t("سجل التدقيق", "Audit log")} subtitle={t("سجل غير قابل للتعديل لكل العمليات والتغييرات ومحاولات الوصول المرفوضة (عرض فقط)", "Immutable trail of operations, changes and denied access attempts (read-only)")}
        actions={can(user, "export") ? <a className="btn-primary" href={`/admin/audit/export?${q}`}>{t("تصدير CSV", "Export CSV")}</a> : undefined} />
      <Card title={<>{t("بحث", "Search")}<Req ids="BR-16-02" /></>}>
        <form className="grid gap-2 sm:grid-cols-4 lg:grid-cols-8">
          <input name="actor" defaultValue={f.actor} placeholder={t("المنفذ (u-…)", "Actor (u-…)")} className="input" />
          <input name="action" defaultValue={f.action} placeholder={t("الإجراء", "Action")} className="input" />
          <input name="entityType" defaultValue={f.entityType} placeholder={t("نوع الكيان", "Entity type")} className="input" />
          <input name="entityId" defaultValue={f.entityId} placeholder={t("المعرف", "Entity id")} className="input" />
          <select name="result" defaultValue={f.result ?? ""} className="input"><option value="">{t("كل النتائج", "All results")}</option><option value="ok">ok</option><option value="denied">denied</option><option value="error">error</option></select>
          <input type="date" name="from" defaultValue={f.from} className="input" />
          <input type="date" name="to" defaultValue={f.to} className="input" />
          <button className="btn-secondary">{t("بحث", "Search")}</button>
        </form>
      </Card>
      <Card title={`${t("النتائج", "Results")} (${rows.length})`} className="mt-4">
        {rows.length === 0 ? <Empty>{t("لا توجد نتائج", "No results")}</Empty> : (
          <table className="table">
            <thead><tr><th>{t("الوقت", "Time")}</th><th>{t("المنفذ", "Actor")}</th><th>{t("الإجراء", "Action")}</th><th>{t("الكيان", "Entity")}</th><th>{t("النتيجة", "Result")}</th><th>{t("التغييرات قبل → بعد", "Changes before → after")}</th></tr></thead>
            <tbody>{rows.map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap text-xs">{fmtDate(a.at, lang, calendar)}</td>
                <td className="text-xs">{userName(a.actorId, lang) !== "—" ? userName(a.actorId, lang) : a.actorId}</td>
                <td className="font-mono text-xs">{a.action}</td>
                <td className="text-xs">{a.entityType} · <span className="font-mono">{a.entityId}</span></td>
                <td><Badge tone={a.result === "ok" ? "approved" : "rejected"}>{a.result}</Badge></td>
                <td className="text-xs">
                  {auditDiff(a).map((d) => <div key={d.key}><b>{d.key}</b>: <span className="text-red-600 line-through">{short(d.before)}</span> → <span className="text-emerald-700">{short(d.after)}</span></div>)}
                  {a.detail && <div className="text-slate-500">{a.detail}</div>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

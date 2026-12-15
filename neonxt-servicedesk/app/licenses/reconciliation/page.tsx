import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can, assertCan } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import * as L from "@/lib/modules/licenses";
import { licSettings } from "@/lib/modules/vendors";
import { PageHeader, Card, Badge, Req, Field, Notice } from "@/components/ui";
import { LicTabs } from "../_parts/LicTabs";

export default async function Reconciliation() {
  await syncDb();
  const user = requireUser("license.view");
  const { t, lang, calendar } = i18n();
  const back = "/licenses/reconciliation";
  async function importCsv(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => {
      assertCan(u, "license.assign", "licSource", "import");
      const res = L.importProviderData({ source: str(fd, "source"), planId: str(fd, "planId"), csv: str(fd, "csv"), trusted: fd.get("trusted") === "on" }, u.id);
      if (res.run.status === "failed") return back;
    }, t("تم الاستيراد والمطابقة", "Imported and reconciled"));
  }
  async function recon() { "use server"; const { t } = i18n(); await run(back, (u) => L.reconcile(u.id), t("تمت المطابقة", "Reconciled")); }
  async function settle(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.settleDiscrepancy(u, str(fd, "id"), { resolution: str(fd, "resolution"), action: str(fd, "action") as any }), t("تمت التسوية", "Settled")); }
  async function propose(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.proposeLowUsageRule(u, Number(str(fd, "days")) || 30), t("تم اقتراح القاعدة", "Rule proposed")); }
  async function approveRule() { "use server"; const { t } = i18n(); await run(back, (u) => L.approveLowUsageRule(u), t("تم اعتماد القاعدة", "Rule approved")); }
  const rule = licSettings().lowUsageRevokeRule ?? {};
  return (
    <div>
      <PageHeader code="13" title={t("المطابقة واستيراد بيانات المزودين", "Reconciliation & provider import")} actions={can(user, "license.assign") ? <form action={recon}><button className="btn-secondary">{t("تشغيل المطابقة", "Run reconciliation")}</button></form> : undefined} />
      <LicTabs t={t} active="recon" />
      <Notice>{t("لا يغيّر الاستيراد الاستحقاقات ولا يلغي أي ترخيص تلقائيًا؛ يسجّل الفروقات للمراجعة فقط.", "Import never changes entitlements or revokes anything automatically – it only records discrepancies for review.")}</Notice>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("الفروقات", "Discrepancies")}<Req ids="BR-13-30 · BR-13-32" /></>}>
          {L.discrepancies().slice().reverse().map((d) => (
            <div key={d.id} className="mb-2 rounded border border-slate-200 p-2 text-sm">
              <div><Badge tone={d.status === "open" ? "breached" : "Done"}>{d.status}</Badge> <b>{d.type}</b> · <Link className="link" href={`/licenses/register/${d.planId}`}>{L.planLabel(d.planId, lang)}</Link> · {fmtDate(d.detectedAt, lang, calendar)}</div>
              <div className="text-xs text-slate-600">{d.details}</div>
              {d.status === "settled" ? <div className="text-xs">{t("التسوية", "Settlement")}: {d.action} – {d.resolution} – {userName(d.settledById, lang)} {fmtDate(d.settledAt, lang, calendar)}</div> : can(user, "license.assign") && (
                <form action={settle} className="mt-1 flex flex-wrap gap-1"><input type="hidden" name="id" value={d.id} />
                  <select name="action" className="input w-40"><option value="accepted">{t("مقبول", "Accepted")}</option><option value="corrected">{t("تم التصحيح", "Corrected")}</option><option value="revoke_requested">{t("طلب إلغاء معتمد", "Revoke requested")}</option><option value="vendor_ticket">{t("تذكرة مورد", "Vendor ticket")}</option></select>
                  <input name="resolution" className="input w-56" placeholder={t("وصف التسوية", "Settlement note")} required /><button className="btn-primary btn-sm">{t("تسوية", "Settle")}</button></form>
              )}
            </div>
          ))}
        </Card>
        <div className="space-y-4">
          <Card title={<>{t("المصادر والمزامنة", "Sources & sync")}<Req ids="BR-13-29 · BR-13-33" /></>}>
            <table className="table"><thead><tr><th>{t("المصدر", "Source")}</th><th>{t("آخر نجاح", "Last success")}</th><th>{t("الحالة", "State")}</th><th>{t("محاولات/فشل", "Attempts/failures")}</th></tr></thead>
              <tbody>{L.sources().map((s) => <tr key={s.id}><td>{s.id}{!s.trusted && <Badge>untrusted</Badge>}</td><td className="text-xs">{fmtDate(s.lastSuccessAt, lang, calendar)}</td><td>{s.lastError ? <Badge tone="breached">{t("فشل", "Failed")}</Badge> : L.sourceStale(s) ? <Badge tone="warning">{t("بيانات قديمة", "Stale")}</Badge> : <Badge tone="ok">OK</Badge>}<div className="text-xs text-red-600">{s.lastError}</div></td><td>{s.attempts}/{s.failures}</td></tr>)}</tbody></table>
            <h3 className="mt-3 text-sm font-bold">{t("آخر عمليات المزامنة", "Recent sync runs")}</h3>
            <ul className="text-xs">{L.syncRuns().slice(-10).reverse().map((r) => <li key={r.id}>{fmtDate(r.at, lang, calendar)} · {r.source} · <Badge tone={r.status === "ok" ? "ok" : "breached"}>{r.status}</Badge> {r.error ?? `${r.received} rec · +${r.created} ~${r.updated} −${r.removed}`}</li>)}</ul>
          </Card>
          {can(user, "license.assign") && (
            <Card title={t("استيراد Excel / CSV", "Import Excel (CSV)")}>
              <form action={importCsv} className="space-y-2">
                <Field label={t("المصدر", "Source")}><input name="source" className="input" defaultValue="Microsoft 365" required /></Field>
                <Field label={t("الخطة", "Plan")}><select name="planId" className="input">{L.plans().map((p) => <option key={p.id} value={p.id}>{L.planLabel(p.id, lang)}</option>)}</select></Field>
                <Field label="CSV" hint="externalId,employeeNo,upn,assetTag,assignedAt,lastActivityAt"><textarea name="csv" rows={5} className="input font-mono text-xs" required /></Field>
                <label className="text-sm"><input type="checkbox" name="trusted" defaultChecked /> {t("بيانات نشاط موثوقة", "Trusted activity data")}</label>
                <button className="btn-primary">{t("استيراد", "Import")}</button>
              </form>
            </Card>
          )}
          <Card title={<>{t("قاعدة إلغاء التراخيص منخفضة الاستخدام", "Low-usage revocation rule")}<Req ids="BR-13-31 · BR-13-32" /></>}>
            <p className="text-sm">{rule.enabled ? t(`معتمدة (${rule.days} يومًا) من ${userName(rule.approvedById, lang)}`, `Approved (${rule.days} days) by ${userName(rule.approvedById, lang)}`) : rule.proposedById ? t("مقترحة – بانتظار اعتماد شخص آخر", "Proposed – awaiting approval by another person") : t("غير مفعلة – لا يُلغى أي ترخيص بسبب انخفاض الاستخدام", "Not enabled – no license is revoked for low usage")}</p>
            <p className="text-xs text-slate-400">{t(`فترة القياس ${licSettings().measurementDays} يومًا؛ لا يُصنف المقعد غير مستخدم بدون بيانات نشاط موثوقة.`, `Measurement period ${licSettings().measurementDays} days; a seat is never classified unused without trusted activity data.`)}</p>
            {can(user, "license.catalog.manage") && <form action={propose} className="mt-2 flex gap-2"><input name="days" type="number" defaultValue={30} className="input w-24" /><button className="btn-secondary btn-sm">{t("اقتراح", "Propose")}</button></form>}
            {rule.proposedById && !rule.enabled && can(user, "license.purchase.approve") && <form action={approveRule} className="mt-2"><button className="btn-primary btn-sm">{t("اعتماد القاعدة", "Approve rule")}</button></form>}
          </Card>
        </div>
      </div>
    </div>
  );
}

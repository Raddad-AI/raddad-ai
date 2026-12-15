import { syncDb } from "@/lib/remote";
import { requireUser, i18n, run, str } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import { advanceRelease, approveRelease, createRelease, recordReleaseTest, recoveryDrill, releaseTests, releases, runSecurityChecks } from "@/lib/modules/admin";
import { PageHeader, Card, Badge, Req, Notice, Field, KV } from "@/components/ui";

export default async function Release() {
  await syncDb();
  requireUser("admin.release");
  const { t, lang, calendar } = i18n();
  const g = getSettings().releaseGate;
  const current = releases().slice().reverse().find((r) => ["staging", "approved", "deployed"].includes(r.status));
  const d = (iso?: string) => fmtDate(iso, lang, calendar);

  async function create(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/admin/release", (u) => createRelease(u, str(fd, "version"), str(fd, "rollbackPlan")), t("تم إنشاء الإصدار المرشح", "Release candidate created"));
  }
  async function autoSecurity(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/admin/release", (u) => {
      const r = runSecurityChecks(u);
      recordReleaseTest(u, "security", r.passed && str(fd, "pentest") === "1", `${str(fd, "notes") || "automated checks"} · ${r.checks.filter((c) => c.ok).length}/${r.checks.length} automated checks passed${str(fd, "pentest") === "1" ? " · pentest evidence confirmed" : " · pentest evidence missing"}`, r);
    }, t("تم تسجيل نتيجة اختبار الأمن", "Security test recorded"));
  }
  async function drill(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/admin/release", (u) => {
      const r = recoveryDrill(u);
      recordReleaseTest(u, "recovery", r.passed, `${str(fd, "notes") || "snapshot restore drill"} · ${r.counts.length} collections, ${r.bytes} bytes${r.error ? ` · ${r.error}` : ""}`, r);
    }, t("تم تنفيذ اختبار الاستعادة", "Recovery drill executed"));
  }
  async function manualFail(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/admin/release", (u) => recordReleaseTest(u, str(fd, "kind") as any, false, str(fd, "notes")), t("تم تسجيل الإخفاق", "Failure recorded"));
  }
  async function approve(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/admin/release", (u) => approveRelease(u, str(fd, "id"), str(fd, "notes")), t("تم اعتماد الإطلاق", "Release approved"));
  }
  async function advance(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/admin/release", (u) => advanceRelease(u, str(fd, "id"), str(fd, "to") as any, str(fd, "note")), t("تم التحديث", "Updated"));
  }
  const lastRecovery = releaseTests().slice().reverse().find((x) => x.kind === "recovery" && x.details?.counts);
  const lastSecurity = releaseTests().slice().reverse().find((x) => x.kind === "security" && x.details?.checks);
  const blocked = !g.securityTestPassed || !g.recoveryTestPassed;

  return (
    <div>
      <PageHeader code="16" title={t("بوابة الإطلاق", "Release gate")} subtitle={t("نشر تجريبي ← اختبارا الأمن والاستعادة ← الاعتماد ← النشر ← تأكيد أو تراجع", "Staging → security & recovery tests → approval → deploy → confirm or roll back")} />
      <Notice tone={blocked ? "error" : "ok"}>
        {blocked ? t("اعتماد الإطلاق محجوب حتى ينجح اختبارا الأمن والاستعادة.", "Release approval is BLOCKED until both the security and recovery tests pass.") : t("الاختباران ناجحان — يمكن اعتماد الإطلاق.", "Both tests passed — release can be approved.")}
        {" "}<Badge tone={g.securityTestPassed ? "approved" : "rejected"}>{t("الأمن", "Security")}</Badge> <Badge tone={g.recoveryTestPassed ? "approved" : "rejected"}>{t("الاستعادة", "Recovery")}</Badge>
        {g.approvedAt && <> · {t("معتمد من", "Approved by")} {userName(g.approvedById, lang)} {d(g.approvedAt)}</>}
      </Notice>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("الإصدار المرشح", "Release candidate")}<Req ids="BR-16-04" /></>}>
          {current ? (
            <>
              <KV items={[[t("الإصدار", "Version"), current.version], [t("الحالة", "Status"), <Badge key="s" tone={current.status === "approved" ? "approved" : "pending"}>{current.status}</Badge>], [t("خطة التراجع", "Rollback plan"), current.rollbackPlan], [t("أنشئ", "Created"), `${userName(current.createdById, lang)} · ${d(current.createdAt)}`]]} />
              {current.status === "staging" && (
                <form action={approve} className="mt-3 flex gap-2"><input type="hidden" name="id" value={current.id} /><input name="notes" className="input" placeholder={t("ملاحظات الاعتماد", "Approval notes")} /><button className="btn-primary" disabled={blocked}>{t("اعتماد الإطلاق", "Approve release")}</button></form>
              )}
              {current.status === "approved" && <form action={advance} className="mt-3"><input type="hidden" name="id" value={current.id} /><input type="hidden" name="to" value="deployed" /><button className="btn-primary">{t("تم النشر للإنتاج", "Mark deployed")}</button></form>}
              {current.status === "deployed" && (
                <form action={advance} className="mt-3 flex flex-wrap gap-2"><input type="hidden" name="id" value={current.id} /><input name="note" className="input" placeholder={t("ملاحظة / سبب التراجع", "Note / rollback reason")} />
                  <button name="to" value="confirmed" className="btn-primary">{t("تأكيد الإطلاق", "Confirm release")}</button><button name="to" value="rolled_back" className="btn-danger">{t("تنفيذ خطة التراجع", "Roll back")}</button></form>
              )}
            </>
          ) : (
            <form action={create} className="space-y-2">
              <Field label={t("رقم الإصدار", "Version")}><input name="version" className="input" required placeholder="1.0.0" /></Field>
              <Field label={t("خطة التراجع", "Rollback plan")}><textarea name="rollbackPlan" className="input" rows={2} required /></Field>
              <button className="btn-primary">{t("إنشاء إصدار مرشح (بيئة الاختبار)", "Create release candidate (staging)")}</button>
            </form>
          )}
        </Card>
        <Card title={t("الاختبارات", "Acceptance tests")}>
          <form action={autoSecurity} className="space-y-2 border-b border-slate-100 pb-3">
            <div className="text-sm font-semibold">{t("اختبار الأمن", "Security test")}</div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pentest" value="1" /> {t("تم استلام تقرير اختبار الاختراق دون ملاحظات حرجة", "Penetration test report received with no critical findings")}</label>
            <input name="notes" className="input" placeholder={t("ملاحظات / مرجع التقرير", "Notes / report reference")} />
            <button className="btn-secondary">{t("تشغيل الفحوص الآلية وتسجيل النتيجة", "Run automated checks & record")}</button>
          </form>
          <form action={drill} className="space-y-2 border-b border-slate-100 py-3">
            <div className="text-sm font-semibold">{t("اختبار الاستعادة", "Recovery test")}</div>
            <p className="text-xs text-slate-500">{t("يصدّر نسخة كاملة، ويستعيدها في الذاكرة بمعزل عن البيانات الحية، ثم يقارن أعداد السجلات والعدادات.", "Exports a full snapshot, restores it in memory isolated from live data, then compares record counts and counters.")}</p>
            <input name="notes" className="input" placeholder={t("ملاحظات", "Notes")} />
            <button className="btn-secondary">{t("تشغيل اختبار الاستعادة", "Run recovery drill")}</button>
          </form>
          <form action={manualFail} className="flex flex-wrap gap-2 pt-3">
            <select name="kind" className="input w-36"><option value="security">security</option><option value="recovery">recovery</option></select>
            <input name="notes" className="input flex-1" placeholder={t("وصف الإخفاق", "Failure description")} required />
            <button className="btn-danger">{t("تسجيل إخفاق", "Record failure")}</button>
          </form>
        </Card>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {lastSecurity && (
          <Card title={t("آخر فحص أمني آلي", "Last automated security check")}>
            <ul className="space-y-1 text-sm">{lastSecurity.details.checks.map((c: any) => <li key={c.name} className="flex items-center gap-2"><Badge tone={c.ok ? "success" : "danger"}>{c.ok ? t("ناجح", "Pass") : t("فشل", "Fail")}</Badge> {c.name}</li>)}</ul>
          </Card>
        )}
        {lastRecovery && (
          <Card title={`${t("آخر اختبار استعادة", "Last recovery drill")} — ${lastRecovery.passed ? "PASS" : "FAIL"}`}>
            <table className="table"><thead><tr><th>{t("المجموعة", "Collection")}</th><th>{t("حي", "Live")}</th><th>{t("مستعاد", "Restored")}</th></tr></thead>
              <tbody>{lastRecovery.details.counts.map((c: any) => <tr key={c.name}><td className="font-mono text-xs">{c.name}</td><td>{c.live}</td><td className={c.live === c.restored ? "" : "text-red-600"}>{c.restored}</td></tr>)}</tbody></table>
          </Card>
        )}
      </div>
      <Card title={t("سجل الاختبارات والإصدارات", "Test & release history")} className="mt-4">
        <table className="table">
          <thead><tr><th>{t("الوقت", "Time")}</th><th>{t("النوع", "Type")}</th><th>{t("النتيجة", "Result")}</th><th>{t("الملاحظات", "Notes")}</th><th>{t("بواسطة", "By")}</th></tr></thead>
          <tbody>
            {releaseTests().slice().reverse().map((x) => <tr key={x.id}><td className="text-xs">{d(x.at)}</td><td>{x.kind}</td><td><Badge tone={x.passed ? "approved" : "rejected"}>{x.passed ? "pass" : "fail"}</Badge></td><td className="text-xs">{x.notes}</td><td className="text-xs">{userName(x.byId, lang)}</td></tr>)}
            {releases().slice().reverse().map((r) => <tr key={r.id}><td className="text-xs">{d(r.createdAt)}</td><td>release {r.version}</td><td><Badge>{r.status}</Badge></td><td className="text-xs">{r.outcomeNote ?? r.rollbackPlan}</td><td className="text-xs">{userName(r.approvedById ?? r.createdById, lang)}</td></tr>)}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

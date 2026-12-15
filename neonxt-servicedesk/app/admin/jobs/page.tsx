import { syncDb } from "@/lib/remote";
import { requireUser, i18n, run } from "@/lib/session";
import { listJobs } from "@/lib/hooks";
import { runAllJobs } from "@/lib/scheduler";
import { searchAudit } from "@/lib/modules/admin";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Req } from "@/components/ui";

export default async function Jobs() {
  await syncDb();
  const user = requireUser("admin.jobs");
  const { t, lang, calendar } = i18n();
  async function runAll() {
    "use server";
    const { t } = i18n();
    await run("/admin/jobs", (u) => {
      const r = runAllJobs(u.id);
      const bad = r.filter((x) => !x.ok);
      if (bad.length) throw new Error(bad.map((x) => `${x.name}: ${x.error}`).join("; "));
    }, t("تم تشغيل جميع المهام", "All jobs executed"));
  }
  const runs = searchAudit(user, { action: "scheduler.run" }, 10);
  return (
    <div>
      <PageHeader code="16" title={t("المهام المجدولة", "Scheduled jobs")} subtitle={t("تعمل تلقائيًا كل دقيقة؛ يمكن تشغيلها يدويًا", "Run automatically every minute; can be triggered manually")}
        actions={<form action={runAll}><button className="btn-primary">{t("تشغيل الكل الآن", "Run all now")}</button></form>} />
      <Card title={<>{t("المهام المسجلة", "Registered jobs")}<Req ids="BR-16" /></>}>
        <ul className="grid gap-1 font-mono text-sm sm:grid-cols-2 lg:grid-cols-3">{Object.keys(listJobs()).sort().map((n) => <li key={n} className="rounded bg-slate-50 px-2 py-1">{n}</li>)}</ul>
      </Card>
      <Card title={t("آخر التشغيلات اليدوية", "Last manual runs")} className="mt-4">
        <ul className="space-y-1 text-xs">{runs.map((a) => <li key={a.id}><b>{fmtDate(a.at, lang, calendar)}</b> · {a.actorId} · {a.detail}</li>)}</ul>
      </Card>
    </div>
  );
}

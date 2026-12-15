import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str } from "@/lib/session";
import { assertCan, can } from "@/lib/rbac";
import { nowIso } from "@/lib/clock";
import * as M from "@/lib/modules/cmdb";
import { getTicket } from "@/lib/modules/tickets";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Stat, Empty, Req } from "@/components/ui";
import { MapTree } from "./_tree";

export default async function Cmdb({ searchParams }: { searchParams: { type?: string; q?: string } }) {
  await syncDb();
  const user = requireUser("cmdb.view");
  const { t, lang, calendar } = i18n();
  const manage = can(user, "cmdb.manage");
  let list = M.cis();
  if (searchParams.type) list = list.filter((c) => c.type === searchParams.type);
  if (searchParams.q) { const q = searchParams.q.toLowerCase(); list = list.filter((c) => c.name.toLowerCase().includes(q) || (c.externalId ?? "").toLowerCase().includes(q)); }
  const services = M.cis().filter((c) => c.type === "business_service" && c.status === "active");
  const events = [...M.monitoringEvents()].reverse().slice(0, 15);
  const unconfirmed = M.relations().filter((r) => !r.confirmed);
  async function register(fd: FormData) {
    "use server";
    await run("/cmdb", (u) => `/cmdb/${M.upsertCi(u, { externalId: str(fd, "externalId"), name: str(fd, "name"), type: str(fd, "type") as M.CiType, environment: (str(fd, "environment") || "Production") as any, criticality: (str(fd, "criticality") || "Medium") as any }).ci.id}`, lang === "ar" ? "تم تسجيل/تحديث العنصر" : "CI registered / updated");
  }
  async function simulate(fd: FormData) {
    "use server";
    await run("/cmdb", (u) => {
      assertCan(u, "cmdb.manage", "monitoringEvent", "simulate");
      const r = M.ingestEvent({ eventId: str(fd, "eventId") || `SIM-${nowIso()}`, source: str(fd, "source") || "Simulator", ciId: str(fd, "ciId") || undefined, type: str(fd, "type"), severity: str(fd, "severity") as M.Severity, message: str(fd, "message"), recovery: fd.get("recovery") === "on" }, u.id);
      return r.incidentId ? `/incidents/${r.incidentId}` : "/cmdb";
    }, lang === "ar" ? "تمت معالجة الحدث" : "Event processed");
  }
  return (
    <div>
      <PageHeader code="10" title={t("عناصر التكوين والمراقبة", "CMDB & monitoring")} subtitle={t("عناصر التكوين وعلاقات الاعتماد وربط أحداث المراقبة بالحوادث", "Configuration items, dependencies and monitoring-event correlation")} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("عناصر التكوين", "Configuration items")} value={M.cis().length} />
        <Stat label={t("خدمات الأعمال", "Business services")} value={services.length} />
        <Stat label={t("علاقات غير مؤكدة", "Unconfirmed relationships")} value={unconfirmed.length} tone="amber" />
        <Stat label={t("أحداث المراقبة", "Monitoring events")} value={M.monitoringEvents().length} tone="slate" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={<>{t("خريطة الخدمات", "Service map")}<Req ids="BR-10-01 · BR-10-02" /></>}>
            {services.map((s) => <div key={s.id} className="mb-3"><Link className="link font-semibold" href={`/cmdb/${s.id}`}>{s.name}</Link><MapTree nodes={M.dependencyTree(s.id)} lang={lang} /></div>)}
          </Card>
          <Card title={t("عناصر التكوين", "Configuration items")} actions={
            <form className="flex gap-1"><select name="type" className="input w-40" defaultValue={searchParams.type ?? ""}><option value="">{t("كل الأنواع", "All types")}</option>{M.CI_TYPES.map((x) => <option key={x.key} value={x.key}>{lang === "ar" ? x.ar : x.en}</option>)}</select><input name="q" className="input w-36" defaultValue={searchParams.q} placeholder={t("بحث", "Search")} /><button className="btn-secondary btn-sm">{t("تصفية", "Filter")}</button></form>}>
            <table className="table"><thead><tr><th>{t("المعرف", "ID")}</th><th>{t("المعرف الخارجي", "External ID")}</th><th>{t("الاسم", "Name")}</th><th>{t("النوع", "Type")}</th><th>{t("البيئة", "Env.")}</th><th>{t("الأهمية", "Criticality")}</th></tr></thead>
              <tbody>{list.map((c) => <tr key={c.id}><td className="font-mono"><Link className="link" href={`/cmdb/${c.id}`}>{c.id}</Link></td><td className="text-xs">{c.externalId}</td><td>{c.name} {c.status === "retired" && <Badge tone="retired">retired</Badge>}</td><td className="text-xs">{M.ciTypeLabel(c.type, lang)}</td><td className="text-xs">{c.environment}</td><td><Badge>{c.criticality}</Badge></td></tr>)}</tbody></table>
          </Card>
          <Card title={<>{t("أحداث المراقبة الأخيرة", "Recent monitoring events")}<Req ids="BR-10-03 · Flow 20" /></>}>
            {!events.length ? <Empty>{t("لا توجد أحداث", "No events")}</Empty> : (
              <table className="table"><thead><tr><th>{t("الحدث", "Event")}</th><th>{t("المصدر/النوع", "Source / type")}</th><th>CI</th><th>{t("الشدة", "Severity")}</th><th>{t("النتيجة", "Outcome")}</th><th>{t("الحادث", "Incident")}</th><th>{t("الوقت", "Time")}</th></tr></thead>
                <tbody>{events.map((e) => <tr key={e.id}><td className="font-mono text-xs">{e.eventId}</td><td className="text-xs">{e.source} / {e.type}</td><td className="text-xs">{M.getCi(e.ciId)?.name ?? "—"}</td><td><Badge tone={e.severity === "critical" ? "Critical" : e.severity === "major" ? "High" : "Low"}>{e.severity}</Badge></td>
                  <td><Badge tone={e.outcome === "created" ? "New" : e.outcome === "attached" ? "Assigned" : "Closed"}>{e.outcome}</Badge></td><td>{e.incidentId ? <Link className="link" href={`/incidents/${e.incidentId}`}>{e.incidentId}</Link> : "—"} {e.incidentId && <span className="text-xs text-slate-400">{getTicket(e.incidentId)?.status}</span>}</td><td className="text-xs">{fmtDate(e.receivedAt, lang, calendar)}</td></tr>)}</tbody></table>)}
          </Card>
        </div>
        <div className="space-y-4">
          {manage && (
            <Card title={<>{t("محاكاة حدث مراقبة", "Simulate monitoring event")}<Req ids="BR-10-03" /></>}>
              <form action={simulate} className="space-y-2">
                <input name="eventId" className="input" placeholder={t("معرف الحدث (للتكرار)", "Event id (dedupe key)")} />
                <input name="source" className="input" defaultValue="Zabbix" />
                <select name="ciId" className="input"><option value="">{t("عنصر التكوين…", "CI…")}</option>{M.cis().map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <input name="type" className="input" placeholder="service_down / disk_space / cpu_high" required />
                <select name="severity" className="input" defaultValue="critical">{["info", "warning", "major", "critical"].map((x) => <option key={x}>{x}</option>)}</select>
                <input name="message" className="input" placeholder={t("الرسالة", "Message")} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="recovery" />{t("إشارة استعادة", "Recovery signal")}</label>
                <button className="btn-primary w-full">{t("إرسال الحدث", "Send event")}</button>
              </form>
              <p className="mt-2 text-xs text-slate-500">{t("الأحداث المتطابقة (المصدر + العنصر + النوع) تُلحق بالحادث المفتوح؛ وإلا يُنشأ حادث واحد إذا انطبقت القاعدة. لا إغلاق تلقائي دون تحقق.", "Matching events (source + CI + type) attach to the open incident; otherwise one incident is created when a rule applies. Never closed without verification.")}</p>
            </Card>)}
          <Card title={t("قواعد المراقبة", "Monitoring rules")}>
            <ul className="space-y-1 text-sm">{M.monitoringRules().sort((a, b) => a.order - b.order).map((r) => <li key={r.id}>{r.order}. {lang === "ar" ? r.nameAr : r.nameEn} · ≥{r.minSeverity} · {r.createIncident ? t("ينشئ حادثًا", "creates incident") : t("تسجيل فقط", "log only")}</li>)}</ul>
          </Card>
          {manage && (
            <Card title={<>{t("تسجيل / تحديث عنصر", "Register / update CI")}<Req ids="Flow 19" /></>}>
              <form action={register} className="space-y-2">
                <input name="externalId" className="input" placeholder={t("المعرف الخارجي (فريد)", "External ID (unique)")} />
                <input name="name" className="input" placeholder={t("الاسم", "Name")} required />
                <select name="type" className="input">{M.CI_TYPES.map((x) => <option key={x.key} value={x.key}>{lang === "ar" ? x.ar : x.en}</option>)}</select>
                <select name="environment" className="input">{["Production", "Test", "Development"].map((x) => <option key={x}>{x}</option>)}</select>
                <select name="criticality" className="input" defaultValue="Medium">{["High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select>
                <button className="btn-secondary w-full">{t("حفظ", "Save")}</button>
              </form>
            </Card>)}
        </div>
      </div>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { redirect } from "next/navigation";
import { visibleIncidents, mttrMinutes, childIncidents } from "@/lib/modules/incidents";
import { getCi } from "@/lib/modules/cmdb";
import { fmtDate, fmtMinutes, label } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import { PageHeader, Card, Stat, Badge, Empty, Req, Tabs } from "@/components/ui";
import { TERMINAL_STATUSES } from "@/lib/types";

export default async function Incidents({ searchParams }: { searchParams: { view?: string; q?: string } }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "incident.manage") && !can(user, "ticket.view.all")) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const all = visibleIncidents(user).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const open = all.filter((x) => !TERMINAL_STATUSES.includes(x.status));
  const view = searchParams.view ?? "open";
  let list = view === "major" ? all.filter((x) => x.incident?.isMajor) : view === "monitoring" ? all.filter((x) => x.channel === "monitoring") : view === "all" ? all : open;
  const q = (searchParams.q ?? "").toLowerCase();
  if (q) list = list.filter((x) => x.id.toLowerCase().includes(q) || x.subject.toLowerCase().includes(q));
  const restored = all.map(mttrMinutes).filter((m): m is number => m !== undefined);
  const mttr = restored.length ? restored.reduce((a, b) => a + b, 0) / restored.length : 0;
  return (
    <div>
      <PageHeader code="06" title={t("الحوادث", "Incidents")} subtitle={t("تسجيل الحوادث بمعزل عن طلبات الخدمة: وقت الاكتشاف والاستعادة والخدمات المتأثرة", "Incidents tracked separately from service requests: detection, restoration and affected services")}
        actions={<>
          <Link href="/portal/new/support-incident" className="btn-primary">{t("تسجيل حادث", "Log incident")}</Link>
          {can(user, "export") && <a href="/incidents/export" className="btn-secondary">CSV</a>}
        </>} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("حوادث مفتوحة", "Open incidents")} value={open.length} href="/incidents?view=open" />
        <Stat label={t("حوادث رئيسية نشطة", "Active major incidents")} value={open.filter((x) => x.incident?.isMajor).length} tone="red" href="/incidents?view=major" />
        <Stat label={t("بانتظار الاستعادة", "Awaiting restoration")} value={open.filter((x) => !x.incident?.restoredAt).length} tone="amber" />
        <Stat label={t("متوسط زمن الاستعادة", "Mean time to restore")} value={fmtMinutes(mttr, lang)} tone="green" hint={`${restored.length} ${t("حادث", "incidents")}`} />
      </div>
      <Tabs active={view} tabs={[
        { key: "open", href: "/incidents?view=open", label: t("المفتوحة", "Open"), count: open.length },
        { key: "major", href: "/incidents?view=major", label: t("الرئيسية", "Major"), count: all.filter((x) => x.incident?.isMajor).length },
        { key: "monitoring", href: "/incidents?view=monitoring", label: t("من المراقبة", "From monitoring"), count: all.filter((x) => x.channel === "monitoring").length },
        { key: "all", href: "/incidents?view=all", label: t("الكل", "All"), count: all.length },
      ]} />
      <Card title={<>{t("سجل الحوادث", "Incident register")}<Req ids="BR-06-01 · BR-06-02" /></>} actions={
        <form className="flex gap-2"><input type="hidden" name="view" value={view} /><input name="q" defaultValue={searchParams.q} className="input w-48" placeholder={t("بحث…", "Search…")} /></form>}>
        {!list.length ? <Empty>{t("لا توجد حوادث", "No incidents")}</Empty> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>{t("الرقم", "No.")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("الأولوية", "Priority")}</th><th>{t("الحالة", "Status")}</th>
              <th>{t("الخدمات المتأثرة", "Affected CIs")}</th><th>{t("الاكتشاف", "Detected")}</th><th>{t("الاستعادة", "Restored")}</th><th>{t("المالك", "Owner")}</th></tr></thead>
            <tbody>{list.map((x) => (
              <tr key={x.id}>
                <td className="whitespace-nowrap font-mono"><Link className="link" href={`/incidents/${x.id}`}>{x.id}</Link></td>
                <td><div className="font-medium">{x.subject}</div>
                  <div className="flex gap-1 text-xs">{x.incident?.isMajor && <Badge tone="Critical">{t("رئيسي", "MAJOR")}</Badge>}
                    {x.incident?.isMajor && <span className="text-slate-500">{childIncidents(x.id).length} {t("فرعية", "children")}</span>}
                    {x.incident?.parentMajorId && <span className="text-slate-500">↳ {x.incident.parentMajorId}</span>}
                    {x.channel === "monitoring" && <Badge tone="Medium">{t("مراقبة", "monitoring")}</Badge>}</div></td>
                <td><Badge>{x.priority}</Badge></td><td><Badge>{label(x.status, lang)}</Badge></td>
                <td className="text-xs">{(x.incident?.affectedCiIds ?? []).map((c) => getCi(c)?.name ?? c).join("، ") || "—"}</td>
                <td className="whitespace-nowrap text-xs">{fmtDate(x.incident?.detectedAt, lang, calendar)}</td>
                <td className="whitespace-nowrap text-xs">{fmtDate(x.incident?.restoredAt, lang, calendar)}</td>
                <td className="text-xs">{userName(x.assigneeId, lang)}</td>
              </tr>))}</tbody>
          </table></div>)}
      </Card>
    </div>
  );
}

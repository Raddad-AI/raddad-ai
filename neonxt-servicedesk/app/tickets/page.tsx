import { syncDb } from "@/lib/remote";
import { requireUser, i18n } from "@/lib/session";
import { queues, visibleTickets, stats, isActive } from "@/lib/modules/tickets";
import { pendingFor } from "@/lib/modules/approvals";
import { find } from "@/lib/db";
import { can, hasRole } from "@/lib/rbac";
import { PageHeader, Card, Stat, Tabs, Req } from "@/components/ui";
import { TicketTable } from "@/components/TicketTable";
import { STATUS_LABELS } from "@/lib/i18n";
import type { Ticket } from "@/lib/types";
import { redirect } from "next/navigation";

type Q = { view?: string; q?: string; status?: string; priority?: string; kind?: string; filter?: string };

export default async function Tickets({ searchParams }: { searchParams: Q }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "ticket.work") && !can(user, "ticket.view.all")) redirect("/my-requests");
  const { t, lang, calendar } = i18n();
  const qs = queues(user);
  const approvals = pendingFor(user).map((r) => find<Ticket>("tickets", r.ticketId)!).filter(Boolean);
  const isMgr = hasRole(user, "manager", "admin");
  const view = searchParams.view ?? (isMgr ? "team" : "mine");
  const all = visibleTickets(user);
  let list: Ticket[] =
    view === "team" ? qs.teamQueue : view === "mine" ? qs.myWork : view === "unassigned" ? qs.unassigned : view === "approvals" ? approvals : all;
  // KPI drill-down filters (BR-02-02: cards count only active records in scope)
  const f = searchParams.filter;
  if (f === "critical") list = all.filter((x) => isActive(x) && x.priority === "Critical");
  if (f === "high") list = all.filter((x) => isActive(x) && x.priority === "High");
  if (f === "breached") list = all.filter((x) => isActive(x) && x.sla?.breached);
  if (f === "pending") list = all.filter((x) => x.status === "Pending");
  if (searchParams.status) list = list.filter((x) => x.status === searchParams.status);
  if (searchParams.priority) list = list.filter((x) => x.priority === searchParams.priority);
  if (searchParams.kind) list = list.filter((x) => x.kind === searchParams.kind);
  if (searchParams.q) {
    const q = searchParams.q.toLowerCase();
    list = list.filter((x) => x.id.toLowerCase().includes(q) || x.subject.toLowerCase().includes(q) || x.requesterSnapshot.nameEn.toLowerCase().includes(q) || x.requesterSnapshot.nameAr.includes(q));
  }
  list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const s = stats(all);
  const qsBase = `/tickets?view=all`;
  const exportQs = new URLSearchParams(Object.entries({ ...searchParams, view }).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div>
      <PageHeader code="02" title={t("التذاكر وقوائم العمل", "Tickets & work queues")} subtitle={t("ضمن نطاق صلاحياتك فقط", "Only records within your permission scope")}
        actions={<>{can(user, "export") && <a className="btn-secondary" href={`/tickets/export?${exportQs}`}>{t("تصدير CSV", "Export CSV")}</a>}<a className="btn-primary" href="/portal">{t("إنشاء طلب", "Create ticket")}</a></>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
        <Stat label={t("الإجمالي", "Total")} value={s.total} href={qsBase} />
        <Stat label={t("جديدة", "New")} value={s.new} href={`${qsBase}&status=New`} />
        <Stat label={t("قيد التنفيذ", "In progress")} value={s.inProgress} href={`${qsBase}&status=InProgress`} />
        <Stat label={t("معلقة", "Pending")} value={s.pending} href={`${qsBase}&filter=pending`} tone="amber" />
        <Stat label={t("غير مسندة", "Unassigned")} value={s.unassigned} href="/tickets?view=unassigned" tone="amber" />
        <Stat label={t("حرجة", "Critical")} value={s.critical} href={`${qsBase}&filter=critical`} tone="red" />
        <Stat label={t("تجاوز SLA", "SLA breached")} value={s.breached} href={`${qsBase}&filter=breached`} tone="red" />
        <Stat label={t("تم الحل", "Resolved")} value={s.resolved} href={`${qsBase}&status=Resolved`} tone="green" />
      </div>
      <Tabs active={f ? "all" : view} tabs={[
        ...(isMgr ? [{ key: "team", href: "/tickets?view=team", label: "Team Queue", count: qs.teamQueue.length }] : []),
        { key: "mine", href: "/tickets?view=mine", label: "My Work", count: qs.myWork.length },
        { key: "unassigned", href: "/tickets?view=unassigned", label: t("غير مسندة", "Unassigned"), count: qs.unassigned.length },
        ...(can(user, "approval.decide") ? [{ key: "approvals", href: "/tickets?view=approvals", label: "Pending Approvals", count: approvals.length }] : []),
        { key: "all", href: "/tickets?view=all", label: t("الكل", "All"), count: all.length },
      ]} />
      <Card title={<>{t("قائمة التذاكر", "Ticket list")}<Req ids="BR-02-01 · BR-02-02" /></>}>
        <form className="mb-3 flex flex-wrap gap-2">
          <input type="hidden" name="view" value={view} />
          <input name="q" defaultValue={searchParams.q} className="input max-w-xs" placeholder={t("بحث بالرقم أو الموضوع أو الاسم", "Search id, subject, name")} />
          <select name="status" defaultValue={searchParams.status} className="input max-w-[160px]">
            <option value="">{t("كل الحالات", "All statuses")}</option>
            {Object.keys(STATUS_LABELS).slice(0, 8).map((k) => <option key={k} value={k}>{lang === "ar" ? STATUS_LABELS[k][0] : STATUS_LABELS[k][1]}</option>)}
          </select>
          <select name="priority" defaultValue={searchParams.priority} className="input max-w-[140px]">
            <option value="">{t("كل الأولويات", "All priorities")}</option>
            {["Critical", "High", "Normal", "Low"].map((p) => <option key={p} value={p}>{lang === "ar" ? STATUS_LABELS[p][0] : p}</option>)}
          </select>
          <select name="kind" defaultValue={searchParams.kind} className="input max-w-[150px]">
            <option value="">{t("كل الأنواع", "All types")}</option>
            <option value="request">{t("طلب خدمة", "Request")}</option><option value="incident">{t("حادث", "Incident")}</option><option value="change">{t("تغيير", "Change")}</option>
          </select>
          <button className="btn-secondary">{t("تصفية", "Filter")}</button>
        </form>
        <TicketTable list={list} lang={lang} calendar={calendar} />
      </Card>
    </div>
  );
}

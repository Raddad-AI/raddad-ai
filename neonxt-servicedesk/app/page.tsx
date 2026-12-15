import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, i18n } from "@/lib/session";
import { queues, visibleTickets, stats } from "@/lib/modules/tickets";
import { pendingFor } from "@/lib/modules/approvals";
import { tasks } from "@/lib/modules/tasks";
import { can, hasRole } from "@/lib/rbac";
import { PageHeader, Card, Stat } from "@/components/ui";
import { TicketTable } from "@/components/TicketTable";
import { Icon } from "@/components/Icon";

export default async function Home() {
  await syncDb();
  const user = currentUser();
  if (!user) redirect("/login");
  const { t, lang, calendar } = i18n();
  const q = queues(user);
  const s = stats(visibleTickets(user));
  const approvals = can(user, "approval.decide") ? pendingFor(user).length : 0;
  const myTasks = tasks().filter((k) => k.assigneeId === user.id && !["Done", "Cancelled"].includes(k.status)).length;
  const staff = hasRole(user, "specialist", "manager", "admin");
  const nStats = 1 + (can(user, "approval.decide") ? 1 : 0) + (staff ? 3 : 0) + (hasRole(user, "manager", "admin") ? 1 : 0);
  const statCols = ["md:grid-cols-1", "md:grid-cols-2", "md:grid-cols-3", "md:grid-cols-4", "md:grid-cols-5", "md:grid-cols-3 xl:grid-cols-6"][nStats - 1];
  return (
    <div>
      <PageHeader title={`${t("مرحبًا،", "Welcome,")} ${(lang === "ar" ? user.nameAr : user.nameEn).split(" ")[0]}`} subtitle={t("ملخص طلباتك وأعمالك اليوم", "A summary of your requests and work today")} />
      <div className={`mb-6 grid grid-cols-2 gap-3 ${statCols}`}>
        <Stat label={t("طلباتي المفتوحة", "My open requests")} value={q.myRequests.filter((x) => !["Closed", "Rejected", "Cancelled"].includes(x.status)).length} href="/my-requests" />
        {can(user, "approval.decide") && <Stat label={t("بانتظار موافقتي", "Awaiting my approval")} value={approvals} href="/approvals" tone="amber" />}
        {staff && <Stat label={t("عملي", "My work")} value={q.myWork.length} href="/tickets?view=mine" />}
        {staff && <Stat label={t("مهامي", "My tasks")} value={myTasks} href="/tasks" />}
        {hasRole(user, "manager", "admin") && <Stat label={t("غير مسندة", "Unassigned")} value={q.unassigned.length} href="/tickets?view=unassigned" tone="amber" />}
        {staff && <Stat label={t("تجاوز SLA", "SLA breached")} value={s.breached} href="/tickets?view=all&filter=breached" tone="red" />}
      </div>
      <div className="mb-8 grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-3">
        {[
          { href: "/portal/new/support-incident", icon: "wrench", title: t("الإبلاغ عن عطل", "Report an issue"), sub: t("جهاز، برنامج، بريد، طابعة", "Device, software, email, printer") },
          { href: "/portal", icon: "grid", title: t("طلب خدمة", "Request a service"), sub: t("صلاحيات، أجهزة، تراخيص، شبكات", "Access, hardware, licenses, network") },
          { href: "/kb", icon: "book", title: t("قاعدة المعرفة", "Knowledge base"), sub: t("حلول ذاتية منشورة", "Published self-help articles") },
        ].map((a) => (
          <Link key={a.href} href={a.href} className="group flex items-center gap-3.5 bg-white px-5 py-4 transition-colors hover:bg-slate-50">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-700"><Icon name={a.icon} size={18} /></span>
            <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-medium text-slate-900">{a.title}</span><span className="block truncate text-[12px] text-slate-500">{a.sub}</span></span>
            <Icon name="chevron" size={16} className="shrink-0 text-slate-300 transition-colors group-hover:text-slate-500 rtl:rotate-180" />
          </Link>
        ))}
      </div>
      <Card title={staff ? t("عملي الحالي", "My current work") : t("آخر طلباتي", "My latest requests")}>
        <TicketTable list={(staff ? q.myWork : q.myRequests).slice(-8).reverse()} lang={lang} calendar={calendar} showRequester={staff} />
      </Card>
    </div>
  );
}

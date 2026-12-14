import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, i18n } from "@/lib/session";
import { queues, visibleTickets, stats } from "@/lib/modules/tickets";
import { pendingFor } from "@/lib/modules/approvals";
import { tasks } from "@/lib/modules/tasks";
import { can, hasRole } from "@/lib/rbac";
import { PageHeader, Card, Stat } from "@/components/ui";
import { TicketTable } from "@/components/TicketTable";

export default function Home() {
  const user = currentUser();
  if (!user) redirect("/login");
  const { t, lang, calendar } = i18n();
  const q = queues(user);
  const s = stats(visibleTickets(user));
  const approvals = can(user, "approval.decide") ? pendingFor(user).length : 0;
  const myTasks = tasks().filter((k) => k.assigneeId === user.id && !["Done", "Cancelled"].includes(k.status)).length;
  const staff = hasRole(user, "specialist", "manager", "admin");
  return (
    <div>
      <PageHeader title={`${t("مرحبًا", "Welcome")} ${lang === "ar" ? user.nameAr : user.nameEn}`} subtitle={t("منصة موحدة لإدارة خدمات تقنية المعلومات والعمليات والأصول والأعمال الداخلية", "One platform for IT services, operations, assets and internal work")} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("طلباتي المفتوحة", "My open requests")} value={q.myRequests.filter((x) => !["Closed", "Rejected", "Cancelled"].includes(x.status)).length} href="/my-requests" />
        {can(user, "approval.decide") && <Stat label={t("بانتظار موافقتي", "Awaiting my approval")} value={approvals} href="/approvals" tone="amber" />}
        {staff && <Stat label={t("عملي (My Work)", "My Work")} value={q.myWork.length} href="/tickets?view=mine" />}
        {staff && <Stat label={t("مهامي", "My tasks")} value={myTasks} href="/tasks" />}
        {hasRole(user, "manager", "admin") && <Stat label={t("غير مسندة", "Unassigned")} value={q.unassigned.length} href="/tickets?view=unassigned" tone="amber" />}
        {staff && <Stat label={t("تجاوز SLA", "SLA breached")} value={s.breached} href="/tickets?view=all&filter=breached" tone="red" />}
      </div>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Link href="/portal/new/support-incident" className="card p-5 hover:border-brand-500"><div className="text-2xl">🛠️</div><div className="mt-2 font-bold text-brand-700">{t("الإبلاغ عن عطل", "Report an issue")}</div><div className="text-xs text-slate-500">{t("جهاز، برنامج، بريد، طابعة…", "Device, software, email, printer…")}</div></Link>
        <Link href="/portal" className="card p-5 hover:border-brand-500"><div className="text-2xl">📋</div><div className="mt-2 font-bold text-brand-700">{t("طلب خدمة", "Request a service")}</div><div className="text-xs text-slate-500">{t("صلاحيات، أجهزة، تراخيص، شبكات…", "Access, hardware, licenses, network…")}</div></Link>
        <Link href="/kb" className="card p-5 hover:border-brand-500"><div className="text-2xl">📚</div><div className="mt-2 font-bold text-brand-700">{t("قاعدة المعرفة", "Knowledge base")}</div><div className="text-xs text-slate-500">{t("حلول ذاتية منشورة", "Published self-help articles")}</div></Link>
      </div>
      <Card title={staff ? t("عملي الحالي", "My current work") : t("آخر طلباتي", "My latest requests")}>
        <TicketTable list={(staff ? q.myWork : q.myRequests).slice(-8).reverse()} lang={lang} calendar={calendar} showRequester={staff} />
      </Card>
    </div>
  );
}

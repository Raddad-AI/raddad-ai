import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { NAV } from "./nav";
import { SideNav } from "./SideNav";
import { Flash } from "./Flash";
import { Icon } from "./Icon";
import { can } from "@/lib/rbac";
import type { User } from "@/lib/types";
import type { Lang } from "@/lib/i18n";
import { unreadCount } from "@/lib/notify";
import { pendingFor } from "@/lib/modules/approvals";

const ROLE_LABEL: Record<string, [string, string]> = {
  requester: ["موظف", "Employee"], specialist: ["أخصائي دعم", "Specialist"], manager: ["مدير", "Manager"],
  approver: ["معتمد", "Approver"], admin: ["مسؤول النظام", "Administrator"], auditor: ["مراجع", "Auditor"],
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "");
}

export function Shell({ user, lang, children }: { user: User; lang: Lang; children: ReactNode }) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const approvals = can(user, "approval.decide") ? pendingFor(user).length : 0;
  const sections = NAV.map((s) => ({
    title: t(s.ar, s.en),
    items: s.items
      .filter((i) => (!i.perm && !i.any) || (i.perm && can(user, i.perm)) || (i.any && i.any.some((p) => can(user, p))))
      .map((i) => ({ href: i.href, label: t(i.ar, i.en), icon: <Icon name={i.icon} size={17} />, badge: i.href === "/approvals" ? approvals : undefined })),
  })).filter((s) => s.items.length);
  const unread = unreadCount(user.id);
  const name = lang === "ar" ? user.nameAr : user.nameEn;
  const role = t(...(ROLE_LABEL[user.roles.includes("admin") ? "admin" : user.roles.includes("manager") ? "manager" : user.roles.includes("specialist") ? "specialist" : user.roles[0]] ?? ROLE_LABEL.requester));
  const canSearch = can(user, "ticket.work") || can(user, "ticket.view.all");

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="no-print sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col border-e border-slate-200 bg-white md:flex">
        <Link href="/" className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bcare-logo.svg" alt="BCare" width={62} height={26} className="h-[26px] w-auto" />
          <span className="h-5 w-px bg-slate-200" />
          <span className="text-[12.5px] font-semibold leading-tight tracking-wide text-slate-800">NEONXT <span className="font-normal text-accent-600">ITSM</span></span>
        </Link>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <SideNav sections={sections} />
        </div>
        <div className="border-t border-slate-200 p-3">
          <div className="flex items-center gap-2.5 rounded-md px-1.5 py-1">
            <Link href="/my-profile" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-200 text-[12px] font-semibold text-slate-700">{initials(name)}</Link>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-[13px] font-medium text-slate-900">{name}</div>
              <div className="truncate text-[11.5px] text-slate-500">{role}</div>
            </div>
            <Link href="/login" title={t("تبديل المستخدم", "Switch user")} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Icon name="swap" size={16} /></Link>
            <a href="/api/logout" title={t("تسجيل الخروج", "Sign out")} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Icon name="logout" size={16} className="rtl:-scale-x-100" /></a>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur md:px-6">
          <details className="relative md:hidden">
            <summary className="btn-ghost h-8 cursor-pointer list-none px-2"><Icon name="menu" /></summary>
            <div className="absolute start-0 top-10 z-30 max-h-[70vh] w-64 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 shadow-pop">
              <SideNav sections={sections} />
            </div>
          </details>
          {canSearch ? (
            <form action="/tickets" className="relative w-full max-w-md">
              <Icon name="search" size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input name="q" placeholder={t("ابحث برقم الطلب أو الموضوع…", "Search by ticket number or subject…")} className="input h-9 border-slate-200 bg-slate-50 ps-9 hover:bg-white focus:bg-white" />
              <input type="hidden" name="view" value="all" />
            </form>
          ) : (
            <Link href="/portal/new/support-incident" className="btn-secondary h-8"><Icon name="plus" size={15} />{t("بلاغ عطل جديد", "Report an issue")}</Link>
          )}
          <div className="ms-auto flex items-center gap-1">
            <a href={`/api/lang?to=${lang === "ar" ? "en" : "ar"}`} className="btn-ghost h-8 px-2.5 text-[12.5px]"><Icon name="globe" size={16} />{lang === "ar" ? "English" : "العربية"}</a>
            <Link href="/notifications" title={t("الإشعارات", "Notifications")} className="btn-ghost relative h-9 w-9 px-0">
              <Icon name="bell" size={18} />
              {unread > 0 && <span className="absolute -end-0.5 -top-0.5 grid h-4 min-w-[16px] place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-white">{unread > 99 ? "99+" : unread}</span>}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 md:px-8 md:py-8">
          <Flash raw={cookies().get("sd_flash")?.value} />
          {children}
        </main>
      </div>
    </div>
  );
}

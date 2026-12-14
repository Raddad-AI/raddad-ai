import Link from "next/link";
import type { ReactNode } from "react";
import { NAV } from "./nav";
import { SideNav } from "./SideNav";
import { Flash } from "./Flash";
import { can } from "@/lib/rbac";
import type { User } from "@/lib/types";
import type { Lang } from "@/lib/i18n";
import { unreadCount } from "@/lib/notify";

const ROLE_LABEL: Record<string, [string, string]> = {
  requester: ["مقدم طلب", "Requester"], specialist: ["أخصائي", "Specialist"], manager: ["مدير", "Manager"],
  approver: ["معتمد", "Approver"], admin: ["مسؤول النظام", "Admin"], auditor: ["مراجع", "Auditor"],
};

export function Shell({ user, lang, children }: { user: User; lang: Lang; children: ReactNode }) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const sections = NAV.map((s) => ({
    title: t(s.ar, s.en),
    items: s.items
      .filter((i) => (!i.perm && !i.any) || (i.perm && can(user, i.perm)) || (i.any && i.any.some((p) => can(user, p))))
      .map((i) => ({ href: i.href, label: t(i.ar, i.en), module: i.module })),
  })).filter((s) => s.items.length);
  const unread = unreadCount(user.id);
  return (
    <div className="flex min-h-screen">
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto bg-brand-700 p-4 md:block">
        <Link href="/" className="mb-6 block">
          <div className="text-lg font-extrabold text-white">Neonxt <span className="text-accent-400">ServiceDesk</span></div>
          <div className="text-xs text-brand-100">{t("إدارة خدمات تقنية المعلومات", "IT service management")}</div>
        </Link>
        <SideNav sections={sections} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-6 py-3 backdrop-blur">
          <div className="text-sm text-slate-500">
            <span className="font-semibold text-slate-800">{lang === "ar" ? user.nameAr : user.nameEn}</span>
            <span className="mx-2">·</span>
            {user.roles.map((r) => t(...ROLE_LABEL[r])).join(" / ")}
          </div>
          <div className="flex items-center gap-2">
            <Link href="/notifications" className="btn-secondary btn-sm relative">
              🔔 {t("الإشعارات", "Notifications")}
              {unread > 0 && <span className="ms-1 rounded-full bg-red-600 px-1.5 text-[10px] text-white">{unread}</span>}
            </Link>
            <a href={`/api/lang?to=${lang === "ar" ? "en" : "ar"}`} className="btn-secondary btn-sm">{lang === "ar" ? "English" : "العربية"}</a>
            <Link href="/login" className="btn-secondary btn-sm">{t("تبديل المستخدم", "Switch user")}</Link>
            <a href="/api/logout" className="btn-secondary btn-sm">{t("خروج", "Logout")}</a>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-6">
          <Flash />
          {children}
        </main>
      </div>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import { PageHeader, Req, Badge } from "@/components/ui";

export default async function AdminIndex() {
  await syncDb();
  const user = requireUser();
  if (!["catalog.manage", "admin.view", "audit.view"].some((p) => can(user, p))) redirect("/forbidden");
  const { t } = i18n();
  const g = getSettings().releaseGate;
  const cards: { href: string; perm: string; ar: string; en: string; dAr: string; dEn: string; req: string; badge?: string }[] = [
    { href: "/admin/catalog", perm: "catalog.manage", ar: "كتالوج الخدمات والنماذج", en: "Service catalog & forms", dAr: "أنواع الخدمات والحقول والإصدارات", dEn: "Service types, fields & versions", req: "BR-03" },
    { href: "/admin/approval-rules", perm: "approval.rules.manage", ar: "قواعد الموافقة والتفويض", en: "Approval rules & delegations", dAr: "مصفوفة الموافقات والتفويض المؤقت", dEn: "Approval matrix & temporary delegation", req: "BR-04" },
    { href: "/admin/sla", perm: "sla.manage", ar: "SLA ومصفوفة الأولوية", en: "SLA & priority matrix", dAr: "سياسات الاستجابة والحل", dEn: "Response & resolution policies", req: "BR-05" },
    { href: "/admin/automation", perm: "automation.manage", ar: "قواعد الأتمتة", en: "Automation rules", dAr: "التوجيه والتنبيهات والإجراءات", dEn: "Routing, alerts & actions", req: "BR-05-04" },
    { href: "/changes/rules", perm: "change.manage", ar: "أنواع التغيير", en: "Change types", dAr: "تصنيف التغييرات وقواعدها", dEn: "Change classification & rules", req: "BR-08" },
    { href: "/assets/types", perm: "asset.manage", ar: "أنواع الأصول", en: "Asset types", dAr: "تعريف أنواع الأصول وحقولها", dEn: "Asset type definitions", req: "BR-09" },
    { href: "/licenses/catalog", perm: "license.manage", ar: "كتالوج التراخيص", en: "License catalog", dAr: "البيانات الرئيسية للتراخيص", dEn: "License master data", req: "BR-13" },
    { href: "/hr", perm: "hr.view", ar: "دورة حياة الموظف", en: "Employee lifecycle", dAr: "التعيين والنقل وإنهاء الخدمة", dEn: "Onboarding, transfer & offboarding", req: "BR-11" },
    { href: "/tasks", perm: "itask.manage", ar: "مهام IT", en: "IT tasks", dAr: "المهام الدورية وعبء العمل", dEn: "Recurring tasks & workload", req: "BR-12" },
    { href: "/admin/users", perm: "admin.users.manage", ar: "المستخدمون والأدوار", en: "Users & roles", dAr: "الأدوار ومجموعات الاعتماد والفرق ومصفوفة الصلاحيات", dEn: "Roles, approver groups, teams & permission matrix", req: "BR-16-01" },
    { href: "/admin/settings", perm: "admin.settings", ar: "الإعدادات العامة", en: "System settings", dAr: "اللغة والتقويم والاحتفاظ وساعات العمل والمرفقات", dEn: "Calendar, retention, business hours, attachments", req: "BR-16-03" },
    { href: "/admin/audit", perm: "audit.view", ar: "سجل التدقيق", en: "Audit log", dAr: "بحث وتصدير مع الفروقات قبل/بعد", dEn: "Search & export with before/after diff", req: "BR-16-02" },
    { href: "/admin/release", perm: "admin.release", ar: "بوابة الإطلاق", en: "Release gate", dAr: "اختبارات الأمن والاستعادة قبل الإطلاق", dEn: "Security & recovery tests before release", req: "BR-16-04", badge: g.securityTestPassed && g.recoveryTestPassed ? "approved" : "pending" },
    { href: "/admin/jobs", perm: "admin.jobs", ar: "المهام المجدولة", en: "Scheduled jobs", dAr: "SLA والتذكيرات والاحتفاظ وإعادة المحاولة", dEn: "SLA, reminders, retention, retries", req: "BR-16" },
    { href: "/admin/data", perm: "admin.data", ar: "البيانات والنسخ", en: "Data & snapshots", dAr: "تنزيل نسخة واستعادة وإعادة ضبط بيانات العرض", dEn: "Snapshot download, restore & demo reset", req: "BR-16-04" },
    { href: "/integrations", perm: "integration.manage", ar: "التكاملات", en: "Integrations", dAr: "البريد والإشعارات ومفاتيح API", dEn: "Mail, notifications & API keys", req: "BR-14" },
  ];
  return (
    <div>
      <PageHeader code="16" title={t("الإدارة والإعدادات", "Administration")} subtitle={t("جميع شاشات التهيئة حسب صلاحياتك", "All configuration screens available to you")} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.filter((c) => can(user, c.perm)).map((c) => (
          <Link key={c.href} href={c.href} className="card block p-4 transition hover:border-brand-500">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-brand-700">{t(c.ar, c.en)}</span>
              {c.badge ? <Badge tone={c.badge}>{c.badge === "approved" ? t("جاهز", "Ready") : t("محجوب", "Blocked")}</Badge> : <Req ids={c.req} />}
            </div>
            <p className="mt-1 text-xs text-slate-500">{t(c.dAr, c.dEn)}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}

import { Tabs } from "@/components/ui";
import type { T } from "@/lib/i18n";

export function LicTabs({ t, active }: { t: T; active: string }) {
  return (
    <Tabs active={active} tabs={[
      { key: "dash", href: "/licenses", label: t("لوحة المتابعة", "Dashboard") },
      { key: "register", href: "/licenses/register", label: t("السجل", "Register") },
      { key: "requests", href: "/licenses/requests", label: t("الطلبات", "Requests") },
      { key: "recon", href: "/licenses/reconciliation", label: t("المطابقة والاستيراد", "Reconciliation & import") },
      { key: "reports", href: "/licenses/reports", label: t("التقارير", "Reports") },
      { key: "catalog", href: "/licenses/catalog", label: t("الإعداد والكتالوج", "Catalog & settings") },
    ]} />
  );
}

export function VenTabs({ t, active }: { t: T; active: string }) {
  return (
    <Tabs active={active} tabs={[
      { key: "vendors", href: "/vendors", label: t("الموردون", "Vendors") },
      { key: "tickets", href: "/vendors/tickets", label: t("تذاكر الموردين", "Vendor tickets") },
      { key: "contracts", href: "/vendors/contracts", label: t("العقود والتجديدات", "Contracts & renewals") },
      { key: "purchases", href: "/vendors/purchases", label: t("المشتريات ومراجع ERP", "Purchases & ERP refs") },
    ]} />
  );
}

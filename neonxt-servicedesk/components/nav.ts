/** Single source of navigation. `perm` is checked with can(); `any` = any of. */
export interface NavItem { href: string; ar: string; en: string; perm?: string; any?: string[]; module: string }
export interface NavSection { ar: string; en: string; items: NavItem[] }

export const NAV: NavSection[] = [
  { ar: "الخدمة الذاتية", en: "Self-service", items: [
    { href: "/", ar: "الرئيسية", en: "Home", module: "15" },
    { href: "/portal", ar: "بوابة الخدمات", en: "Service portal", perm: "portal.use", module: "01" },
    { href: "/my-requests", ar: "طلباتي", en: "My requests", perm: "portal.use", module: "01" },
    { href: "/my-profile", ar: "ملفي التقني", en: "My IT profile", module: "13" },
    { href: "/kb", ar: "قاعدة المعرفة", en: "Knowledge base", perm: "kb.read", module: "07" },
  ]},
  { ar: "عمليات ITSM", en: "ITSM operations", items: [
    { href: "/tickets", ar: "التذاكر وقوائم العمل", en: "Tickets & queues", any: ["ticket.work", "ticket.view.all"], module: "02" },
    { href: "/approvals", ar: "الموافقات المعلقة", en: "Pending approvals", perm: "approval.decide", module: "04" },
    { href: "/incidents", ar: "الحوادث", en: "Incidents", any: ["incident.manage", "ticket.view.all"], module: "06" },
    { href: "/problems", ar: "المشكلات", en: "Problems", any: ["problem.manage", "ticket.view.all"], module: "07" },
    { href: "/changes", ar: "التغييرات", en: "Changes", any: ["change.request", "change.view", "ticket.view.all"], module: "08" },
  ]},
  { ar: "الأصول والبنية", en: "Assets & infrastructure", items: [
    { href: "/assets", ar: "سجل الأصول", en: "Asset register", perm: "asset.view", module: "09" },
    { href: "/custody", ar: "العهد والتسليم", en: "Custody & handover", any: ["custody.manage", "asset.view"], module: "09" },
    { href: "/inventory", ar: "المخزون", en: "Inventory", any: ["inventory.manage", "asset.view"], module: "09" },
    { href: "/cmdb", ar: "عناصر التكوين والمراقبة", en: "CMDB & monitoring", perm: "cmdb.view", module: "10" },
  ]},
  { ar: "الموظفون والأعمال", en: "Workforce & work", items: [
    { href: "/hr", ar: "دورة حياة الموظف", en: "Employee lifecycle", perm: "hr.view", module: "11" },
    { href: "/tasks", ar: "مهام IT وعبء العمل", en: "IT tasks & workload", any: ["task.work", "itask.manage"], module: "12" },
  ]},
  { ar: "الموردون والتراخيص", en: "Vendors & licenses", items: [
    { href: "/vendors", ar: "الموردون والعقود", en: "Vendors & contracts", perm: "vendor.view", module: "13" },
    { href: "/licenses", ar: "التراخيص", en: "Licenses", perm: "license.view", module: "13" },
  ]},
  { ar: "المنصة", en: "Platform", items: [
    { href: "/reports", ar: "التقارير ولوحات المتابعة", en: "Reports & dashboards", any: ["reports.view.own", "reports.view"], module: "15" },
    { href: "/integrations", ar: "التكاملات", en: "Integrations", any: ["integration.manage", "admin.view"], module: "14" },
    { href: "/admin", ar: "الإدارة والإعدادات", en: "Administration", any: ["catalog.manage", "admin.view", "audit.view"], module: "16" },
  ]},
];

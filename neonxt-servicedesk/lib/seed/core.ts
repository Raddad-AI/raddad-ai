/**
 * Core seed: organisation, demo users for the 6 BRD roles, settings, SLA policies,
 * service catalog (23 launch templates – BRD §17) and the approval matrix (BRD §18).
 * Seed files receive DB helpers and must not import lib/db.
 */
import type { DbHelpers } from "../db";
import type { FieldDef, FieldOption } from "../modules/forms";
import type { TaskTemplate } from "../modules/catalog";

const NOW = () => new Date().toISOString();

export function seedCore(h: DbHelpers) {
  const { col } = h;
  // ------------------------------------------------------------------ org
  col("branches").push(
    { id: "BR-RUH", nameAr: "الرياض", nameEn: "Riyadh", city: "Riyadh" },
    { id: "BR-JED", nameAr: "جدة", nameEn: "Jeddah", city: "Jeddah" },
    { id: "BR-DMM", nameAr: "الدمام", nameEn: "Dammam", city: "Dammam" },
  );
  col("departments").push(
    { id: "D-IT", nameAr: "تقنية المعلومات", nameEn: "Information Technology", costCenter: "CC-100", isIT: true },
    { id: "D-OPS", nameAr: "العمليات", nameEn: "Operations", costCenter: "CC-200" },
    { id: "D-DT", nameAr: "التحول الرقمي", nameEn: "Digital Transformation", costCenter: "CC-210" },
    { id: "D-CR", nameAr: "علاقات العملاء", nameEn: "Customer Relations", costCenter: "CC-220" },
    { id: "D-FIN", nameAr: "المالية", nameEn: "Finance", costCenter: "CC-300" },
    { id: "D-HR", nameAr: "الموارد البشرية", nameEn: "Human Resources", costCenter: "CC-310" },
    { id: "D-SALES", nameAr: "مبيعات الشركات", nameEn: "Corporate Sales", costCenter: "CC-400" },
    { id: "D-UW", nameAr: "الاكتتاب", nameEn: "Underwriting", costCenter: "CC-410" },
  );
  const U = (id: string, nameAr: string, nameEn: string, roles: string[], dept: string, extra: Record<string, any> = {}) => ({
    id, username: id.replace("u-", ""), nameAr, nameEn, email: `${id.replace("u-", "")}@bcare.example`,
    employeeNo: "E" + (1000 + col("users").length + 1), roles, departmentId: dept, branchId: "BR-RUH", teamIds: [],
    jobTitle: extra.jobTitle ?? "Employee", costCenter: "", approverGroups: [], status: "active", hireDate: "2022-01-01", ...extra,
  });
  const users = [
    U("u-admin", "مسؤول النظام", "System Administrator", ["admin"], "D-IT", { jobTitle: "System Administrator" }),
    U("u-itmgr", "عبدالرحمن الحربي", "Abdulrahman Alharbi", ["manager", "approver"], "D-IT", { jobTitle: "IT Director", approverGroups: ["it_manager"] }),
    U("u-supmgr", "فهد القحطاني", "Fahad Alqahtani", ["manager", "specialist"], "D-IT", { jobTitle: "Service Desk Lead", managerId: "u-itmgr" }),
    U("u-infmgr", "ماجد العتيبي", "Majed Alotaibi", ["manager", "specialist"], "D-IT", { jobTitle: "Infrastructure Lead", managerId: "u-itmgr" }),
    U("u-sp1", "سعد الدوسري", "Saad Aldosari", ["specialist"], "D-IT", { jobTitle: "IT Support Specialist", managerId: "u-supmgr" }),
    U("u-sp2", "نورة الشهري", "Noura Alshehri", ["specialist"], "D-IT", { jobTitle: "IT Support Specialist", managerId: "u-supmgr", branchId: "BR-JED" }),
    U("u-sp3", "تركي المطيري", "Turki Almutairi", ["specialist"], "D-IT", { jobTitle: "Network Engineer", managerId: "u-infmgr" }),
    U("u-sp4", "ريم الزهراني", "Reem Alzahrani", ["specialist"], "D-IT", { jobTitle: "Systems Engineer", managerId: "u-infmgr" }),
    U("u-cyber", "حصة السبيعي", "Hessa Alsubaie", ["specialist", "approver"], "D-IT", { jobTitle: "Cyber Security Lead", approverGroups: ["cyber_security"], managerId: "u-itmgr" }),
    U("u-fin", "خالد الغامدي", "Khalid Alghamdi", ["approver", "requester"], "D-FIN", { jobTitle: "Finance Manager", approverGroups: ["finance"] }),
    U("u-ceo", "سلمان الراشد", "Salman Alrashed", ["approver", "requester"], "D-FIN", { jobTitle: "CFO", approverGroups: ["executive"] }),
    U("u-owner", "منى العنزي", "Mona Alanazi", ["approver", "requester"], "D-DT", { jobTitle: "Systems & Data Owner", approverGroups: ["service_owner", "system_owner", "data_owner", "project_owner"] }),
    U("u-linemgr", "مبارك الجيعثن", "Mubarak Aljayathen", ["requester", "approver"], "D-OPS", { jobTitle: "Operations Manager" }),
    U("u-emp1", "عامر العلياني", "Amer Alaliani", ["requester"], "D-OPS", { jobTitle: "Operations Analyst", managerId: "u-linemgr" }),
    U("u-emp2", "البتول الجيدان", "Albatul Aljedan", ["requester"], "D-DT", { jobTitle: "Business Analyst", managerId: "u-owner", branchId: "BR-JED" }),
    U("u-emp3", "سارة القرني", "Sara Alqarni", ["requester"], "D-CR", { jobTitle: "Customer Care Officer", managerId: "u-linemgr", branchId: "BR-DMM" }),
    U("u-hr", "هيا الدوسري", "Haya Aldosari", ["requester"], "D-HR", { jobTitle: "HR Business Partner", approverGroups: ["hr"] }),
    U("u-audit", "مراجع داخلي", "Internal Auditor", ["auditor"], "D-FIN", { jobTitle: "Internal Auditor" }),
  ];
  for (const u of users) {
    u.costCenter = (col("departments").find((d: any) => d.id === u.departmentId) as any).costCenter;
    col("users").push(u as any);
  }
  col("teams").push(
    { id: "TEAM-SUP", nameAr: "الدعم الفني ومكتب الخدمة", nameEn: "Service Desk & Support", managerId: "u-supmgr", memberIds: ["u-sp1", "u-sp2", "u-supmgr"] },
    { id: "TEAM-INF", nameAr: "البنية التحتية والشبكات", nameEn: "Infrastructure & Network", managerId: "u-infmgr", memberIds: ["u-sp3", "u-sp4", "u-infmgr"] },
    { id: "TEAM-SEC", nameAr: "الأمن السيبراني", nameEn: "Cyber Security", managerId: "u-itmgr", memberIds: ["u-cyber"] },
  );
  for (const t of col("teams") as any[]) for (const m of t.memberIds) (col("users").find((u: any) => u.id === m) as any).teamIds.push(t.id);

  // ------------------------------------------------------------------ settings
  col("settings").push({
    id: "settings",
    priorityMatrix: {
      High: { High: "Critical", Medium: "High", Low: "Normal" },
      Medium: { High: "High", Medium: "Normal", Low: "Low" },
      Low: { High: "Normal", Medium: "Low", Low: "Low" },
    },
    reopenWindowDays: 7,
    maxReopens: 2,
    autoCloseResolvedDays: 3,
    attachmentMaxMb: 10,
    attachmentAllowedExt: ["pdf", "png", "jpg", "jpeg", "gif", "txt", "log", "csv", "xlsx", "xls", "docx", "doc", "pptx", "zip", "msg", "eml"],
    calendar: "gregory",
    retentionYears: 7,
    businessHours: { workDays: [0, 1, 2, 3, 4], start: "08:00", end: "17:00", tzOffsetMin: 180, holidays: [] },
    allowedEmailDomains: ["bcare.example"],
    supportMailbox: "servicedesk@bcare.example",
    otp: { ttlMinutes: 10, maxAttempts: 5, maxResends: 3, resendCooldownSec: 60 },
    custodyReminderHours: 24,
    integrationMaxRetries: 3,
    releaseGate: { securityTestPassed: false, recoveryTestPassed: false },
  });

  // ------------------------------------------------------------------ SLA
  col("slaPolicies").push(
    {
      id: "SLA-STD", nameAr: "الطلبات القياسية (ساعات العمل)", nameEn: "Standard requests (business hours)", businessHours: true, pauseStatuses: ["Pending"],
      targets: { Critical: { responseMin: 15, resolutionMin: 240 }, High: { responseMin: 30, resolutionMin: 480 }, Normal: { responseMin: 120, resolutionMin: 1620 }, Low: { responseMin: 240, resolutionMin: 2700 } },
    },
    {
      id: "SLA-INC", nameAr: "الحوادث (24×7)", nameEn: "Incidents (24x7)", businessHours: false, pauseStatuses: ["Pending"],
      targets: { Critical: { responseMin: 15, resolutionMin: 240 }, High: { responseMin: 30, resolutionMin: 480 }, Normal: { responseMin: 120, resolutionMin: 1440 }, Low: { responseMin: 240, resolutionMin: 2880 } },
    },
    {
      id: "SLA-CHG", nameAr: "التغييرات", nameEn: "Changes", businessHours: true, pauseStatuses: ["Pending"],
      targets: { Critical: { responseMin: 30, resolutionMin: 480 }, High: { responseMin: 60, resolutionMin: 1620 }, Normal: { responseMin: 240, resolutionMin: 2700 }, Low: { responseMin: 480, resolutionMin: 5400 } },
    },
  );

  // ------------------------------------------------------------------ catalog
  const cats: [string, string, string][] = [
    ["CAT-ACCESS", "الصلاحيات والوصول", "Access"], ["CAT-NET", "الشبكات", "Network"], ["CAT-INFRA", "البنية التحتية", "Infrastructure"],
    ["CAT-DATA", "البيانات", "Data"], ["CAT-HW", "الأجهزة", "Hardware"], ["CAT-EMAIL", "البريد الإلكتروني", "Email"],
    ["CAT-ITINF", "تغييرات البنية التقنية", "IT Infrastructure"], ["CAT-SUP", "الدعم الفني", "Support"], ["CAT-CLOUD", "السحابة", "Cloud"],
    ["CAT-PROC", "المشتريات", "Procurement"], ["CAT-MAINT", "الصيانة", "Maintenance"], ["CAT-HR", "الموارد البشرية", "HR"],
    ["CAT-LIC", "التراخيص", "Licenses"],
  ];
  cats.forEach(([id, ar, en], i) => col("categories").push({ id, nameAr: ar, nameEn: en, active: true, order: i + 1 }));
  col("categories").push(
    { id: "CAT-ACCESS-VPN", nameAr: "VPN", nameEn: "VPN", parentId: "CAT-ACCESS", active: true, order: 100 },
    { id: "CAT-ACCESS-SYS", nameAr: "حسابات الأنظمة", nameEn: "System accounts", parentId: "CAT-ACCESS", active: true, order: 101 },
  );

  for (const def of TEMPLATES) {
    const { fields, tasks, approval, team, sla, impact, urgency, ...t } = def;
    col("templates").push({ ...t, active: true, currentVersion: 1, audienceRoles: def.audienceRoles ?? [], audienceDepartmentIds: [] } as any);
    col("templateVersions").push({
      id: `TV-${t.id}-1`, templateId: t.id, version: 1, status: "published", fields, teamId: team, slaPolicyId: sla ?? "SLA-STD",
      requiresApproval: approval, taskTemplates: tasks ?? [], defaultImpact: impact ?? "Medium", defaultUrgency: urgency ?? "Medium",
      createdAt: NOW(), createdById: "u-admin", publishedAt: NOW(), publishedById: "u-admin",
    } as any);
  }

  // ------------------------------------------------------------------ approval matrix (§18) – an example, fully editable
  const LM = { type: "line_manager" };
  const G = (value: string) => ({ type: "group", value });
  const st = (nameAr: string, nameEn: string, approvers: any[], mode = "all", extra: any = {}) => ({ nameAr, nameEn, approvers, mode, deadlineHours: 24, reminderHours: 8, escalateToGroup: "it_manager", ...extra });
  const rules = [
    { id: "APRULE-VPN-PROD", nameAr: "VPN – بيئة الإنتاج", nameEn: "VPN / Production", order: 10, templateKeys: ["access-vpn-new"], conditions: [{ field: "environment", op: "eq", value: "Production" }],
      stages: [st("المدير المباشر", "Line Manager", [LM]), st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("الأمن السيبراني", "Cyber Security", [G("cyber_security")])] },
    { id: "APRULE-VPN", nameAr: "VPN – غير الإنتاج والتمديد", nameEn: "VPN / non-production & extend", order: 20, templateKeys: ["access-vpn-new", "access-vpn-extend"], conditions: [],
      stages: [st("المدير المباشر", "Line Manager", [LM]), st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
    { id: "APRULE-VPN-REVOKE", nameAr: "إلغاء VPN", nameEn: "VPN revoke", order: 21, templateKeys: ["access-vpn-revoke"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
    { id: "APRULE-SYS-ADMIN", nameAr: "حساب نظام بصلاحية Admin", nameEn: "System account – Admin level", order: 25, templateKeys: ["access-system-account"], conditions: [{ field: "accessLevel", op: "eq", value: "Admin" }],
      stages: [st("المدير المباشر", "Line Manager", [LM]), st("مالك النظام + الأمن السيبراني (متوازي)", "System owner + Cyber (parallel)", [G("system_owner"), G("cyber_security")], "all")] },
    { id: "APRULE-SYS", nameAr: "حساب نظام", nameEn: "System account", order: 26, templateKeys: ["access-system-account"], conditions: [],
      stages: [st("المدير المباشر", "Line Manager", [LM]), st("مالك النظام", "System owner", [G("system_owner")])] },
    { id: "APRULE-IPWL", nameAr: "IP Whitelist", nameEn: "IP Whitelist", order: 30, templateKeys: ["access-ip-whitelist"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("الأمن السيبراني", "Cyber Security", [G("cyber_security")])] },
    { id: "APRULE-FW", nameAr: "قاعدة جدار ناري", nameEn: "Firewall rule", order: 31, templateKeys: ["network-firewall"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("الأمن السيبراني", "Cyber Security", [G("cyber_security")])] },
    { id: "APRULE-DNS-SSL", nameAr: "DNS و SSL", nameEn: "DNS & SSL", order: 32, templateKeys: ["infra-dns", "infra-ssl"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
    { id: "APRULE-HOSTING", nameAr: "استضافة موقع", nameEn: "Web hosting", order: 33, templateKeys: ["infra-web-hosting"], conditions: [],
      stages: [st("مالك المشروع", "Project owner", [G("project_owner")]), st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
    { id: "APRULE-DATA", nameAr: "نقل بيانات آمن", nameEn: "Secure data transfer", order: 34, templateKeys: ["data-secure-transfer"], conditions: [],
      stages: [st("مالك البيانات", "Data owner", [G("data_owner")]), st("الأمن السيبراني", "Cyber Security", [G("cyber_security")])] },
    { id: "APRULE-HW-PURCHASE", nameAr: "جهاز يتطلب شراء", nameEn: "Hardware requiring purchase", order: 39, templateKeys: ["hw-laptop"], conditions: [{ field: "purchaseNeeded", op: "eq", value: "true" }],
      stages: [st("المدير المباشر", "Line Manager", [LM]), st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("المالية", "Finance", [G("finance")])] },
    { id: "APRULE-HW", nameAr: "طلب جهاز متاح", nameEn: "Available device request", order: 40, templateKeys: ["hw-laptop", "hw-monitor"], conditions: [],
      stages: [st("المدير المباشر", "Line Manager", [LM]), st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
    { id: "APRULE-IT", nameAr: "موافقة تقنية المعلومات", nameEn: "IT approval", order: 41, templateKeys: ["hw-ip-phone", "email-new-mailbox", "email-license"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
    { id: "APRULE-PROC-HIGH", nameAr: "شراء بقيمة عالية", nameEn: "Purchase – high value", order: 49, templateKeys: ["procurement-purchase"], conditions: [{ field: "estimatedCost", op: "gte", value: 50000 }],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("المالية", "Finance", [G("finance")]), st("المعتمد المخول", "Authorized approver", [G("executive")])] },
    { id: "APRULE-PROC", nameAr: "طلب شراء", nameEn: "Purchase request", order: 50, templateKeys: ["procurement-purchase"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("المالية", "Finance", [G("finance")])] },
    { id: "APRULE-BACKUP", nameAr: "استعادة نسخة احتياطية", nameEn: "Backup restore", order: 51, templateKeys: ["cloud-backup-restore"], conditions: [],
      stages: [st("مالك الخدمة", "Service owner", [G("service_owner")]), st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
    { id: "APRULE-CHANGE", nameAr: "تغيير بنية تقنية", nameEn: "Infrastructure change", order: 60, templateKeys: ["it-config-change"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
  ];
  for (const r of rules) col("approvalRules").push({ ...r, active: true, version: 1, history: [], updatedAt: NOW() } as any);

  // ------------------------------------------------------------------ automation (BR-05-04 example)
  col("automationRules").push(
    { id: "AUTO-NET", nameAr: "توجيه أعطال الشبكة لفريق البنية", nameEn: "Route network incidents to Infrastructure", order: 10, enabled: true, trigger: "created",
      conditionMode: "or", conditions: [{ field: "templateKey", op: "eq", value: "support-network" }, { field: "formData.category", op: "eq", value: "Network" }],
      actions: [{ type: "set_team", value: "TEAM-INF" }, { type: "add_tag", value: "network" }], stopProcessing: false, updatedAt: "2025-01-01T00:00:00.000Z", testedAt: "2025-01-01T00:00:01.000Z", runs: 0 },
    { id: "AUTO-CRIT", nameAr: "إشعار الفريق بالتذاكر الحرجة", nameEn: "Notify team on critical tickets", order: 20, enabled: true, trigger: "created",
      conditionMode: "and", conditions: [{ field: "priority", op: "eq", value: "Critical" }],
      actions: [{ type: "notify_team" }, { type: "add_tag", value: "critical" }], stopProcessing: false, updatedAt: "2025-01-01T00:00:00.000Z", testedAt: "2025-01-01T00:00:01.000Z", runs: 0 },
  );
}

// ==================================================================== template definitions (§17)
const o = (values: string[], parent?: string): FieldOption[] => values.map((v) => ({ value: v, labelAr: AR[v] ?? v, labelEn: v, parent }));
const AR: Record<string, string> = {
  Production: "الإنتاج", Test: "الاختبار", Development: "التطوير", Standard: "قياسي", Admin: "مسؤول", Vendor: "مورد", Read: "قراءة", Write: "كتابة",
  High: "عالٍ", Medium: "متوسط", Low: "منخفض", User: "مستخدم", Shared: "مشترك", Hardware: "أجهزة", Software: "برمجيات", Network: "شبكة", Email: "بريد",
  Printer: "طابعة", Access: "صلاحيات", Internet: "الإنترنت", Telephony: "الهاتف", WiFi: "الشبكة اللاسلكية", Original: "الموقع الأصلي", Alternate: "موقع بديل",
  Public: "عام", Internal: "داخلي", Confidential: "سري", Restricted: "مقيد", Daily: "يومي", Weekly: "أسبوعي", Monthly: "شهري", "One-time": "مرة واحدة",
  Riyadh: "الرياض", Jeddah: "جدة", Dammam: "الدمام", Normal: "عادي", Emergency: "طارئ",
};
const LEVELS = o(["High", "Medium", "Low"]);
const F = {
  text: (key: string, ar: string, en: string, required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "text", required, ...extra }),
  area: (key: string, ar: string, en: string, required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "textarea", required, ...extra }),
  sel: (key: string, ar: string, en: string, options: FieldOption[], required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "select", required, options, ...extra }),
  date: (key: string, ar: string, en: string, required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "date", required, ...extra }),
  dt: (key: string, ar: string, en: string, required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "datetime", required, ...extra }),
  num: (key: string, ar: string, en: string, required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "number", required, ...extra }),
  cidr: (key: string, ar: string, en: string, required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "cidr", required, ...extra }),
  user: (key: string, ar: string, en: string, required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "user", required, ...extra }),
  chk: (key: string, ar: string, en: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "checkbox", ...extra }),
  hr: (key: string, ar: string, en: string, prefill: FieldDef["prefill"]): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "readonly", prefill }),
};
const HR_FIELDS: FieldDef[] = [F.hr("empName", "الموظف", "Employee", "name"), F.hr("empNo", "الرقم الوظيفي", "Employee no.", "employeeNo"), F.hr("empDept", "الإدارة", "Department", "department"), F.hr("empBranch", "الفرع", "Branch", "branch")];
const T = (key: string, ar: string, en: string, teamId?: string, dependsOn: string[] = [], extra: Partial<TaskTemplate> = {}): TaskTemplate => ({ key, titleAr: ar, titleEn: en, teamId, dependsOn, ...extra });

interface TplDef {
  id: string; key: string; kind: "request" | "incident" | "change"; categoryId: string; subcategoryId?: string; nameAr: string; nameEn: string;
  descriptionAr?: string; descriptionEn?: string; fields: FieldDef[]; tasks?: TaskTemplate[]; approval: boolean; team: string; sla?: string;
  impact?: string; urgency?: string; module?: string; audienceRoles?: string[];
}

const TEMPLATES: TplDef[] = [
  { id: "SVC-01", key: "access-vpn-new", kind: "request", categoryId: "CAT-ACCESS", subcategoryId: "CAT-ACCESS-VPN", nameAr: "صلاحية VPN جديدة", nameEn: "New VPN access", approval: true, team: "TEAM-SEC",
    fields: [...HR_FIELDS, F.user("beneficiary", "المستفيد", "Beneficiary"), F.sel("profile", "الملف", "Profile", o(["Standard", "Admin", "Vendor"])), F.sel("environment", "البيئة", "Environment", o(["Production", "Test", "Development"])),
      F.text("targetSystem", "النظام المستهدف", "Target system", true, { showIf: [{ field: "environment", op: "eq", value: "Production" }] }),
      F.date("start", "تاريخ البداية", "Start date"), F.date("expiry", "تاريخ النهاية", "Expiry date", true, { afterField: "start" }), F.area("justification", "المبرر", "Justification")],
    tasks: [T("create", "إنشاء صلاحية VPN", "Create VPN profile", "TEAM-SEC", [], { checklist: ["Profile created", "MFA enforced"], evidenceRequired: true }), T("notify", "إبلاغ المستفيد بالإعدادات", "Send configuration to beneficiary", "TEAM-SUP", ["create"])] },
  { id: "SVC-02", key: "access-vpn-extend", kind: "request", categoryId: "CAT-ACCESS", subcategoryId: "CAT-ACCESS-VPN", nameAr: "تمديد صلاحية VPN", nameEn: "Extend VPN access", approval: true, team: "TEAM-SEC",
    fields: [...HR_FIELDS, F.sel("existingAccess", "الصلاحية الحالية (النشطة فقط)", "Current active access", o(["VPN-Standard", "VPN-Admin", "VPN-Vendor"])), F.date("newExpiry", "تاريخ النهاية الجديد", "New expiry date"), F.area("justification", "المبرر", "Justification")],
    tasks: [T("extend", "تمديد الصلاحية", "Extend access", "TEAM-SEC", [], { evidenceRequired: true })] },
  { id: "SVC-03", key: "access-vpn-revoke", kind: "request", categoryId: "CAT-ACCESS", subcategoryId: "CAT-ACCESS-VPN", nameAr: "إلغاء صلاحية VPN", nameEn: "Revoke VPN access", approval: true, team: "TEAM-SEC",
    fields: [...HR_FIELDS, F.sel("existingAccess", "الصلاحية الحالية", "Current access", o(["VPN-Standard", "VPN-Admin", "VPN-Vendor"])), F.area("reason", "سبب الإلغاء", "Revocation reason"), F.date("effectiveDate", "تاريخ السريان", "Effective date")],
    tasks: [T("revoke", "إلغاء الصلاحية", "Revoke access", "TEAM-SEC", [], { evidenceRequired: true })] },
  { id: "SVC-04", key: "access-system-account", kind: "request", categoryId: "CAT-ACCESS", subcategoryId: "CAT-ACCESS-SYS", nameAr: "حساب نظام", nameEn: "System account", approval: true, team: "TEAM-SUP",
    fields: [...HR_FIELDS, F.user("employee", "الموظف", "Employee"), F.sel("system", "النظام", "System", o(["ERP", "CRM", "Claims", "Policy Admin", "BI"])),
      F.sel("accessLevel", "مستوى الصلاحية", "Access level", [...o(["Read", "Write"], "ERP"), ...o(["Admin"], "ERP"), ...o(["Read", "Write", "Admin"], "CRM"), ...o(["Read", "Write"], "Claims"), ...o(["Read", "Write", "Admin"], "Policy Admin"), ...o(["Read"], "BI")], true, { dependsOn: "system" }),
      F.area("adminJustification", "مبرر صلاحية Admin", "Admin justification", true, { showIf: [{ field: "accessLevel", op: "eq", value: "Admin" }] }), F.area("reason", "السبب", "Reason")],
    tasks: [T("provision", "إنشاء الحساب ومنح الصلاحية", "Provision account", "TEAM-SUP", [], { evidenceRequired: true })] },
  { id: "SVC-05", key: "access-ip-whitelist", kind: "request", categoryId: "CAT-ACCESS", nameAr: "إضافة IP للقائمة البيضاء", nameEn: "IP whitelist", approval: true, team: "TEAM-INF",
    fields: [F.cidr("sourceIp", "عنوان المصدر IP/CIDR", "Source IP/CIDR"), F.text("target", "الهدف", "Target"), F.sel("environment", "البيئة", "Environment", o(["Production", "Test", "Development"])),
      F.num("port", "المنفذ", "Port", true, { min: 1, max: 65535 }), F.area("purpose", "الغرض", "Purpose"), F.date("expiry", "تاريخ الانتهاء", "Expiry")],
    tasks: [T("apply", "تطبيق القاعدة", "Apply whitelist", "TEAM-INF", [], { evidenceRequired: true }), T("verify", "التحقق", "Verify connectivity", "TEAM-INF", ["apply"])] },
  { id: "SVC-06", key: "network-firewall", kind: "request", categoryId: "CAT-NET", nameAr: "قاعدة جدار ناري", nameEn: "Firewall rule", approval: true, team: "TEAM-INF",
    fields: [F.cidr("source", "المصدر", "Source"), F.cidr("destination", "الوجهة", "Destination"), F.sel("protocol", "البروتوكول", "Protocol", o(["TCP", "UDP", "ICMP", "Any"])),
      F.text("ports", "المنافذ", "Ports", true, { showIf: [{ field: "protocol", op: "in", value: ["TCP", "UDP"] }], pattern: "^[0-9,\\- ]+$" }), F.dt("window", "نافذة التنفيذ", "Execution window"), F.area("reason", "السبب", "Reason")],
    tasks: [T("implement", "تنفيذ القاعدة", "Implement rule", "TEAM-INF", [], { checklist: ["Backup config", "Apply rule", "Log change"], evidenceRequired: true }), T("test", "اختبار القاعدة", "Test rule", "TEAM-INF", ["implement"], { evidenceRequired: true })] },
  { id: "SVC-07", key: "infra-dns", kind: "request", categoryId: "CAT-INFRA", nameAr: "سجل DNS", nameEn: "DNS record", approval: true, team: "TEAM-INF",
    fields: [F.text("domain", "النطاق", "Domain", true, { pattern: "^[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$" }), F.sel("recordType", "نوع السجل", "Record type", o(["A", "CNAME", "MX", "TXT"])), F.text("name", "الاسم", "Name"),
      F.cidr("valueIp", "عنوان IP", "IP address", true, { showIf: [{ field: "recordType", op: "eq", value: "A" }] }),
      F.text("valueHost", "اسم المضيف", "Target host", true, { showIf: [{ field: "recordType", op: "eq", value: "CNAME" }] }),
      F.text("value", "القيمة", "Value", true, { showIf: [{ field: "recordType", op: "in", value: ["MX", "TXT"] }] }), F.num("ttl", "TTL", "TTL", true, { min: 60, max: 86400 })],
    tasks: [T("apply", "إنشاء السجل", "Create record", "TEAM-INF", [], { evidenceRequired: true })] },
  { id: "SVC-08", key: "infra-web-hosting", kind: "request", categoryId: "CAT-INFRA", nameAr: "استضافة موقع", nameEn: "Web hosting", approval: true, team: "TEAM-INF",
    fields: [F.text("project", "المشروع", "Project"), F.text("domain", "النطاق", "Domain"), F.sel("hostingType", "نوع الاستضافة", "Hosting type", o(["Static", "Application", "Container"])),
      F.sel("os", "نظام التشغيل", "OS", o(["Linux", "Windows"]), true, { showIf: [{ field: "hostingType", op: "neq", value: "Static" }] }),
      F.sel("db", "قاعدة البيانات", "Database", o(["None", "PostgreSQL", "SQL Server", "MySQL"]), true, { showIf: [{ field: "hostingType", op: "eq", value: "Application" }] }),
      F.sel("traffic", "حجم الحركة", "Traffic", o(["Low", "Medium", "High"])), F.date("dueDate", "التاريخ المطلوب", "Due date")],
    tasks: [T("provision", "تجهيز البيئة", "Provision environment", "TEAM-INF"), T("dns", "ربط النطاق", "Bind domain", "TEAM-INF", ["provision"])] },
  { id: "SVC-09", key: "infra-ssl", kind: "request", categoryId: "CAT-INFRA", nameAr: "شهادة SSL", nameEn: "SSL certificate", approval: true, team: "TEAM-INF",
    descriptionAr: "لا يُطلب المفتاح الخاص إطلاقًا.", descriptionEn: "The private key is never requested.",
    fields: [F.text("domain", "النطاق", "Domain"), F.sel("certificateType", "نوع الشهادة", "Certificate type", o(["Single", "Wildcard", "SAN"])),
      F.text("rootDomain", "النطاق الجذر", "Root domain", true, { showIf: [{ field: "certificateType", op: "eq", value: "Wildcard" }] }),
      F.area("sanList", "النطاقات الإضافية", "SAN entries", true, { showIf: [{ field: "certificateType", op: "eq", value: "SAN" }] }),
      F.date("expiry", "تاريخ الانتهاء الحالي", "Current expiry", false), F.text("csrReference", "مرجع CSR", "CSR reference")],
    tasks: [T("issue", "إصدار الشهادة", "Issue certificate", "TEAM-INF"), T("install", "تركيب الشهادة", "Install certificate", "TEAM-INF", ["issue"], { evidenceRequired: true })] },
  { id: "SVC-10", key: "data-secure-transfer", kind: "request", categoryId: "CAT-DATA", nameAr: "نقل بيانات آمن", nameEn: "Secure data transfer", approval: true, team: "TEAM-SEC",
    fields: [F.text("organization", "الجهة", "Organization"), F.sel("dataType", "تصنيف البيانات", "Data classification", o(["Public", "Internal", "Confidential", "Restricted"])),
      F.sel("encryption", "متطلبات الحماية", "Protection requirement", o(["PGP", "AES-256 at rest", "Both"]), true, { showIf: [{ field: "dataType", op: "in", value: ["Confidential", "Restricted"] }] }),
      F.sel("frequency", "التكرار", "Frequency", o(["One-time", "Daily", "Weekly", "Monthly"])), F.sel("protocol", "البروتوكول", "Protocol", o(["SFTP", "HTTPS", "AS2"])), F.text("volume", "الحجم", "Volume")],
    tasks: [T("setup", "تجهيز قناة النقل", "Set up transfer channel", "TEAM-SEC", [], { evidenceRequired: true })] },
  { id: "SVC-11", key: "hw-laptop", kind: "request", categoryId: "CAT-HW", nameAr: "جهاز محمول", nameEn: "Laptop", approval: true, team: "TEAM-SUP",
    fields: [...HR_FIELDS, F.sel("deviceType", "نوع الجهاز", "Device type", o(["Standard laptop", "Developer laptop", "MacBook"])),
      F.sel("spec", "المواصفات", "Specification", [...o(["i5 / 16GB / 512GB"], "Standard laptop"), ...o(["i7 / 32GB / 1TB", "i9 / 64GB / 2TB"], "Developer laptop"), ...o(["M3 / 16GB / 512GB", "M3 Pro / 36GB / 1TB"], "MacBook")], true, { dependsOn: "deviceType" }),
      F.chk("purchaseNeeded", "يتطلب شراء (غير متوفر بالمخزون)", "Requires purchase (not in stock)"), F.area("reason", "السبب", "Reason")],
    tasks: [T("stock", "التحقق من المخزون/الحجز", "Check stock / reserve device", "TEAM-SUP"), T("prepare", "تجهيز الجهاز", "Prepare & image device", "TEAM-SUP", ["stock"], { checklist: ["OS image", "Encryption", "Antivirus"] }),
      T("handover", "تسليم العهدة", "Custody handover", "TEAM-SUP", ["prepare"], { evidenceRequired: true })] },
  { id: "SVC-12", key: "hw-monitor", kind: "request", categoryId: "CAT-HW", nameAr: "شاشة", nameEn: "Monitor", approval: true, team: "TEAM-SUP",
    fields: [...HR_FIELDS, F.num("quantity", "الكمية", "Quantity", true, { min: 1, max: 3 }), F.sel("size", "الحجم", "Size", o(["24\"", "27\"", "32\""])), F.sel("type", "النوع", "Type", o(["Standard", "Curved", "4K"])), F.area("reason", "السبب", "Reason")],
    tasks: [T("issue", "صرف الشاشة وتسليم العهدة", "Issue monitor & handover", "TEAM-SUP", [], { evidenceRequired: true })] },
  { id: "SVC-13", key: "hw-ip-phone", kind: "request", categoryId: "CAT-HW", nameAr: "هاتف IP", nameEn: "IP phone", approval: true, team: "TEAM-INF",
    fields: [...HR_FIELDS, F.sel("location", "الموقع", "Location", o(["Riyadh", "Jeddah", "Dammam"])), F.sel("extensionRange", "نطاق التحويلة", "Extension range", [...o(["1000-1999"], "Riyadh"), ...o(["2000-2999"], "Jeddah"), ...o(["3000-3999"], "Dammam")], true, { dependsOn: "location" }),
      F.sel("deviceType", "نوع الجهاز", "Device type", o(["Desk phone", "Conference phone", "Softphone"]))],
    tasks: [T("configure", "تهيئة التحويلة والجهاز", "Configure extension & device", "TEAM-INF")] },
  { id: "SVC-14", key: "email-new-mailbox", kind: "request", categoryId: "CAT-EMAIL", nameAr: "صندوق بريد جديد", nameEn: "New mailbox", approval: true, team: "TEAM-SUP",
    fields: [...HR_FIELDS, F.sel("mailboxType", "نوع الصندوق", "Mailbox type", o(["User", "Shared"])), F.user("owner", "المالك", "Owner", true, { showIf: [{ field: "mailboxType", op: "eq", value: "Shared" }] }),
      F.area("members", "الأعضاء", "Members", true, { showIf: [{ field: "mailboxType", op: "eq", value: "Shared" }] }),
      F.sel("license", "الترخيص", "License", o(["Microsoft 365 E3", "Microsoft 365 Business Premium"]), true, { showIf: [{ field: "mailboxType", op: "eq", value: "User" }] }), F.area("reason", "السبب", "Reason")],
    tasks: [T("create", "إنشاء الصندوق", "Create mailbox", "TEAM-SUP", [], { evidenceRequired: true })] },
  { id: "SVC-15", key: "email-license", kind: "request", categoryId: "CAT-EMAIL", nameAr: "ترخيص بريد", nameEn: "Email license", approval: true, team: "TEAM-SUP", module: "13",
    fields: [...HR_FIELDS, F.sel("product", "المنتج", "Product", o(["Microsoft 365", "Exchange Online"])), F.sel("licenseType", "نوع الترخيص", "License type", [...o(["E3", "Business Premium", "Business Basic"], "Microsoft 365"), ...o(["Plan 1", "Plan 2"], "Exchange Online")], true, { dependsOn: "product" }), F.area("reason", "السبب", "Reason")],
    tasks: [T("assign", "تخصيص الترخيص والتحقق", "Assign license & verify", "TEAM-SUP", [], { evidenceRequired: true })] },
  { id: "SVC-16", key: "it-config-change", kind: "change", categoryId: "CAT-ITINF", nameAr: "تغيير تهيئة البنية التقنية", nameEn: "IT infrastructure configuration change", approval: true, team: "TEAM-INF", sla: "SLA-CHG",
    descriptionAr: "لا يشمل تطوير التطبيقات أو الكود أو CI/CD.", descriptionEn: "Excludes application development, code and CI/CD.",
    fields: [F.text("ci", "عنصر التكوين", "Configuration item"), F.sel("environment", "البيئة", "Environment", o(["Production", "Test", "Development"])), F.sel("changeType", "نوع التغيير", "Change type", o(["Standard", "Normal", "Emergency"])),
      F.sel("impact", "الأثر", "Impact", LEVELS), F.dt("windowStart", "بداية النافذة", "Window start"), F.dt("windowEnd", "نهاية النافذة", "Window end", true, { afterField: "windowStart" }), F.area("rollbackPlan", "خطة التراجع", "Rollback plan"), F.area("details", "التفاصيل", "Details")],
    tasks: [T("execute", "تنفيذ التغيير", "Execute change", "TEAM-INF", [], { evidenceRequired: true }), T("verify", "التحقق بعد التنفيذ", "Post-implementation verification", "TEAM-INF", ["execute"], { evidenceRequired: true })] },
  { id: "SVC-17", key: "support-incident", kind: "incident", categoryId: "CAT-SUP", nameAr: "الإبلاغ عن عطل تقني", nameEn: "Report a technical incident", approval: false, team: "TEAM-SUP", sla: "SLA-INC",
    fields: [...HR_FIELDS, F.sel("category", "التصنيف", "Category", o(["Hardware", "Software", "Network", "Email", "Printer", "Access"])), F.text("affectedService", "الخدمة المتأثرة", "Affected service"),
      F.sel("impact", "الأثر", "Impact", LEVELS), F.sel("urgency", "الاستعجال", "Urgency", LEVELS), F.area("description", "الوصف", "Description")] },
  { id: "SVC-18", key: "support-network", kind: "incident", categoryId: "CAT-SUP", nameAr: "عطل شبكة / اتصال", nameEn: "Network / telephony issue", approval: false, team: "TEAM-SUP", sla: "SLA-INC",
    fields: [...HR_FIELDS, F.sel("branch", "الفرع", "Branch", o(["Riyadh", "Jeddah", "Dammam"])), F.sel("service", "الخدمة", "Service", o(["Internet", "VPN", "Telephony", "WiFi"])),
      F.sel("device", "الجهاز", "Device", [...o(["Core switch RUH", "Firewall RUH", "WiFi controller RUH"], "Riyadh"), ...o(["Core switch JED", "Firewall JED"], "Jeddah"), ...o(["Core switch DMM"], "Dammam")], false, { dependsOn: "branch" }),
      F.sel("impact", "الأثر", "Impact", LEVELS), F.sel("urgency", "الاستعجال", "Urgency", LEVELS), F.area("symptoms", "الأعراض", "Symptoms")] },
  { id: "SVC-19", key: "cloud-backup-restore", kind: "request", categoryId: "CAT-CLOUD", nameAr: "استعادة نسخة احتياطية", nameEn: "Backup restore", approval: true, team: "TEAM-INF",
    fields: [F.text("service", "الخدمة", "Service"), F.dt("backupPoint", "نقطة النسخ", "Backup point"), F.sel("target", "الوجهة", "Target", o(["Original", "Alternate"])), F.sel("environment", "البيئة", "Environment", o(["Production", "Test"])),
      F.text("alternatePath", "المسار البديل", "Alternate path", true, { showIf: [{ field: "target", op: "eq", value: "Alternate" }] }), F.area("reason", "السبب", "Reason")],
    tasks: [T("restore", "تنفيذ الاستعادة", "Perform restore", "TEAM-INF", [], { evidenceRequired: true }), T("validate", "التحقق من البيانات", "Validate restored data", "TEAM-INF", ["restore"])] },
  { id: "SVC-20", key: "procurement-purchase", kind: "request", categoryId: "CAT-PROC", nameAr: "طلب شراء", nameEn: "Purchase request", approval: true, team: "TEAM-SUP",
    descriptionAr: "يُربط بطلب الشراء في ERP؛ لا يُنشأ نظام مالي موازٍ.", descriptionEn: "Linked to the ERP purchase request – no parallel finance system.",
    fields: [F.text("item", "الصنف", "Item"), F.num("quantity", "الكمية", "Quantity", true, { min: 1 }), F.num("estimatedCost", "التكلفة التقديرية (ر.س)", "Estimated cost (SAR)", true, { min: 0 }), F.text("project", "المشروع", "Project", false), F.area("reason", "السبب", "Reason")],
    tasks: [T("erp", "إنشاء طلب الشراء في ERP وربط المرجع", "Create ERP purchase request & link reference", "TEAM-SUP", [], { evidenceRequired: true }), T("receive", "استلام الصنف", "Receive item", "TEAM-SUP", ["erp"])] },
  { id: "SVC-21", key: "maintenance-preventive", kind: "request", categoryId: "CAT-MAINT", nameAr: "صيانة وقائية", nameEn: "Preventive maintenance", approval: false, team: "TEAM-SUP",
    fields: [F.sel("assetType", "نوع الأصل", "Asset type", o(["Laptop", "Printer", "Server", "UPS"])), F.text("asset", "الأصل", "Asset"), F.text("location", "الموقع", "Location"), F.date("schedule", "الموعد", "Scheduled date"),
      F.sel("checklistType", "قائمة الفحص", "Checklist", [...o(["Laptop health check"], "Laptop"), ...o(["Printer cleaning"], "Printer"), ...o(["Server patch & health", "Server hardware check"], "Server"), ...o(["Battery test"], "UPS")], true, { dependsOn: "assetType" })],
    tasks: [T("perform", "تنفيذ الصيانة", "Perform maintenance", "TEAM-SUP", [], { checklist: ["Inspect", "Clean", "Test"], evidenceRequired: true })] },
  { id: "SVC-22", key: "hr-onboarding", kind: "request", categoryId: "CAT-HR", nameAr: "تجهيز موظف جديد", nameEn: "Employee onboarding", approval: false, team: "TEAM-SUP", module: "11", audienceRoles: ["admin", "manager"],
    fields: [F.user("employee", "الموظف", "Employee"), F.text("job", "الوظيفة", "Job"), F.text("department", "الإدارة", "Department"), F.date("startDate", "تاريخ المباشرة", "Start date"),
      F.sel("profile", "ملف التجهيز", "Provisioning profile", o(["Standard", "Developer", "Finance", "Executive"]))],
    tasks: [T("ad", "إنشاء حساب AD", "Create AD account", "TEAM-SUP", [], { evidenceRequired: true }), T("mail", "إنشاء البريد", "Create mailbox", "TEAM-SUP", ["ad"]),
      T("license", "تخصيص التراخيص", "Assign licenses", "TEAM-SUP", ["ad"]), T("hardware", "التحقق من المخزون وتجهيز الجهاز", "Check inventory & prepare device", "TEAM-SUP"),
      T("handover", "تسليم العهدة", "Custody handover", "TEAM-SUP", ["hardware", "ad"], { evidenceRequired: true })] },
  { id: "SVC-23", key: "hr-offboarding", kind: "request", categoryId: "CAT-HR", nameAr: "إنهاء خدمة موظف", nameEn: "Employee offboarding", approval: false, team: "TEAM-SUP", module: "11", audienceRoles: ["admin", "manager"],
    fields: [F.user("employee", "الموظف", "Employee"), F.date("lastDay", "آخر يوم عمل", "Last working day"), F.area("accounts", "الحسابات والصلاحيات المسجلة", "Registered accounts & access", false), F.area("reason", "السبب", "Reason")],
    tasks: [T("disable", "تعطيل الدخول", "Disable access", "TEAM-SUP", [], { evidenceRequired: true }), T("licenses", "إلغاء التراخيص", "Revoke licenses", "TEAM-SUP", ["disable"]),
      T("assets", "استرجاع العهد", "Retrieve assets", "TEAM-SUP"), T("archive", "أرشفة البريد / مسح الجهاز بإذن منفصل", "Archive mailbox / authorized wipe", "TEAM-SUP", ["disable"], { evidenceRequired: true })] },
];

/**
 * ITSM seed (modules 06/07/08/10): CMDB with dependencies (incl. one unconfirmed link), monitoring
 * rules, and the 8 suggested change templates of BRD page 18 as published change types (each with
 * its catalog template, approval matrix and execution path). Seeds must not import lib/db.
 */
import type { DbHelpers } from "../db";
import type { FieldDef, FieldOption, Condition } from "../modules/forms";
import type { TaskTemplate } from "../modules/catalog";

const NOW = () => new Date().toISOString();
const o = (vals: string[], parent?: string): FieldOption[] => vals.map((v) => ({ value: v, labelAr: AR[v] ?? v, labelEn: v, parent }));
const AR: Record<string, string> = { Production: "الإنتاج", Test: "الاختبار", Development: "التطوير", High: "عالٍ", Medium: "متوسط", Low: "منخفض", Riyadh: "الرياض", Jeddah: "جدة", Dammam: "الدمام", Read: "قراءة", Write: "كتابة", Admin: "مسؤول", Standard: "قياسي", Vendor: "مورد", Daily: "يومي", Weekly: "أسبوعي", Monthly: "شهري", User: "مستخدم", Computer: "جهاز", Laptop: "جهاز محمول", Desktop: "جهاز مكتبي", Printer: "طابعة", "IP Phone": "هاتف IP" };
const f = (key: string, labelAr: string, labelEn: string, type: FieldDef["type"], required = true, extra: Partial<FieldDef> = {}): FieldDef => ({ key, labelAr, labelEn, type, required, ...extra });
const sel = (key: string, ar: string, en: string, opts: FieldOption[], required = true, extra: Partial<FieldDef> = {}) => f(key, ar, en, "select", required, { options: opts, ...extra });
const ENV = sel("environment", "البيئة", "Environment", o(["Production", "Test", "Development"]));
const IMPACT = sel("impact", "الأثر", "Impact", o(["High", "Medium", "Low"]));
const WINDOW = [f("windowStart", "بداية نافذة التنفيذ", "Window start", "datetime"), f("windowEnd", "نهاية نافذة التنفيذ", "Window end", "datetime", true, { afterField: "windowStart" })];
const ROLLBACK = f("rollbackPlan", "خطة التراجع", "Rollback plan", "textarea");
const G = (value: string) => ({ type: "group" as const, value });
const st = (nameAr: string, nameEn: string, approvers: any[], extra: any = {}) => ({ nameAr, nameEn, approvers, mode: "all", deadlineHours: 24, reminderHours: 8, escalateToGroup: "it_manager", ...extra });
const IT = st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]);
const CYBER = st("الأمن السيبراني", "Cyber Security", [G("cyber_security")]);
const OWNER = st("مالك الخدمة", "Service owner", [G("service_owner")]);
const TT = (key: string, ar: string, en: string, dependsOn: string[] = [], extra: Partial<TaskTemplate> = {}): TaskTemplate => ({ key, titleAr: ar, titleEn: en, teamId: "TEAM-INF", dependsOn, ...extra });
const STD_TASKS = [TT("backup", "أخذ نسخة احتياطية من الإعدادات", "Back up current configuration", [], { evidenceRequired: true }), TT("execute", "تنفيذ التغيير", "Execute change", ["backup"], { evidenceRequired: true }), TT("verify", "اختبار ما بعد التنفيذ", "Post-implementation test", ["execute"], { evidenceRequired: true })];
const CLOSURE = (pirRisk: string[] = ["High"]) => ({ requireExecutionResult: true, requireTestResult: true, requireEvidence: true, requireRollbackPlan: true, pirRisk });

interface Def {
  key: string; nameAr: string; nameEn: string; descriptionEn?: string; descriptionAr?: string; template?: string; classification: "Standard" | "Normal" | "Emergency";
  risk: "High" | "Medium" | "Low"; order: number; conditions?: Condition[]; conditionMode?: "and" | "or"; fields: FieldDef[]; stages: any[]; tasks?: TaskTemplate[];
  window?: { required: boolean; minLeadHours: number }; closure?: any; team?: string;
}

const DEFS: Def[] = [
  { key: "firewall", nameAr: "قاعدة جدار ناري / قائمة IP بيضاء", nameEn: "Firewall rule / IP whitelist", classification: "Normal", risk: "Medium", order: 20,
    descriptionEn: "Example: when the protocol is TCP/UDP the port field appears; closing requires the execution result.", descriptionAr: "مثال: عند اختيار TCP/UDP يظهر حقل المنفذ؛ لا يُغلق دون تسجيل نتيجة التنفيذ.",
    fields: [sel("firewall", "جدار الحماية", "Firewall", o(["FW-RUH-01", "FW-JED-01"])), ENV, f("source", "المصدر", "Source", "cidr"), f("destination", "الوجهة", "Destination", "cidr"),
      sel("protocol", "البروتوكول", "Protocol", o(["TCP", "UDP", "ICMP", "Any"])),
      f("port", "المنفذ", "Port", "text", false, { showIf: [{ field: "protocol", op: "in", value: ["TCP", "UDP"] }], requiredIf: [{ field: "protocol", op: "in", value: ["TCP", "UDP"] }], pattern: "^[0-9]{1,5}(-[0-9]{1,5})?(,[0-9]{1,5})*$" }),
      f("expiry", "تاريخ الانتهاء", "Expiry", "date", false), f("purpose", "الغرض", "Purpose", "textarea"), IMPACT, ...WINDOW, ROLLBACK],
    stages: [IT, CYBER], tasks: STD_TASKS },
  { key: "vpn-policy", nameAr: "تغيير سياسة VPN", nameEn: "VPN policy change", classification: "Normal", risk: "Medium", order: 20,
    fields: [sel("profile", "الملف", "Profile", o(["Standard", "Vendor", "Admin"])), ENV, f("networkRange", "نطاق الشبكة", "Network range", "cidr"), sel("accessLevel", "مستوى الوصول", "Access level", o(["Read", "Write", "Admin"])),
      f("effectiveDate", "تاريخ السريان", "Effective date", "date"), IMPACT, ...WINDOW, ROLLBACK],
    stages: [IT, CYBER], tasks: STD_TASKS },
  { key: "dns-ssl", nameAr: "سجل DNS / شهادة SSL", nameEn: "DNS record / SSL", classification: "Normal", risk: "Low", order: 20,
    fields: [f("domain", "النطاق", "Domain", "text"), sel("item", "العنصر", "Item", o(["DNS record", "SSL certificate"])),
      sel("recordType", "نوع السجل", "Record type", o(["A", "CNAME", "MX", "TXT"]), false, { showIf: [{ field: "item", op: "eq", value: "DNS record" }], requiredIf: [{ field: "item", op: "eq", value: "DNS record" }] }),
      f("value", "القيمة", "Value", "text", false, { showIf: [{ field: "item", op: "eq", value: "DNS record" }], requiredIf: [{ field: "item", op: "eq", value: "DNS record" }] }),
      f("ttl", "TTL", "TTL", "number", false, { showIf: [{ field: "item", op: "eq", value: "DNS record" }], min: 60 }),
      sel("certType", "نوع الشهادة", "Certificate type", o(["DV", "OV", "Wildcard"]), false, { showIf: [{ field: "item", op: "eq", value: "SSL certificate" }], requiredIf: [{ field: "item", op: "eq", value: "SSL certificate" }] }),
      f("certExpiry", "انتهاء الشهادة", "Certificate expiry", "date", false, { showIf: [{ field: "item", op: "eq", value: "SSL certificate" }] }),
      IMPACT, ...WINDOW, ROLLBACK],
    stages: [IT], tasks: STD_TASKS },
  { key: "dns-ssl-security", template: "chg-dns-ssl", nameAr: "DNS/SSL – شهادة Wildcard (أمن)", nameEn: "DNS/SSL – wildcard certificate (security review)", classification: "Normal", risk: "Medium", order: 10,
    conditions: [{ field: "certType", op: "eq", value: "Wildcard" }], fields: [], stages: [IT, CYBER], tasks: STD_TASKS },
  { key: "network-vlan", nameAr: "تغيير الشبكة / VLAN", nameEn: "Network / VLAN change", classification: "Normal", risk: "High", order: 20,
    fields: [sel("branch", "الفرع", "Branch", o(["Riyadh", "Jeddah", "Dammam"])), sel("switch", "المحول", "Switch", [...o(["Core switch RUH", "Access switch RUH-2F"], "Riyadh"), ...o(["Core switch JED"], "Jeddah"), ...o(["Core switch DMM"], "Dammam")], true, { dependsOn: "branch" }),
      f("vlanId", "رقم VLAN", "VLAN ID", "number", true, { min: 1, max: 4094 }), f("subnet", "الشبكة الفرعية", "Subnet", "cidr"), IMPACT, ...WINDOW, ROLLBACK],
    stages: [IT], tasks: STD_TASKS, closure: CLOSURE(["High", "Medium"]) },
  { key: "server-cloud", nameAr: "تغيير خادم / سحابة", nameEn: "Server / cloud change", classification: "Normal", risk: "Medium", order: 20,
    fields: [f("server", "الخادم / عنصر التكوين", "Server / CI", "text"), sel("os", "نظام التشغيل", "OS", o(["Windows Server 2022", "RHEL 9", "Ubuntu 22.04"])), sel("resource", "المورد", "Resource", o(["CPU", "RAM", "Storage", "Other"])),
      f("cpu", "عدد المعالجات", "CPU (vCPU)", "number", false, { showIf: [{ field: "resource", op: "eq", value: "CPU" }], requiredIf: [{ field: "resource", op: "eq", value: "CPU" }], min: 1 }),
      f("ram", "الذاكرة (GB)", "RAM (GB)", "number", false, { showIf: [{ field: "resource", op: "eq", value: "RAM" }], requiredIf: [{ field: "resource", op: "eq", value: "RAM" }], min: 1 }),
      f("storage", "التخزين (GB)", "Storage (GB)", "number", false, { showIf: [{ field: "resource", op: "eq", value: "Storage" }], requiredIf: [{ field: "resource", op: "eq", value: "Storage" }], min: 1 }),
      IMPACT, ...WINDOW, ROLLBACK],
    stages: [IT], tasks: STD_TASKS },
  { key: "server-cloud-high", template: "chg-server-cloud", nameAr: "خادم / سحابة – أثر عالٍ (مالك الخدمة)", nameEn: "Server / cloud – high impact (service owner)", classification: "Normal", risk: "High", order: 10,
    conditions: [{ field: "impact", op: "eq", value: "High" }], fields: [], stages: [IT, OWNER], tasks: STD_TASKS },
  { key: "ad-gpo", nameAr: "تغيير AD / Group Policy", nameEn: "AD / Group Policy change", classification: "Normal", risk: "Medium", order: 20,
    fields: [f("ou", "الوحدة التنظيمية (OU)", "OU", "text"), f("policy", "السياسة", "Policy", "text"), sel("scope", "النطاق", "Scope", o(["User", "Computer"])), f("setting", "الإعداد", "Setting", "textarea"),
      f("testGroup", "مجموعة الاختبار", "Test group", "text"), sel("sensitivity", "الحساسية", "Sensitivity", o(["High", "Medium", "Low"])), IMPACT, ...WINDOW, ROLLBACK],
    stages: [IT], tasks: STD_TASKS },
  { key: "ad-gpo-sensitive", template: "chg-ad-gpo", nameAr: "AD / GPO – حساسية عالية", nameEn: "AD / GPO – high sensitivity", classification: "Normal", risk: "High", order: 10,
    conditions: [{ field: "sensitivity", op: "eq", value: "High" }], fields: [], stages: [IT, CYBER], tasks: STD_TASKS },
  { key: "backup-dr", nameAr: "تغيير النسخ الاحتياطي / التعافي", nameEn: "Backup / DR change", classification: "Normal", risk: "Medium", order: 20,
    fields: [f("service", "الخدمة", "Service", "text"), sel("backupPolicy", "سياسة النسخ", "Backup policy", o(["Daily", "Weekly", "Monthly"])), f("rpo", "RPO (ساعات)", "RPO (hours)", "number", true, { min: 0 }),
      f("rto", "RTO (ساعات)", "RTO (hours)", "number", true, { min: 0 }), IMPACT, f("windowStart", "بداية نافذة الاختبار", "Test window start", "datetime"), f("windowEnd", "نهاية نافذة الاختبار", "Test window end", "datetime", true, { afterField: "windowStart" }), ROLLBACK],
    stages: [IT, OWNER], tasks: [TT("execute", "تطبيق السياسة", "Apply backup policy", [], { evidenceRequired: true }), TT("restore-test", "اختبار الاستعادة وتوثيق الدليل", "Restore test & evidence", ["execute"], { evidenceRequired: true })] },
  { key: "device-config", nameAr: "تهيئة جهاز دعم (قياسي)", nameEn: "Support / device configuration (standard)", classification: "Standard", risk: "Low", order: 20, team: "TEAM-SUP",
    descriptionEn: "Pre-approved standard change – runs per IT policy without approval stages.", descriptionAr: "تغيير قياسي معتمد مسبقًا وفق سياسة تقنية المعلومات.",
    fields: [f("asset", "الأصل", "Asset", "text"), sel("location", "الموقع", "Location", o(["Riyadh", "Jeddah", "Dammam"])), sel("deviceType", "نوع الجهاز", "Device type", o(["Laptop", "Desktop", "Printer", "IP Phone"])),
      f("checklist", "قائمة التهيئة", "Configuration checklist", "textarea"), sel("impact", "الأثر", "Impact", o(["Low", "Medium"]))],
    stages: [], tasks: [{ key: "configure", titleAr: "تنفيذ قائمة التهيئة", titleEn: "Apply configuration checklist", teamId: "TEAM-SUP", dependsOn: [], evidenceRequired: true }],
    window: { required: false, minLeadHours: 0 }, closure: { requireExecutionResult: true, requireTestResult: true, requireEvidence: true, requireRollbackPlan: false, pirRisk: ["High"] } },
  // shared generic template SVC-16 (it-config-change): normal path + emergency path (priority 10)
  { key: "general", template: "it-config-change", nameAr: "تغيير بنية تقنية عام", nameEn: "General infrastructure change", classification: "Normal", risk: "Medium", order: 50, fields: [], stages: [IT],
    tasks: [TT("execute", "تنفيذ التغيير", "Execute change", [], { evidenceRequired: true }), TT("verify", "التحقق بعد التنفيذ", "Post-implementation verification", ["execute"], { evidenceRequired: true })] },
  { key: "emergency", template: "it-config-change", nameAr: "تغيير طارئ (مسار معتمد عاجل)", nameEn: "Emergency change (approved urgent path)", classification: "Emergency", risk: "High", order: 10,
    conditions: [{ field: "changeType", op: "eq", value: "Emergency" }], fields: [], stages: [st("موافقة طارئة – مدير تقنية المعلومات", "Emergency approval – IT Manager", [G("it_manager")], { deadlineHours: 2, reminderHours: 1 })],
    tasks: [TT("execute", "تنفيذ التغيير الطارئ", "Execute emergency change", [], { evidenceRequired: true })], window: { required: true, minLeadHours: 0 } },
];

export function seedItsm(h: DbHelpers) {
  const { col, nextId } = h;
  seedCmdb(h);
  // ------------------------------------------------------------------ change types (BR-08-01..03, page 18)
  // The generic core approval rule is superseded by per-change-type approval paths.
  const generic = col("approvalRules").find((r) => r.id === "APRULE-CHANGE");
  if (generic) generic.active = false;
  const svc16 = col("templates").find((t) => t.id === "SVC-16");
  if (svc16) svc16.audienceRoles = ["specialist", "manager", "admin"];
  let n = 0;
  for (const d of DEFS) {
    const owns = !d.template;
    const templateKey = d.template ?? `chg-${d.key}`;
    const team = d.team ?? "TEAM-INF";
    if (owns) {
      const tid = `SVC-C${String(++n).padStart(2, "0")}`;
      col("templates").push({ id: tid, key: templateKey, kind: "change", categoryId: "CAT-ITINF", nameAr: d.nameAr, nameEn: d.nameEn, descriptionAr: d.descriptionAr, descriptionEn: d.descriptionEn,
        active: true, currentVersion: 1, audienceRoles: ["specialist", "manager", "admin"], audienceDepartmentIds: [], module: "08" });
      col("templateVersions").push({ id: `TV-${tid}-1`, templateId: tid, version: 1, status: "published", fields: [...d.fields, f("details", "ملاحظات إضافية", "Additional notes", "textarea", false)],
        teamId: team, slaPolicyId: "SLA-CHG", requiresApproval: true, taskTemplates: d.tasks ?? STD_TASKS, defaultImpact: d.risk, defaultUrgency: "Medium", createdAt: NOW(), createdById: "u-itmgr", publishedAt: NOW(), publishedById: "u-itmgr" });
    }
    const typeId = nextId("CHT", 3);
    let approvalRuleId: string | undefined;
    if (d.classification !== "Standard") {
      approvalRuleId = nextId("APRULE");
      col("approvalRules").push({ id: approvalRuleId, nameAr: `تغيير: ${d.nameAr}`, nameEn: `Change: ${d.nameEn}`, order: d.order, active: true, version: 1, templateKeys: [templateKey],
        conditions: [{ field: "changeRule", op: "eq", value: typeId }], stages: d.stages, history: [], updatedAt: NOW() });
    }
    const tplFields = owns ? [...d.fields, f("details", "ملاحظات إضافية", "Additional notes", "textarea", false)] : [];
    col("changeTypes").push({ id: typeId, key: d.key, templateKey, ownsTemplate: owns, status: "published", currentVersion: 1, approvalRuleId, createdAt: NOW(), createdById: "u-itmgr",
      history: [{ at: NOW(), byId: "u-itmgr", action: "published", version: 1, note: "Seeded from BRD page 18" }] });
    col("changeTypeVersions").push({ id: nextId("CHV"), typeId, version: 1, status: "published", createdAt: NOW(), createdById: "u-itmgr", updatedAt: NOW(), publishedAt: NOW(), publishedById: "u-itmgr", testedAt: NOW(),
      body: { nameAr: d.nameAr, nameEn: d.nameEn, descriptionAr: d.descriptionAr, descriptionEn: d.descriptionEn, classification: d.classification, preApproved: d.classification === "Standard", risk: d.risk, order: d.order,
        conditionMode: d.conditionMode ?? "and", conditions: d.conditions ?? [], fields: tplFields, teamId: team, stages: d.stages, tasks: d.tasks ?? STD_TASKS,
        window: d.window ?? { required: true, minLeadHours: 24 }, closure: d.closure ?? CLOSURE(), notifyGroups: ["it_manager"] } });
  }
}

function seedCmdb(h: DbHelpers) {
  const { col, nextId } = h;
  const ids: Record<string, string> = {};
  const ci = (ext: string, name: string, type: string, extra: Record<string, any> = {}) => {
    const id = nextId("CI");
    ids[ext] = id;
    col("cis").push({ id, externalId: ext, name, type, environment: "Production", status: "active", criticality: "Medium", ownerId: "u-infmgr", teamId: "TEAM-INF", branchId: "BR-RUH", attributes: {}, createdAt: NOW(), updatedAt: NOW(), ...extra });
  };
  ci("svc-claims", "Claims service", "business_service", { criticality: "High", ownerId: "u-owner" });
  ci("svc-portal", "Customer self-service portal", "business_service", { criticality: "High", ownerId: "u-owner" });
  ci("svc-email", "Email service", "business_service", { criticality: "High", ownerId: "u-supmgr", teamId: "TEAM-SUP" });
  ci("svc-vpn", "VPN remote access service", "business_service", { criticality: "High" });
  ci("svc-branch-jed", "Jeddah branch connectivity", "business_service", { branchId: "BR-JED" });
  ci("app-claims", "Claims application", "application", { criticality: "High" });
  ci("app-exchange", "Exchange Server", "application");
  ci("srv-claims-app01", "CLM-APP-01 (app server)", "server", { attributes: { os: "RHEL 9", ip: "10.20.0.11" } });
  ci("db-claims", "Claims database (PostgreSQL)", "database", { criticality: "High" });
  ci("srv-claims-db01", "CLM-DB-01 (db server)", "server", { attributes: { os: "RHEL 9", ip: "10.20.0.21" } });
  ci("srv-exch01", "EXCH-01", "server", { attributes: { os: "Windows Server 2022" } });
  ci("srv-ad01", "DC-01 (Active Directory)", "server", { attributes: { os: "Windows Server 2022" } });
  ci("sw-core-ruh", "Core switch RUH", "network_device");
  ci("fw-ruh-01", "FW-RUH-01 (firewall / VPN gateway)", "network_device", { criticality: "High" });
  ci("sw-core-jed", "Core switch JED", "network_device", { branchId: "BR-JED" });
  ci("fw-jed-01", "FW-JED-01", "network_device", { branchId: "BR-JED" });
  ci("cloud-backup", "Cloud backup vault", "cloud_resource");
  const rel = (from: string, to: string, type: string, confirmed = true) =>
    col("ciRelations").push({ id: nextId("REL"), fromId: ids[from], toId: ids[to], type, confirmed, source: "seed", createdAt: NOW(), ...(confirmed ? { confirmedAt: NOW(), confirmedById: "u-infmgr" } : {}) });
  rel("svc-claims", "app-claims", "depends_on");
  rel("app-claims", "srv-claims-app01", "runs_on");
  rel("app-claims", "db-claims", "uses");
  rel("db-claims", "srv-claims-db01", "hosted_on");
  rel("srv-claims-app01", "sw-core-ruh", "connects_to");
  rel("srv-claims-db01", "sw-core-ruh", "connects_to");
  rel("sw-core-ruh", "fw-ruh-01", "connects_to");
  rel("svc-email", "app-exchange", "depends_on");
  rel("app-exchange", "srv-exch01", "runs_on");
  rel("app-exchange", "srv-ad01", "uses");
  rel("srv-exch01", "sw-core-ruh", "connects_to");
  rel("svc-vpn", "fw-ruh-01", "depends_on");
  rel("svc-vpn", "srv-ad01", "uses", false); // unconfirmed (discovered, not validated)
  rel("svc-portal", "app-claims", "depends_on", false); // unconfirmed → shown as "Unknown"
  rel("svc-branch-jed", "sw-core-jed", "depends_on");
  rel("sw-core-jed", "fw-jed-01", "connects_to");
  rel("db-claims", "cloud-backup", "uses");

  col("monitoringRules").push(
    { id: nextId("MRULE", 3), nameAr: "تنبيهات حرجة/رئيسية تنشئ حادثًا", nameEn: "Major/critical alerts create an incident", order: 10, active: true, types: [], minSeverity: "major", createIncident: true, impact: "High", urgency: "High" },
    { id: nextId("MRULE", 3), nameAr: "تحذيرات: تسجيل فقط", nameEn: "Warnings: log only", order: 20, active: true, types: [], minSeverity: "warning", createIncident: false, impact: "Low", urgency: "Low" },
  );
}

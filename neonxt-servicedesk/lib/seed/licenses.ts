/**
 * Module 13 master data: vendors, license catalog (products/plans), contracts, entitlements, 120+ assignments,
 * license request templates (page 35) and their approval rules. Seed files must not import lib/db or modules.
 * `licenseTemplateFields` is a pure builder reused by lib/modules/licenses.ts when plans are published.
 */
import type { DbHelpers } from "../db";
import type { FieldDef, FieldOption } from "../modules/forms";
import { addDays, nowIso } from "../clock";

export type LicAction = "new" | "change" | "revoke" | "purchase" | "renew" | "reconcile";

interface CatalogLike {
  vendors: { id: string; name: string; nameAr: string; active: boolean }[];
  products: { id: string; vendorId: string; name: string; nameAr: string; active: boolean }[];
  plans: { id: string; productId: string; name: string; nameAr: string; status: string; unit: string }[];
  contracts: { id: string; number: string; title: string; status: string }[];
  modelFields: Record<string, FieldDef[]>;
}

/** Builds the dynamic request form for a license request type from the live catalog (dependent lists vendor → product → plan). */
export function licenseTemplateFields(action: LicAction, cat: CatalogLike): FieldDef[] {
  const plans = cat.plans.filter((p) => p.status === "published");
  const prodIds = new Set(plans.map((p) => p.productId));
  const products = cat.products.filter((p) => p.active && prodIds.has(p.id));
  const venIds = new Set(products.map((p) => p.vendorId));
  const vendors = cat.vendors.filter((v) => v.active && venIds.has(v.id));
  const vOpts: FieldOption[] = vendors.map((v) => ({ value: v.id, labelAr: v.nameAr, labelEn: v.name }));
  const pOpts: FieldOption[] = products.map((p) => ({ value: p.id, labelAr: p.nameAr, labelEn: p.name, parent: p.vendorId }));
  const plOpts: FieldOption[] = plans.map((p) => ({ value: p.id, labelAr: p.nameAr, labelEn: p.name, parent: p.productId }));
  const allPlanOpts: FieldOption[] = cat.plans.filter((p) => p.status !== "draft").map((p) => {
    const pr = cat.products.find((x) => x.id === p.productId);
    return { value: p.id, labelAr: `${pr?.nameAr ?? ""} – ${p.nameAr}`, labelEn: `${pr?.name ?? ""} – ${p.name}` };
  });
  const placeholder = (o: FieldOption[]) => (o.length ? o : [{ value: "-", labelAr: "—", labelEn: "—" }]);
  const vendor: FieldDef = { key: "vendorId", labelAr: "المورد", labelEn: "Vendor", type: "select", required: true, options: placeholder(vOpts) };
  const product: FieldDef = { key: "productId", labelAr: "المنتج", labelEn: "Product", type: "select", required: true, options: placeholder(pOpts.length ? pOpts : [{ value: "-", labelAr: "—", labelEn: "—", parent: "-" }]), dependsOn: "vendorId" };
  const plan = (key = "planId", ar = "الخطة / الاشتراك", en = "Plan / subscription"): FieldDef => ({ key, labelAr: ar, labelEn: en, type: "select", required: true, options: plOpts.length ? plOpts : [{ value: "-", labelAr: "—", labelEn: "—", parent: "-" }], dependsOn: "productId" });
  const reason: FieldDef = { key: "reason", labelAr: "المبرر", labelEn: "Reason / justification", type: "textarea", required: true };
  // license-model specific fields (BR-13-14): shown only for plans of that model
  const modelFields: FieldDef[] = [];
  for (const [unit, fields] of Object.entries(cat.modelFields)) {
    const ids = plans.filter((p) => p.unit === unit).map((p) => p.id);
    if (!ids.length) continue;
    for (const f of fields) modelFields.push({ ...f, showIf: [{ field: "planId", op: "in", value: ids }] });
  }
  switch (action) {
    case "new":
      return [vendor, product, plan(), ...modelFields, reason];
    case "change":
      return [
        { key: "currentPlanId", labelAr: "الخطة الحالية", labelEn: "Current plan", type: "select", required: true, options: placeholder(allPlanOpts) },
        vendor, product, plan("planId", "الخطة الجديدة", "New plan"),
        { key: "effectiveDate", labelAr: "تاريخ السريان", labelEn: "Effective date", type: "date", required: true },
        reason,
      ];
    case "revoke":
      return [
        { key: "planId", labelAr: "الترخيص", labelEn: "License", type: "select", required: true, options: placeholder(allPlanOpts) },
        { key: "assetTag", labelAr: "رقم الأصل (للتراخيص على الأجهزة)", labelEn: "Asset tag (device licenses)", type: "text", required: false },
        { key: "revokeAction", labelAr: "الإجراء", labelEn: "Action", type: "select", required: true, options: [{ value: "revoke", labelAr: "إلغاء", labelEn: "Revoke" }, { value: "transfer", labelAr: "نقل", labelEn: "Transfer" }] },
        { key: "transferTo", labelAr: "نقل إلى الموظف", labelEn: "Transfer to employee", type: "user", required: true, showIf: [{ field: "revokeAction", op: "eq", value: "transfer" }] },
        { key: "effectiveDate", labelAr: "تاريخ السريان", labelEn: "Effective date", type: "date", required: true },
        reason,
      ];
    case "purchase":
      return [vendor, product, plan(), { key: "quantity", labelAr: "عدد المقاعد", labelEn: "Seats", type: "number", required: true, min: 1 },
        { key: "erpPrRef", labelAr: "مرجع طلب الشراء في ERP (إن وجد)", labelEn: "ERP purchase request ref (if any)", type: "text", required: false }, reason];
    case "renew":
      return [
        { key: "contractId", labelAr: "العقد", labelEn: "Contract", type: "select", required: true, options: placeholder(cat.contracts.filter((c) => c.status === "active").map((c) => ({ value: c.id, labelAr: `${c.number} – ${c.title}`, labelEn: `${c.number} – ${c.title}` }))) },
        { key: "decision", labelAr: "القرار", labelEn: "Decision", type: "select", required: true, options: [{ value: "renew", labelAr: "تجديد", labelEn: "Renew" }, { value: "downsize", labelAr: "تخفيض", labelEn: "Downsize" }, { value: "cancel", labelAr: "إلغاء", labelEn: "Cancel" }] },
        { key: "newQuantity", labelAr: "الكمية الجديدة", labelEn: "New quantity", type: "number", required: true, min: 0, showIf: [{ field: "decision", op: "neq", value: "cancel" }] },
        { key: "noticeDate", labelAr: "تاريخ الإشعار للمورد", labelEn: "Vendor notice date", type: "date", required: true },
        reason,
      ];
    case "reconcile":
      return [
        { key: "planId", labelAr: "الترخيص", labelEn: "License", type: "select", required: false, options: placeholder(allPlanOpts) },
        { key: "source", labelAr: "مصدر البيانات", labelEn: "Data source", type: "text", required: true },
        { key: "notes", labelAr: "الملاحظات", labelEn: "Notes", type: "textarea", required: true },
      ];
  }
}

export const LIC_TEMPLATES: { id: string; key: string; action: LicAction; nameAr: string; nameEn: string; audience: string[] }[] = [
  { id: "SVC-LIC-NEW", key: "lic-new", action: "new", nameAr: "طلب ترخيص جديد", nameEn: "New license", audience: [] },
  { id: "SVC-LIC-CHANGE", key: "lic-change", action: "change", nameAr: "ترقية / تخفيض خطة ترخيص", nameEn: "Upgrade / downgrade license", audience: [] },
  { id: "SVC-LIC-REVOKE", key: "lic-revoke", action: "revoke", nameAr: "إلغاء / نقل ترخيص", nameEn: "Revoke / transfer license", audience: ["manager", "admin", "specialist"] },
  { id: "SVC-LIC-PURCHASE", key: "lic-purchase", action: "purchase", nameAr: "شراء مقاعد ترخيص", nameEn: "Purchase license seats", audience: ["manager", "admin"] },
  { id: "SVC-LIC-RENEW", key: "lic-renew", action: "renew", nameAr: "تجديد / إلغاء اشتراك", nameEn: "Renew / cancel subscription", audience: ["manager", "admin"] },
  { id: "SVC-LIC-RECON", key: "lic-reconcile", action: "reconcile", nameAr: "مطابقة التراخيص", nameEn: "License reconciliation", audience: ["manager", "admin", "specialist"] },
];

export function seedLicenses(h: DbHelpers) {
  const { col } = h;
  const now = nowIso();
  const d = (days: number) => addDays(now, days);
  const modelFields: Record<string, FieldDef[]> = {
    per_device: [{ key: "assetTag", labelAr: "رقم الأصل / الجهاز", labelEn: "Asset tag / device", type: "text", required: true }],
    consumption: [{ key: "usageUnits", labelAr: "الاستهلاك المتوقع (وحدة القياس)", labelEn: "Expected consumption (metering units)", type: "number", required: true, min: 1 }],
    concurrent: [{ key: "sharedPool", labelAr: "مجموعة الاستخدام المتزامن", labelEn: "Concurrent usage group", type: "text", required: true }],
  };
  col("licSettings").push({
    id: "licSettings", version: 1, history: [], updatedAt: now,
    units: [
      { key: "per_user", ar: "لكل مستخدم", en: "Per user" }, { key: "per_device", ar: "لكل جهاز", en: "Per device" },
      { key: "enterprise", ar: "مؤسسي", en: "Enterprise" }, { key: "volume", ar: "كمي", en: "Volume" },
      { key: "concurrent", ar: "متزامن", en: "Concurrent" }, { key: "consumption", ar: "حسب الاستهلاك", en: "Consumption" },
    ],
    billingCycles: [{ key: "monthly", ar: "شهري", en: "Monthly", months: 1 }, { key: "annual", ar: "سنوي", en: "Annual", months: 12 }, { key: "perpetual", ar: "دائم", en: "Perpetual", months: 0 }],
    meteringUnits: ["user", "device", "GB", "hour", "tenant"],
    currencies: ["SAR", "USD", "EUR"],
    fxRates: { SAR: 1, USD: 3.75, EUR: 4.05 },
    renewalAlertDays: [60, 30, 7],
    escalationDays: 7,
    reservationHours: 240,
    staleDataHours: 48,
    measurementDays: 30,
    unusedDays: 30,
    costAllocationRule: "per_assigned_seat",
    lowUsageRevokeRule: { enabled: false },
    modelFields,
    requestTypes: Object.fromEntries(LIC_TEMPLATES.map((t) => [t.key, t.action])),
  });

  // ---------------------------------------------------------------- vendors
  const V = (id: string, name: string, nameAr: string, kind: string, contactName: string) => ({
    id, name, nameAr, kind, contactName, email: `support@${name.toLowerCase().replace(/[^a-z]/g, "")}.example`, phone: "+966 11 000 0000",
    active: true, createdAt: now, updatedAt: now, history: [],
  });
  col("vendors").push(
    V("V-MS", "Microsoft", "مايكروسوفت", "software", "Microsoft CSP partner"),
    V("V-ADOBE", "Adobe", "أدوبي", "software", "Adobe reseller"),
    V("V-FTNT", "Fortinet", "فورتينت", "security", "Fortinet partner"),
    V("V-STC", "STC Business (ISP)", "STC أعمال (مزود الإنترنت)", "isp", "STC enterprise care"),
    V("V-DELL", "Dell Technologies", "دِل", "hardware", "Dell ProSupport"),
  );
  // ---------------------------------------------------------------- products & plans
  const P = (id: string, vendorId: string, name: string, nameAr: string, category: string) => ({ id, vendorId, name, nameAr, category, active: true, createdAt: now, history: [] });
  col("licProducts").push(
    P("LP-M365", "V-MS", "Microsoft 365", "مايكروسوفت 365", "Productivity"),
    P("LP-VISIO", "V-MS", "Microsoft Visio", "مايكروسوفت فيزيو", "Productivity"),
    P("LP-WIN", "V-MS", "Windows 11 Pro (OEM)", "ويندوز 11 برو (OEM)", "Operating system"),
    P("LP-ACRO", "V-ADOBE", "Adobe Acrobat", "أدوبي أكروبات", "Documents"),
    P("LP-FCT", "V-FTNT", "FortiClient", "فورتي كلاينت", "Endpoint security"),
  );
  const PL = (id: string, productId: string, name: string, nameAr: string, unit: string, billingCycle: string, listUnitCost: number, currency: string, extra: Record<string, any> = {}) => ({
    id, productId, name, nameAr, unit, billingCycle, meteringUnit: unit === "per_device" ? "device" : "user", status: "published", version: 1, history: [],
    listUnitCost, currency, eligibility: { subjectTypes: [unit === "per_device" ? "device" : "employee"], departmentIds: [], branchIds: [] },
    allowMultiple: false, conflictsWith: [], reusable: true, calcRule: unit === "per_device" ? "1 seat = 1 device" : "1 seat = 1 named user", reorderThreshold: 0,
    createdAt: now, updatedAt: now, ...extra,
  });
  col("licPlans").push(
    PL("PL-M365-BP", "LP-M365", "Business Premium", "بزنس بريميوم", "per_user", "annual", 264, "USD", { conflictsWith: ["PL-M365-E3"], reorderThreshold: 5 }),
    PL("PL-M365-E3", "LP-M365", "E3", "E3", "per_user", "annual", 432, "USD", { conflictsWith: ["PL-M365-BP"] }),
    PL("PL-VISIO-1", "LP-VISIO", "Plan 1", "الخطة 1", "per_user", "monthly", 5, "USD", { conflictsWith: ["PL-VISIO-2"] }),
    PL("PL-VISIO-2", "LP-VISIO", "Plan 2", "الخطة 2", "per_user", "monthly", 15, "USD", { conflictsWith: ["PL-VISIO-1"], eligibility: { subjectTypes: ["employee"], departmentIds: [], branchIds: [] } }),
    PL("PL-WIN-OEM", "LP-WIN", "Pro OEM (device-bound)", "برو OEM (مرتبط بالجهاز)", "per_device", "perpetual", 600, "SAR", { reusable: false, calcRule: "Perpetual, bound to the device – not reusable" }),
    PL("PL-ACRO-PRO", "LP-ACRO", "Acrobat Pro (named user)", "أكروبات برو (مستخدم مسمى)", "per_user", "annual", 1000, "SAR"),
    PL("PL-FCT-EMS", "LP-FCT", "EMS endpoint", "حماية الأجهزة EMS", "per_device", "annual", 90, "SAR"),
  );
  // ---------------------------------------------------------------- contracts
  const C = (id: string, vendorId: string, title: string, number: string, ownerId: string, start: string, end: string, billingCycle: string, extra: Record<string, any> = {}) => ({
    id, vendorId, title, number, ownerId, startDate: start, endDate: end, renewalDate: end, billingCycle, currency: "SAR", status: "active",
    alertDays: [] as number[], autoRenew: false, noticeDays: 30, erp: {}, notifiedCycles: [], escalatedCycles: [], renewalTaskIds: [], decisions: [], history: [], obligations: "",
    createdAt: now, updatedAt: now, ...extra,
  });
  col("contracts").push(
    C("CTR-MS-EA", "V-MS", "Microsoft 365 subscriptions (email & productivity)", "MS-EA-2025-117", "u-supmgr", d(-345), d(20), "annual",
      { erp: { poRef: "PO-ERP-24-0912", invoiceRef: "INV-ERP-55012", invoiceStatus: "posted", paymentRef: "PAY-ERP-77140", paymentStatus: "paid" }, obligations: "30-day notice before reducing seats; true-up at anniversary" }),
    C("CTR-ADOBE", "V-ADOBE", "Adobe Acrobat Pro team licenses", "ADB-VIP-8812", "u-supmgr", d(-160), d(205), "annual", { erp: { poRef: "PO-ERP-25-0301" } }),
    C("CTR-FTNT", "V-FTNT", "FortiClient EMS endpoint protection", "FTNT-EMS-3390", "u-cyber", d(-245), d(120), "annual", { erp: { poRef: "PO-ERP-25-0118", invoiceRef: "INV-ERP-56220", invoiceStatus: "posted" } }),
    C("CTR-STC", "V-STC", "Branch internet & MPLS links", "STC-ENT-44120", "u-infmgr", d(-60), d(305), "monthly", { obligations: "SLA 99.5% availability, 4h on-site response" }),
    C("CTR-DELL", "V-DELL", "Dell ProSupport for laptops", "DELL-PS-7781", "u-supmgr", d(-30), d(700), "annual"),
  );
  // ---------------------------------------------------------------- entitlements (purchased, separate from assignments – BR-13-05)
  const E = (id: string, planId: string, contractId: string | undefined, subscriptionNo: string, quantity: number, unitCost: number, currency: string, billingCycle: string, start: string, end: string | undefined, extra: Record<string, any> = {}) => ({
    id, planId, contractId, subscriptionNo, entitlementType: billingCycle === "perpetual" ? "perpetual" : "subscription", usageScope: "BCare KSA",
    quantity, suspendedQty: 0, unitCost, currency, billingCycle, taxPct: 15, discountPct: 0, startDate: start, endDate: end, renewalDate: end,
    suspended: false, hasKey: false, source: "manual", lastUpdateAt: now, history: [], documentRef: "Seed import", ...extra,
  });
  col("licEntitlements").push(
    E("ENT-M365-BP", "PL-M365-BP", "CTR-MS-EA", "SUB-M365-BP-0001", 130, 264, "USD", "annual", d(-345), d(20), { invoiceRef: "INV-ERP-55012", discountPct: 5 }),
    E("ENT-M365-E3", "PL-M365-E3", "CTR-MS-EA", "SUB-M365-E3-0002", 25, 432, "USD", "annual", d(-345), d(20), { invoiceRef: "INV-ERP-55012" }),
    E("ENT-M365-E3-OLD", "PL-M365-E3", "CTR-MS-EA", "SUB-M365-E3-0001", 10, 432, "USD", "annual", d(-710), d(-165)),
    E("ENT-WIN-OEM", "PL-WIN-OEM", undefined, "OEM-BATCH-2025", 50, 600, "SAR", "perpetual", d(-300), undefined, { invoiceRef: "INV-ERP-52001" }),
    E("ENT-ACRO", "PL-ACRO-PRO", "CTR-ADOBE", "VIP-ACR-8812", 15, 1000, "SAR", "annual", d(-160), d(205)),
    E("ENT-FCT", "PL-FCT-EMS", "CTR-FTNT", "FCT-EMS-3390", 200, 90, "SAR", "annual", d(-245), d(120), { invoiceRef: "INV-ERP-56220" }),
  );
  // ---------------------------------------------------------------- assignments (BR-13-05/07)
  const users = col("users") as any[];
  const real = ["u-emp1", "u-emp2", "u-emp3"].map((id) => users.find((u) => u.id === id)).filter(Boolean);
  const depts = (col("departments") as any[]).map((x) => x.id);
  const branches = ["BR-RUH", "BR-JED", "BR-DMM"];
  let n = 0;
  const A = (planId: string, entitlementId: string, i: number, extra: Record<string, any> = {}) => {
    n += 1;
    const dept = depts[i % depts.length];
    return {
      id: `LAS-S${String(n).padStart(4, "0")}`, planId, entitlementId, subjectType: "employee", employeeNo: `E${3000 + n}`, departmentId: dept,
      branchId: branches[i % 3], costCenter: (col("departments") as any[]).find((x) => x.id === dept)?.costCenter,
      status: "active", assignedAt: d(-300 + (i % 200)), verifiedAt: d(-300 + (i % 200)), verifiedById: "u-sp1", verificationSource: "Microsoft 365 admin center (initial load)",
      executedById: "u-sp1", providerRef: `M365-ASSIGN-${1000 + n}`, failures: [], source: "manual", lastUpdateAt: now, history: [{ at: d(-300 + (i % 200)), byId: "u-sp1", event: "assigned", note: "Initial load" }], ...extra,
    };
  };
  const rows: any[] = [];
  for (let i = 0; i < 120; i++) {
    const u = real[i];
    rows.push(A("PL-M365-BP", "ENT-M365-BP", i, u ? { userId: u.id, employeeNo: u.employeeNo, departmentId: u.departmentId, branchId: u.branchId, costCenter: u.costCenter } : {}));
  }
  for (let i = 0; i < 3; i++)
    rows.push(A("PL-M365-BP", "ENT-M365-BP", i, { status: "reserved", reservedAt: now, reservationExpiresAt: d(30), verifiedAt: undefined, assignedAt: undefined, providerRef: undefined, verificationSource: undefined, history: [{ at: now, byId: "u-supmgr", event: "reserved", note: "Reserved for new joiners" }] }));
  for (let i = 0; i < 20; i++) rows.push(A("PL-M365-E3", "ENT-M365-E3", i + 3));
  for (let i = 0; i < 9; i++) {
    const u = i === 0 ? real[1] : undefined;
    rows.push(A("PL-ACRO-PRO", "ENT-ACRO", i, { verificationSource: "Adobe Admin Console", providerRef: `ADB-${500 + i}`, ...(u ? { userId: u.id, employeeNo: u.employeeNo, departmentId: u.departmentId, branchId: u.branchId, costCenter: u.costCenter } : {}) }));
  }
  for (let i = 0; i < 30; i++) rows.push(A("PL-WIN-OEM", "ENT-WIN-OEM", i, { subjectType: "device", assetTag: `LT-${2000 + i}`, employeeNo: undefined, verificationSource: "Intune device inventory", providerRef: `OEM-KEY-SLOT-${i + 1}` }));
  for (let i = 0; i < 140; i++) rows.push(A("PL-FCT-EMS", "ENT-FCT", i, { subjectType: "device", assetTag: `EP-${4000 + i}`, employeeNo: undefined, verificationSource: "FortiClient EMS console", providerRef: `EMS-${7000 + i}` }));
  col("licAssignments").push(...rows);

  // ---------------------------------------------------------------- onboarding licensing templates (BR-13-21)
  col("licOnboardingTemplates").push(
    { id: "LTPL-STD", nameAr: "الموظف القياسي", nameEn: "Standard employee", departmentId: "", jobTitle: "", planIds: ["PL-M365-BP"], active: true },
    { id: "LTPL-DT", nameAr: "التحول الرقمي – محلل", nameEn: "Digital transformation analyst", departmentId: "D-DT", jobTitle: "Business Analyst", planIds: ["PL-M365-BP", "PL-VISIO-2"], active: true },
  );

  // ---------------------------------------------------------------- request templates (page 35) + approval matrix (BR-13-15)
  const cat: CatalogLike = {
    vendors: col("vendors") as any, products: col("licProducts") as any, plans: col("licPlans") as any, contracts: col("contracts") as any, modelFields,
  };
  for (const t of LIC_TEMPLATES) {
    col("templates").push({ id: t.id, key: t.key, kind: "request", categoryId: "CAT-LIC", nameAr: t.nameAr, nameEn: t.nameEn, module: "13", active: true, currentVersion: 1,
      descriptionAr: "تُعرض الخطط المتاحة والتكلفة في صفحة طلبات التراخيص.", descriptionEn: "Live availability and cost are shown on the Licenses › Requests page.",
      audienceRoles: t.audience, audienceDepartmentIds: [] });
    col("templateVersions").push({ id: `TV-${t.id}-1`, templateId: t.id, version: 1, status: "published", fields: licenseTemplateFields(t.action, cat), teamId: "TEAM-SUP", slaPolicyId: "SLA-STD",
      requiresApproval: true, taskTemplates: [], defaultImpact: "Low", defaultUrgency: "Medium", createdAt: now, createdById: "u-admin", publishedAt: now, publishedById: "u-admin" });
  }
  const st = (nameAr: string, nameEn: string, approvers: any[]) => ({ nameAr, nameEn, mode: "all", approvers, deadlineHours: 24, escalateToGroup: "it_manager", reminderHours: 8 });
  const LM = { type: "line_manager" };
  const G = (value: string) => ({ type: "group", value });
  const rules = [
    { id: "APRULE-LIC-HIGH", nameAr: "ترخيص عالي القيمة", nameEn: "High-value license", order: 42, templateKeys: ["lic-new", "lic-change"], conditions: [{ field: "estimatedCost", op: "gte", value: 3000 }],
      stages: [st("المدير المباشر", "Line Manager", [LM]), st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("المالية", "Finance", [G("finance")])] },
    { id: "APRULE-LIC", nameAr: "طلب ترخيص", nameEn: "License request", order: 43, templateKeys: ["lic-new", "lic-change", "lic-revoke"], conditions: [],
      stages: [st("المدير المباشر", "Line Manager", [LM]), st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
    { id: "APRULE-LIC-PURCHASE", nameAr: "شراء مقاعد ترخيص", nameEn: "License seat purchase", order: 44, templateKeys: ["lic-purchase"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("المالية", "Finance", [G("finance")])] },
    { id: "APRULE-LIC-RENEW", nameAr: "قرار تجديد اشتراك", nameEn: "Subscription renewal decision", order: 45, templateKeys: ["lic-renew"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")]), st("المالية", "Finance", [G("finance")])] },
    { id: "APRULE-LIC-RECON", nameAr: "مطابقة التراخيص", nameEn: "License reconciliation", order: 46, templateKeys: ["lic-reconcile"], conditions: [],
      stages: [st("مدير تقنية المعلومات", "IT Manager", [G("it_manager")])] },
  ];
  for (const r of rules) col("approvalRules").push({ ...r, active: true, version: 1, history: [], updatedAt: now } as any);
}

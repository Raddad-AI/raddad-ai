/**
 * IT Change Management (Module 08 – infrastructure only, pages 17-18, flow 16).
 * A change TYPE (rule) is configured by the IT manager without code: trigger conditions (AND/OR +
 * priority of application), dynamic form, approval matrix, tasks, owner team, execution window,
 * testing / rollback / evidence / PIR closure rules. Types are versioned: drafts are validated and
 * tested, published versions are immutable, tickets keep the version they were created with.
 * Each type is backed by a catalog template (kind "change") and an approval rule matched by
 * formData.changeRule, so the generic ticket, approval and task engines enforce the path.
 */
import { col, find, nextId, persist } from "../db";
import { addMinutes, nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan, can } from "../rbac";
import { DomainError, fail } from "../errors";
import { addGuard, on } from "../hooks";
import { notify } from "../notify";
import { getTeam, getUser, userName, usersWithGroup } from "../directory";
import { registerDataset } from "../registry";
import { registerAttachmentViewer } from "./attachments";
import type { Level, Ticket, User } from "../types";
import { LEVELS, TERMINAL_STATUSES } from "../types";
import { allMatch, anyMatch, evaluateForm, type Condition, type FieldDef } from "./forms";
import { createTemplate, ensureDraft, getTemplate, getVersion, publishDraft, setAudience, setTemplateActive, updateDraft, validateVersion, type TaskTemplate, type TemplateVersion } from "./catalog";
import { find as findRow } from "../db";
import { resolveApprovers, saveRule, startApproval, type ApprovalRule, type ApprovalStage } from "./approvals";
import { canAssign, canView, canWork, createFulfillmentTasks, createTicket, getTicket, logEvent, mustTicket, tickets, transition, visibleTickets } from "./tickets";
import { registerDemo } from "../seed/demo";

export type Classification = "Standard" | "Normal" | "Emergency";
export const CLASSIFICATIONS: Classification[] = ["Standard", "Normal", "Emergency"];

export interface ChangeRuleBody {
  nameAr: string;
  nameEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
  classification: Classification;
  /** Standard changes run on a pre-approved template (no approval stages). */
  preApproved: boolean;
  risk: Level;
  /** lower = applied first when several rules match the same request */
  order: number;
  conditionMode: "and" | "or";
  conditions: Condition[];
  fields: FieldDef[];
  teamId: string;
  ownerId?: string;
  stages: ApprovalStage[];
  tasks: TaskTemplate[];
  window: { required: boolean; minLeadHours: number };
  closure: { requireExecutionResult: boolean; requireTestResult: boolean; requireEvidence: boolean; requireRollbackPlan: boolean; pirRisk: Level[] };
  notifyGroups: string[];
}
export interface ChangeType {
  id: string;
  key: string;
  templateKey: string;
  ownsTemplate: boolean;
  status: "draft" | "published" | "disabled";
  currentVersion?: number;
  approvalRuleId?: string;
  createdAt: string;
  createdById: string;
  history: { at: string; byId: string; action: string; version?: number; note?: string }[];
}
export interface ChangeTypeVersion {
  id: string;
  typeId: string;
  version: number;
  status: "draft" | "published" | "retired";
  body: ChangeRuleBody;
  createdAt: string;
  createdById: string;
  updatedAt: string;
  publishedAt?: string;
  publishedById?: string;
  testedAt?: string;
  lastTest?: TestResult;
}
export interface TestResult { at: string; matches: boolean; formErrors: string[]; approvers: { stage: string; names: string[] }[]; tasks: string[]; windowOk: boolean; notes: string[] }

export const changeTypes = () => col<ChangeType>("changeTypes");
export const changeTypeVersions = () => col<ChangeTypeVersion>("changeTypeVersions");
export const getChangeType = (idOrKey?: string) => changeTypes().find((t) => t.id === idOrKey || t.key === idOrKey);
export function typeVersion(typeId: string, version?: number) {
  const t = getChangeType(typeId);
  if (!t) return undefined;
  const v = version ?? t.currentVersion;
  return changeTypeVersions().find((x) => x.typeId === t.id && x.version === v);
}
export const draftOf = (typeId: string) => changeTypeVersions().filter((v) => v.typeId === typeId && v.status === "draft").sort((a, b) => b.version - a.version)[0];
export const changes = () => tickets().filter((t) => t.kind === "change");
export const visibleChanges = (u: User) => visibleTickets(u).filter((t) => t.kind === "change");
/** Types an authorized user may request (published & active; template visible). */
export function requestableTypes(u: User) {
  if (!can(u, "change.request")) return [];
  return changeTypes().filter((t) => t.status === "published" && t.ownsTemplate && getTemplate(t.templateKey)?.active);
}

function hist(t: ChangeType, actor: User, action: string, version?: number, note?: string) {
  t.history.push({ at: nowIso(), byId: actor.id, action, version, note });
}

export function defaultBody(nameAr: string, nameEn: string, teamId = "TEAM-INF"): ChangeRuleBody {
  return {
    nameAr, nameEn, classification: "Normal", preApproved: false, risk: "Medium", order: 50, conditionMode: "and", conditions: [],
    fields: [
      { key: "environment", labelAr: "البيئة", labelEn: "Environment", type: "select", required: true, options: ["Production", "Test", "Development"].map((v) => ({ value: v, labelAr: v, labelEn: v })) },
      { key: "impact", labelAr: "الأثر", labelEn: "Impact", type: "select", required: true, options: LEVELS.map((v) => ({ value: v, labelAr: v, labelEn: v })) },
      { key: "windowStart", labelAr: "بداية نافذة التنفيذ", labelEn: "Window start", type: "datetime", required: true },
      { key: "windowEnd", labelAr: "نهاية نافذة التنفيذ", labelEn: "Window end", type: "datetime", required: true, afterField: "windowStart" },
      { key: "rollbackPlan", labelAr: "خطة التراجع", labelEn: "Rollback plan", type: "textarea", required: true },
      { key: "details", labelAr: "التفاصيل", labelEn: "Details", type: "textarea", required: true },
    ],
    teamId, stages: [{ nameAr: "مدير تقنية المعلومات", nameEn: "IT Manager", mode: "all", approvers: [{ type: "group", value: "it_manager" }], deadlineHours: 24, reminderHours: 8, escalateToGroup: "it_manager" }],
    tasks: [
      { key: "execute", titleAr: "تنفيذ التغيير", titleEn: "Execute change", teamId, dependsOn: [], evidenceRequired: true },
      { key: "verify", titleAr: "اختبار ما بعد التنفيذ", titleEn: "Post-implementation test", teamId, dependsOn: ["execute"], evidenceRequired: true },
    ],
    window: { required: true, minLeadHours: 24 },
    closure: { requireExecutionResult: true, requireTestResult: true, requireEvidence: true, requireRollbackPlan: true, pirRisk: ["High"] },
    notifyGroups: ["it_manager"],
  };
}

// ------------------------------------------------------------------ administration (BR-08-01/03)
export function createChangeType(actor: User, input: { key: string; nameAr: string; nameEn: string; templateKey?: string; teamId?: string }) {
  assertCan(actor, "change.rules.manage", "changeType", "new");
  if (!/^[a-z0-9-]+$/.test(input.key)) fail("المفتاح يجب أن يكون أحرفًا إنجليزية صغيرة وأرقامًا وشرطات", "Key must be lowercase letters, digits and dashes");
  if (getChangeType(input.key)) fail("يوجد نوع تغيير بنفس المفتاح", "A change type with this key already exists");
  if (!input.nameAr?.trim() || !input.nameEn?.trim()) fail("الاسم العربي والإنجليزي مطلوبان", "Arabic and English names are required");
  let templateKey = input.templateKey?.trim();
  let owns = false;
  if (templateKey) {
    const tpl = getTemplate(templateKey) ?? fail("القالب غير موجود", "Template not found");
    if (tpl.kind !== "change") fail("القالب ليس من نوع تغيير", "Template is not a change template");
  } else {
    const tpl = createTemplate(actor, { key: `chg-${input.key}`.replace(/^chg-chg-/, "chg-"), kind: "change", categoryId: "CAT-ITINF", nameAr: input.nameAr, nameEn: input.nameEn, teamId: input.teamId ?? "TEAM-INF", slaPolicyId: "SLA-CHG" });
    setAudience(actor, tpl.id, ["specialist", "manager", "admin"], []);
    templateKey = tpl.key;
    owns = true;
  }
  const now = nowIso();
  const t: ChangeType = { id: nextId("CHT", 3), key: input.key, templateKey: templateKey!, ownsTemplate: owns, status: "draft", createdAt: now, createdById: actor.id, history: [] };
  const body = defaultBody(input.nameAr.trim(), input.nameEn.trim(), input.teamId ?? "TEAM-INF");
  if (!owns) body.fields = [];
  changeTypes().push(t);
  changeTypeVersions().push({ id: nextId("CHV"), typeId: t.id, version: 1, status: "draft", body, createdAt: now, createdById: actor.id, updatedAt: now });
  hist(t, actor, "created", 1);
  persist();
  audit(actor.id, "change.type.create", "changeType", t.id, { after: { key: t.key, templateKey } });
  return t;
}

/** Returns the editable draft (cloned from the published version when needed). */
export function ensureTypeDraft(actor: User, typeId: string) {
  assertCan(actor, "change.rules.manage", "changeType", typeId);
  const t = getChangeType(typeId) ?? fail("نوع التغيير غير موجود", "Change type not found");
  const d = draftOf(t.id);
  if (d) return d;
  const cur = typeVersion(t.id) ?? changeTypeVersions().filter((v) => v.typeId === t.id).sort((a, b) => b.version - a.version)[0];
  const maxV = Math.max(0, ...changeTypeVersions().filter((v) => v.typeId === t.id).map((v) => v.version));
  const now = nowIso();
  const v: ChangeTypeVersion = { id: nextId("CHV"), typeId: t.id, version: maxV + 1, status: "draft", body: JSON.parse(JSON.stringify(cur.body)), createdAt: now, createdById: actor.id, updatedAt: now };
  changeTypeVersions().push(v);
  hist(t, actor, "draft", v.version);
  persist();
  audit(actor.id, "change.type.draft", "changeType", t.id, { after: { version: v.version } });
  return v;
}

export function updateTypeDraft(actor: User, typeId: string, patch: Partial<ChangeRuleBody>) {
  const v = ensureTypeDraft(actor, typeId);
  const before = JSON.parse(JSON.stringify(v.body));
  Object.assign(v.body, JSON.parse(JSON.stringify(patch)));
  v.updatedAt = nowIso();
  v.testedAt = undefined; // any change invalidates the last preview/test
  v.lastTest = undefined;
  persist();
  audit(actor.id, "change.type.update", "changeType", typeId, { before, after: v.body });
  return v;
}

const CTX_KEYS = ["environment", "risk", "impact", "urgency", "priority", "branch", "requestType", "classification", "ci", "service"];

/** Business control: no activation of an incomplete/invalid path. */
export function validateBody(type: ChangeType, b: ChangeRuleBody): string[] {
  const errs: string[] = [];
  if (!b.nameAr?.trim() || !b.nameEn?.trim()) errs.push("Arabic and English names are required");
  if (!CLASSIFICATIONS.includes(b.classification)) errs.push("Classification must be Standard, Normal or Emergency");
  if (!LEVELS.includes(b.risk)) errs.push("Invalid risk level");
  if (b.classification === "Standard") {
    if (!b.preApproved) errs.push("A Standard change must rely on a pre-approved template");
    if (b.risk === "High") errs.push("A Standard (pre-approved) change cannot be High risk");
  } else {
    if (b.preApproved) errs.push("Only Standard changes can be pre-approved");
    if (!b.stages.length) errs.push(`${b.classification} changes need at least one approval stage (Emergency does not bypass approvals)`);
  }
  b.stages.forEach((s, i) => {
    if (!s.nameEn?.trim()) errs.push(`Approval stage ${i + 1} needs a name`);
    if (!s.approvers.length) errs.push(`Approval stage "${s.nameEn}" has no approvers`);
    for (const a of s.approvers) {
      if (a.type === "group" && !usersWithGroup(a.value).length) errs.push(`Approval group "${a.value}" has no active members`);
      if (a.type === "user" && getUser(a.value)?.status !== "active") errs.push(`Approver "${a.value}" is not an active user`);
    }
    if (!(s.deadlineHours > 0)) errs.push(`Stage "${s.nameEn}" needs a deadline`);
  });
  if (!b.tasks.length) errs.push("At least one execution task is required");
  if (!getTeam(b.teamId)) errs.push(`Owner team "${b.teamId}" does not exist`);
  if (b.ownerId && !getUser(b.ownerId)) errs.push(`Owner "${b.ownerId}" does not exist`);
  const fields = type.ownsTemplate ? b.fields : getVersion(type.templateKey)?.fields ?? [];
  if (type.ownsTemplate && !fields.length) errs.push("The dynamic form has no fields");
  const fake = { fields, teamId: b.teamId, slaPolicyId: "SLA-CHG", taskTemplates: b.tasks } as unknown as TemplateVersion;
  errs.push(...validateVersion(fake));
  const keys = new Set([...fields.map((f) => f.key), ...CTX_KEYS]);
  for (const c of b.conditions) if (!keys.has(c.field.split(".")[0])) errs.push(`Condition references unknown field "${c.field}"`);
  if (b.window.required && !(fields.some((f) => f.key === "windowStart") && fields.some((f) => f.key === "windowEnd"))) errs.push("An execution window is required but the form has no windowStart/windowEnd fields");
  if (b.closure.requireRollbackPlan && !fields.some((f) => f.key === "rollbackPlan")) errs.push("A rollback plan is required but the form has no rollbackPlan field");
  if (b.risk === "High" && !b.closure.requireRollbackPlan) errs.push("High-risk changes must require a rollback plan");
  if (b.risk === "High" && !b.closure.pirRisk.includes("High")) errs.push("High-risk changes must require a post-implementation review");
  if (!b.closure.requireExecutionResult) errs.push("Execution result must be recorded before closure");
  if (b.classification === "Emergency" && !b.closure.requireTestResult) errs.push("Emergency changes must record a test result");
  // overlapping rule with the same priority on the same template = unresolved conflict
  for (const other of changeTypes()) {
    if (other.id === type.id || other.status !== "published" || other.templateKey !== type.templateKey) continue;
    const ob = typeVersion(other.id)?.body;
    if (ob && ob.order === b.order) errs.push(`Priority ${b.order} conflicts with published rule "${ob.nameEn}" on the same request type`);
  }
  return errs;
}

function sampleTicket(actor: User, type: ChangeType, b: ChangeRuleBody, data: Record<string, any>): Ticket {
  return { id: "PREVIEW", kind: "change", requesterId: "preview", beneficiaryId: actor.id, teamId: b.teamId, formData: data, priority: "Normal", impact: (data.impact as Level) ?? "Medium", urgency: "Medium", channel: "portal" } as unknown as Ticket;
}

/** BR-08-03 preview & test a rule against sample data (no records are created). */
export function testType(actor: User, typeId: string, sample: Record<string, any>): TestResult {
  assertCan(actor, "change.rules.manage", "changeType", typeId);
  const type = getChangeType(typeId) ?? fail("نوع التغيير غير موجود", "Change type not found");
  const v = draftOf(type.id) ?? typeVersion(type.id) ?? fail("لا يوجد إصدار", "No version");
  const b = v.body;
  const fields = type.ownsTemplate ? b.fields : getVersion(type.templateKey)?.fields ?? [];
  const form = evaluateForm(fields, sample, actor);
  const ctx = ruleCtx(form.data, actor, type.templateKey);
  const matches = conditionsMatch(b, ctx);
  const notes: string[] = [];
  let windowOk = true;
  try { checkWindow(b, form.data.windowStart, form.data.windowEnd); } catch (e: any) { windowOk = false; notes.push(e.messageEn ?? String(e)); }
  if (b.classification === "Standard") notes.push("Standard: pre-approved – no approval stages, tasks start immediately");
  if (b.classification === "Emergency") notes.push("Emergency: approvals still required; execution window lead time is waived");
  const t = sampleTicket(actor, type, b, form.data);
  const res: TestResult = {
    at: nowIso(), matches, formErrors: form.errors.map((e) => e.en), windowOk, notes,
    approvers: b.stages.map((s) => ({ stage: s.nameEn, names: resolveApprovers(s, t).map((id) => userName(id, "en")) })),
    tasks: b.tasks.filter((tt) => allMatch(tt.showIf, { ...form.data, priority: "Normal" })).map((tt) => tt.titleEn),
  };
  const errs = validateBody(type, b);
  if (errs.length) notes.push(...errs.map((e) => "Invalid path: " + e));
  if (v.status === "draft") { v.testedAt = nowIso(); v.lastTest = res; }
  hist(type, actor, "tested", v.version, `matches=${matches}; errors=${res.formErrors.length}`);
  persist();
  audit(actor.id, "change.type.test", "changeType", type.id, { after: res });
  return res;
}

export function publishType(actor: User, typeId: string) {
  assertCan(actor, "change.rules.manage", "changeType", typeId);
  const type = getChangeType(typeId) ?? fail("نوع التغيير غير موجود", "Change type not found");
  const v = draftOf(type.id) ?? fail("لا توجد مسودة للنشر", "No draft to publish");
  const errs = validateBody(type, v.body);
  if (errs.length) throw new DomainError("لا يمكن التفعيل – المسار غير مكتمل أو غير صالح: " + errs.join(" | "), "Cannot publish – incomplete or invalid path: " + errs.join(" | "), "VALIDATION");
  if (!v.testedAt) fail("يجب معاينة القاعدة واختبارها قبل النشر", "Preview and test the rule before publishing");
  const b = v.body;
  const tpl = getTemplate(type.templateKey)!;
  if (type.ownsTemplate) {
    const td = ensureDraft(actor, tpl.id);
    updateDraft(actor, td.id, { fields: b.fields, taskTemplates: b.tasks, teamId: b.teamId, requiresApproval: true, slaPolicyId: "SLA-CHG", defaultImpact: b.risk, notes: `Change type ${type.key} v${v.version}` });
    publishDraft(actor, td.id);
    if (!tpl.active) setTemplateActive(actor, tpl.id, true);
    tpl.nameAr = b.nameAr;
    tpl.nameEn = b.nameEn;
    tpl.descriptionAr = b.descriptionAr;
    tpl.descriptionEn = b.descriptionEn;
  }
  syncApprovalRule(actor, type, b, true);
  for (const o of changeTypeVersions()) if (o.typeId === type.id && o.status === "published") o.status = "retired";
  v.status = "published";
  v.publishedAt = nowIso();
  v.publishedById = actor.id;
  const before = { currentVersion: type.currentVersion, status: type.status };
  type.currentVersion = v.version;
  type.status = "published";
  hist(type, actor, "published", v.version);
  persist();
  audit(actor.id, "change.type.publish", "changeType", type.id, { before, after: { currentVersion: v.version, status: "published" } });
  return v;
}

function syncApprovalRule(actor: User, type: ChangeType, b: ChangeRuleBody, active: boolean) {
  const existing = type.approvalRuleId ? findRow<ApprovalRule>("approvalRules", type.approvalRuleId) : undefined;
  if (b.classification === "Standard" || !b.stages.length) {
    if (existing && existing.active) saveRule(actor, { ...stripRule(existing), active: false });
    return;
  }
  const input = {
    nameAr: `تغيير: ${b.nameAr}`, nameEn: `Change: ${b.nameEn}`, order: b.order, active, templateKeys: [type.templateKey],
    conditions: [{ field: "changeRule", op: "eq", value: type.id } as Condition], stages: b.stages,
  };
  const r = existing ? saveRule(actor, { ...input, id: existing.id }) : saveRule(actor, input);
  type.approvalRuleId = r.id;
}
const stripRule = (r: ApprovalRule) => ({ id: r.id, nameAr: r.nameAr, nameEn: r.nameEn, order: r.order, active: r.active, templateKeys: r.templateKeys, conditions: r.conditions, stages: r.stages });

export function setTypeEnabled(actor: User, typeId: string, enabled: boolean, reason: string) {
  assertCan(actor, "change.rules.manage", "changeType", typeId);
  const type = getChangeType(typeId) ?? fail("نوع التغيير غير موجود", "Change type not found");
  if (!reason?.trim()) fail("السبب مطلوب", "A reason is required");
  if (enabled && !type.currentVersion) fail("لا يوجد إصدار منشور", "No published version");
  const before = { status: type.status };
  type.status = enabled ? "published" : "disabled";
  if (type.ownsTemplate) setTemplateActive(actor, getTemplate(type.templateKey)!.id, enabled);
  const r = type.approvalRuleId ? findRow<ApprovalRule>("approvalRules", type.approvalRuleId) : undefined;
  if (r && typeVersion(type.id)?.body.classification !== "Standard") saveRule(actor, { ...stripRule(r), active: enabled });
  hist(type, actor, enabled ? "enabled" : "disabled", type.currentVersion, reason);
  persist();
  audit(actor.id, enabled ? "change.type.enable" : "change.type.disable", "changeType", type.id, { before, after: { status: type.status, reason } });
}

// ------------------------------------------------------------------ matching (flow 16)
export function ruleCtx(data: Record<string, any>, requester: User, templateKey: string, extra: Record<string, any> = {}) {
  return { ...data, environment: data.environment, risk: data.risk ?? data.impact, impact: data.impact, branch: requester.branchId, requestType: templateKey, ...extra };
}
function conditionsMatch(b: ChangeRuleBody, ctx: Record<string, any>) {
  if (!b.conditions.length) return true;
  return b.conditionMode === "or" ? anyMatch(b.conditions, ctx) : allMatch(b.conditions, ctx);
}
/** Highest-priority published rule for the request; equal priority on the top = unresolved conflict. */
export function matchChangeType(templateKey: string, ctx: Record<string, any>): { type?: ChangeType; version?: ChangeTypeVersion; conflict: string[] } {
  const cands = changeTypes()
    .filter((t) => t.status === "published" && t.templateKey === templateKey)
    .map((t) => ({ t, v: typeVersion(t.id)! }))
    .filter((x) => x.v && conditionsMatch(x.v.body, ctx))
    .sort((a, b) => a.v.body.order - b.v.body.order);
  if (!cands.length) return { conflict: [] };
  if (cands[1] && cands[1].v.body.order === cands[0].v.body.order) return { conflict: cands.filter((c) => c.v.body.order === cands[0].v.body.order).map((c) => c.t.id) };
  return { type: cands[0].t, version: cands[0].v, conflict: [] };
}

function checkWindow(b: ChangeRuleBody, start?: string, end?: string) {
  if (!start && !end) {
    if (b.window.required) fail("نافذة التنفيذ مطلوبة لهذا النوع", "An execution window is required for this change type");
    return;
  }
  if (!start || !end) fail("حدد بداية ونهاية نافذة التنفيذ", "Specify both window start and end");
  const s = new Date(start).toISOString();
  const e = new Date(end).toISOString();
  if (e <= s) fail("نهاية النافذة يجب أن تكون بعد بدايتها", "Window end must be after window start");
  if (b.classification !== "Emergency" && b.window.minLeadHours > 0 && s < addMinutes(nowIso(), b.window.minLeadHours * 60))
    fail(`يجب أن تبدأ النافذة بعد ${b.window.minLeadHours} ساعة على الأقل`, `The window must start at least ${b.window.minLeadHours}h from now (use an Emergency change for urgent work)`);
}

addGuard("ticket.create", "changes.match", ({ ticket: t, actor }: { ticket: Ticket; actor: User }) => {
  if (t.kind !== "change") return;
  if (!can(actor, "change.request")) fail("طلب التغيير متاح لموظفي التقنية المخولين", "Only authorized IT staff can request infrastructure changes");
  const key = (t as any).templateKey as string;
  const ctx = ruleCtx(t.formData, actor, key, { priority: t.priority, urgency: t.urgency });
  const m = matchChangeType(key, ctx);
  const prev = t.change;
  const b = m.version?.body;
  if (b) {
    checkWindow(b, t.formData.windowStart, t.formData.windowEnd);
    if (b.closure.requireRollbackPlan && !String(t.formData.rollbackPlan ?? "").trim()) fail("خطة التراجع إلزامية", "A rollback plan is required");
    t.formData.changeRule = m.type!.id;
  }
  t.change = {
    classification: b?.classification ?? ((t.formData.changeType as Classification) || "Normal"),
    risk: (b && LEVELS.includes(t.formData.risk) ? t.formData.risk : b?.risk) ?? "Medium",
    environment: t.formData.environment, windowStart: t.formData.windowStart ? new Date(t.formData.windowStart).toISOString() : undefined,
    windowEnd: t.formData.windowEnd ? new Date(t.formData.windowEnd).toISOString() : undefined, rollbackPlan: t.formData.rollbackPlan,
    stage: !b ? "ManagerReview" : b.classification === "Standard" ? "Scheduled" : "Approval",
    ruleId: m.type?.id, ruleVersion: m.version?.version, affectedCiIds: prev?.affectedCiIds ?? [],
  };
  if (m.conflict.length) (t.change as any).conflictRuleIds = m.conflict;
  if (b?.ownerId) (t.change as any).ownerId = b.ownerId;
});

on("ticket.created", "changes", ({ ticket: t, actorId }: { ticket: Ticket; actorId: string }) => {
  if (t.kind !== "change" || !t.change) return;
  const type = getChangeType(t.change.ruleId);
  const b = type ? typeVersion(type.id, t.change.ruleVersion)?.body : undefined;
  if (b?.classification === "Standard") {
    t.approvalState = "approved";
    logEvent(t.id, "system", "approval.preapproved", { note: `Standard change – pre-approved template ${type!.key} v${t.change.ruleVersion}` });
    createFulfillmentTasks(t, getVersion(t.templateId!, t.templateVersion), actorId);
  } else if (!b) {
    const why = (t.change as any).conflictRuleIds ? `conflicting rules: ${(t.change as any).conflictRuleIds.join(", ")}` : "no active rule matched";
    logEvent(t.id, "system", "change.manager_review", { note: why });
    notify(usersWithGroup("it_manager").map((u) => u.id), "change.manager_review", `Change ${t.id} needs manager review`, `Execution is stopped: ${why}.`, { ticketId: t.id, link: `/changes/${t.id}` });
  }
  if (b) stageNotify(t, b, `Change ${t.id} submitted (${b.classification})`);
  persist();
});

on("approval.approved", "changes", ({ ticketId, actorId }: { ticketId: string; actorId: string }) => {
  const t = getTicket(ticketId);
  if (!t || t.kind !== "change" || !t.change) return;
  t.change.stage = "Scheduled";
  logEvent(t.id, actorId, "change.stage", { to: "Scheduled", note: "Approvals complete – awaiting execution window" });
  persist();
});
on("approval.rejected", "changes", ({ ticketId, actorId, reason }: { ticketId: string; actorId: string; reason: string }) => {
  const t = getTicket(ticketId);
  if (!t || t.kind !== "change" || !t.change) return;
  t.change.stage = "Rejected";
  logEvent(t.id, actorId, "change.stage", { to: "Rejected", note: reason });
  persist();
});

function bodyOf(t: Ticket) {
  return t.change?.ruleId ? typeVersion(t.change.ruleId, t.change.ruleVersion)?.body : undefined;
}
function stageNotify(t: Ticket, b: ChangeRuleBody | undefined, subject: string) {
  const to = [t.requesterId, t.assigneeId, ...(b?.notifyGroups ?? []).flatMap((g) => usersWithGroup(g).map((u) => u.id))];
  notify(to, "change.stage", subject, `${t.subject} – stage: ${t.change?.stage}`, { ticketId: t.id, link: `/changes/${t.id}` });
}
function setStage(actor: User, t: Ticket, stage: NonNullable<Ticket["change"]>["stage"], note?: string) {
  const from = t.change!.stage;
  t.change!.stage = stage;
  t.version += 1;
  t.updatedAt = nowIso();
  logEvent(t.id, actor.id, "change.stage", { from, to: stage, note });
  audit(actor.id, "change.stage", "ticket", t.id, { before: { stage: from }, after: { stage, note } });
  stageNotify(t, bodyOf(t), `Change ${t.id}: ${stage}`);
  persist();
}
function mustChange(id: string) {
  const t = mustTicket(id);
  if (t.kind !== "change" || !t.change) fail("السجل ليس طلب تغيير", "Record is not a change");
  return t;
}
function assertExecutor(actor: User, t: Ticket) {
  assertCan(actor, "change.execute", "ticket", t.id);
  if (!canWork(actor, t)) fail("التنفيذ متاح لمالك التغيير أو مدير الفريق", "Only the change owner or team manager can do this");
  if (TERMINAL_STATUSES.includes(t.status)) fail("طلب التغيير مغلق", "Change is closed");
}

/** Flow 16 "match active rule? no → manager review": assign a published rule or reject. */
export function managerReview(actor: User, id: string, decision: "assign" | "reject", input: { typeId?: string; reason: string }) {
  const t = mustChange(id);
  assertCan(actor, "change.review", "ticket", t.id);
  if (!canAssign(actor, t)) fail("المراجعة متاحة لمدير تقنية المعلومات أو مدير الفريق", "Only the IT manager or team manager can review");
  if (t.change!.stage !== "ManagerReview") fail("الطلب ليس بانتظار مراجعة المدير", "Change is not awaiting manager review");
  if (!input.reason?.trim()) fail("السبب مطلوب", "A reason is required");
  if (decision === "reject") {
    transition(actor, t.id, "Rejected", { reason: input.reason });
    t.approvalState = "rejected";
    setStage(actor, t, "Rejected", input.reason);
    return t;
  }
  const type = getChangeType(input.typeId) ?? fail("اختر قاعدة منشورة", "Select a published rule");
  if (type.status !== "published" || type.templateKey !== (t as any).templateKey) fail("القاعدة غير منشورة أو لا تخص نوع الطلب", "Rule is not published or does not apply to this request type");
  const v = typeVersion(type.id)!;
  t.change!.ruleId = type.id;
  t.change!.ruleVersion = v.version;
  t.change!.classification = v.body.classification;
  t.change!.risk = v.body.risk;
  delete (t.change as any).conflictRuleIds;
  t.formData.changeRule = type.id;
  logEvent(t.id, actor.id, "change.rule_assigned", { note: `${type.key} v${v.version}: ${input.reason}` });
  audit(actor.id, "change.manager_review", "ticket", t.id, { after: { typeId: type.id, version: v.version, reason: input.reason } });
  if (v.body.classification === "Standard") {
    t.approvalState = "approved";
    createFulfillmentTasks(t, getVersion(t.templateId!, t.templateVersion), actor.id);
    setStage(actor, t, "Scheduled", input.reason);
  } else {
    const rule = findRow<ApprovalRule>("approvalRules", type.approvalRuleId) ?? fail("لا توجد مصفوفة موافقات للقاعدة", "Rule has no approval matrix");
    const run = startApproval(t, rule);
    t.approvalState = "pending";
    t.approvalRunId = run.id;
    setStage(actor, t, "Approval", input.reason);
  }
  persist();
  return t;
}

export function reschedule(actor: User, id: string, windowStart: string, windowEnd: string) {
  const t = mustChange(id);
  assertExecutor(actor, t);
  if (!["Approval", "Scheduled", "ManagerReview"].includes(t.change!.stage)) fail("لا يمكن تعديل النافذة في هذه المرحلة", "The window cannot be changed at this stage");
  const b = bodyOf(t);
  if (b) checkWindow(b, windowStart, windowEnd);
  else if (!(windowEnd > windowStart)) fail("نهاية النافذة يجب أن تكون بعد بدايتها", "Window end must be after window start");
  const before = { windowStart: t.change!.windowStart, windowEnd: t.change!.windowEnd };
  t.change!.windowStart = new Date(windowStart).toISOString();
  t.change!.windowEnd = new Date(windowEnd).toISOString();
  logEvent(t.id, actor.id, "change.window", { note: `${t.change!.windowStart} → ${t.change!.windowEnd}` });
  audit(actor.id, "change.reschedule", "ticket", t.id, { before, after: { windowStart, windowEnd } });
  persist();
}

/** Flow 16: approved? → check schedule (execution window) → execute. */
export function startExecution(actor: User, id: string) {
  const t = mustChange(id);
  assertExecutor(actor, t);
  if (t.approvalState !== "approved") fail("لا يمكن التنفيذ قبل اكتمال الموافقات المطلوبة", "Execution cannot start before required approvals are complete");
  if (t.change!.stage !== "Scheduled") fail("الطلب ليس في مرحلة الجدولة", "Change is not scheduled");
  if (!t.change!.ruleId) fail("لا توجد قاعدة مطبقة", "No rule applied");
  const now = nowIso();
  if (t.change!.classification !== "Emergency" && t.change!.windowStart) {
    if (now < t.change!.windowStart || (t.change!.windowEnd && now > t.change!.windowEnd)) fail("خارج نافذة التنفيذ المعتمدة", "Outside the approved execution window");
  }
  if (t.status === "Assigned" || t.status === "Pending") transition(actor, t.id, "InProgress");
  else if (t.status === "New") fail("يجب إسناد طلب التغيير أولاً", "Assign the change first");
  setStage(actor, t, "Executing");
}

export function recordExecution(actor: User, id: string, executionResult: string) {
  const t = mustChange(id);
  assertExecutor(actor, t);
  if (t.change!.stage !== "Executing") fail("التنفيذ لم يبدأ", "Execution has not started");
  if (!executionResult?.trim()) fail("نتيجة التنفيذ مطلوبة", "An execution result is required");
  t.change!.executionResult = executionResult.trim();
  setStage(actor, t, "Testing", executionResult);
}

/** test passed? no → rollback/review; yes → evidence/review. */
export function recordTest(actor: User, id: string, input: { passed: boolean; evidence?: string; failureReason?: string }) {
  const t = mustChange(id);
  assertExecutor(actor, t);
  if (t.change!.stage !== "Testing") fail("سجّل نتيجة التنفيذ أولاً", "Record the execution result first");
  const b = bodyOf(t);
  if (input.passed) {
    if ((b?.closure.requireEvidence ?? true) && !input.evidence?.trim()) fail("الدليل مطلوب عند نجاح الاختبار", "Evidence is required when the test passes");
    t.change!.testResult = "passed";
    t.change!.evidence = input.evidence?.trim();
    setStage(actor, t, "Completed", "Test passed");
  } else {
    if (!input.failureReason?.trim()) fail("سبب الفشل مطلوب", "A failure reason is required");
    t.change!.testResult = "failed";
    t.change!.failureReason = input.failureReason.trim();
    t.change!.evidence = input.evidence?.trim() || t.change!.evidence;
    logEvent(t.id, actor.id, "change.test_failed", { note: input.failureReason });
    audit(actor.id, "change.test", "ticket", t.id, { after: { testResult: "failed", failureReason: input.failureReason } });
    persist();
  }
}

export function recordRollback(actor: User, id: string, notes: string) {
  const t = mustChange(id);
  assertExecutor(actor, t);
  if (t.change!.testResult !== "failed") fail("التراجع يتم عند فشل الاختبار", "Rollback applies when the test failed");
  if (!notes?.trim()) fail("وصف التراجع مطلوب", "Rollback notes are required");
  t.change!.evidence = [t.change!.evidence, `Rollback: ${notes.trim()}`].filter(Boolean).join("\n");
  setStage(actor, t, "RolledBack", notes);
}

export function recordPir(actor: User, id: string, notes: string) {
  const t = mustChange(id);
  assertExecutor(actor, t);
  if (!["Completed", "RolledBack"].includes(t.change!.stage)) fail("المراجعة بعد التنفيذ تتم بعد الإكمال أو التراجع", "PIR is done after completion or rollback");
  if (!notes?.trim()) fail("ملاحظات المراجعة مطلوبة", "PIR notes are required");
  t.change!.pirNotes = notes.trim();
  logEvent(t.id, actor.id, "change.pir", { note: notes });
  audit(actor.id, "change.pir", "ticket", t.id, { after: { pirNotes: notes } });
  persist();
}

export function setChangeCis(actor: User, id: string, ciIds: string[]) {
  const t = mustChange(id);
  if (!canView(actor, t) || !can(actor, "change.request")) fail("غير مخول", "Not authorized");
  const before = { affectedCiIds: t.change!.affectedCiIds };
  t.change!.affectedCiIds = Array.from(new Set(ciIds.filter((c) => find("cis", c))));
  logEvent(t.id, actor.id, "change.cis", { note: t.change!.affectedCiIds.join(", ") });
  audit(actor.id, "change.cis", "ticket", t.id, { before, after: { affectedCiIds: t.change!.affectedCiIds } });
  persist();
}

/** Closure requirements per rule (enforced on Resolve and Close). */
export function closureGaps(t: Ticket): { ar: string; en: string }[] {
  const c = t.change;
  if (!c) return [];
  const b = bodyOf(t);
  const gaps: { ar: string; en: string }[] = [];
  if (!["Completed", "RolledBack"].includes(c.stage)) gaps.push({ ar: "لم يكتمل التنفيذ والاختبار (أو التراجع)", en: "Execution and testing (or rollback) not completed" });
  if ((b?.closure.requireExecutionResult ?? true) && !c.executionResult) gaps.push({ ar: "نتيجة التنفيذ غير مسجلة", en: "Execution result not recorded" });
  if ((b?.closure.requireTestResult ?? true) && !c.testResult) gaps.push({ ar: "نتيجة الاختبار غير مسجلة", en: "Test result not recorded" });
  if (c.testResult === "passed" && (b?.closure.requireEvidence ?? true) && !c.evidence) gaps.push({ ar: "الدليل غير مرفق", en: "Evidence missing" });
  if (c.testResult === "failed" && (c.stage !== "RolledBack" || !c.failureReason)) gaps.push({ ar: "فشل الاختبار دون تراجع موثق", en: "Test failed without a documented rollback" });
  if (((b?.closure.pirRisk ?? ["High"]).includes(c.risk) || c.stage === "RolledBack") && !c.pirNotes) gaps.push({ ar: "المراجعة بعد التنفيذ مطلوبة", en: "Post-implementation review required" });
  return gaps;
}
addGuard("ticket.transition", "changes.closure", ({ ticket, to }: { ticket: Ticket; to: string }) => {
  if (ticket.kind !== "change" || !["Resolved", "Closed"].includes(to)) return;
  const g = closureGaps(ticket);
  if (g.length) throw new DomainError("لا يمكن إغلاق التغيير: " + g.map((x) => x.ar).join(" • "), "Cannot close the change: " + g.map((x) => x.en).join(" • "), "VALIDATION");
});

/** Convenience used by /changes/new and tests. */
export function submitChange(actor: User, typeKeyOrTemplate: string, form: Record<string, any>, opts: { subject?: string; ciIds?: string[] } = {}) {
  const type = getChangeType(typeKeyOrTemplate);
  const templateKey = type?.templateKey ?? typeKeyOrTemplate;
  return createTicket(actor, { templateId: templateKey, form, subject: opts.subject, extra: { change: { affectedCiIds: (opts.ciIds ?? []).filter((c) => find("cis", c)) } as any } });
}

registerAttachmentViewer("change", (u, id) => { const t = getTicket(id); return !!t && canView(u, t); });

registerDataset({
  key: "itsm.changes", labelAr: "طلبات التغيير", labelEn: "Changes", permission: "reports.view.own",
  columns: [
    { key: "id", labelAr: "الرقم", labelEn: "ID", type: "string" }, { key: "subject", labelAr: "الموضوع", labelEn: "Subject", type: "string" },
    { key: "type", labelAr: "النوع", labelEn: "Change type", type: "string" }, { key: "ruleVersion", labelAr: "إصدار القاعدة", labelEn: "Rule version", type: "number" },
    { key: "classification", labelAr: "التصنيف", labelEn: "Classification", type: "string" }, { key: "risk", labelAr: "المخاطر", labelEn: "Risk", type: "string" },
    { key: "stage", labelAr: "المرحلة", labelEn: "Stage", type: "string" }, { key: "status", labelAr: "الحالة", labelEn: "Status", type: "string" },
    { key: "approval", labelAr: "الموافقة", labelEn: "Approval", type: "string" }, { key: "windowStart", labelAr: "بداية النافذة", labelEn: "Window start", type: "date" },
    { key: "testResult", labelAr: "نتيجة الاختبار", labelEn: "Test result", type: "string" }, { key: "requester", labelAr: "مقدم الطلب", labelEn: "Requester", type: "string" },
    { key: "createdAt", labelAr: "تاريخ الإنشاء", labelEn: "Created", type: "date" }, { key: "closedAt", labelAr: "تاريخ الإغلاق", labelEn: "Closed", type: "date" },
  ],
  rows: (user) => visibleChanges(user).map((t) => ({
    id: t.id, subject: t.subject, type: getChangeType(t.change?.ruleId)?.key ?? "", ruleVersion: t.change?.ruleVersion ?? "", classification: t.change?.classification, risk: t.change?.risk,
    stage: t.change?.stage, status: t.status, approval: t.approvalState, windowStart: t.change?.windowStart ?? "", testResult: t.change?.testResult ?? "",
    requester: userName(t.requesterId, "en"), createdAt: t.createdAt, closedAt: t.closedAt ?? "",
  })),
  link: (r) => `/changes/${r.id}`,
});

registerDemo("changes", () => {
  const u = (id: string) => getUser(id)!;
  const start = addMinutes(nowIso(), 3 * 24 * 60).slice(0, 16);
  const end = addMinutes(nowIso(), 3 * 24 * 60 + 120).slice(0, 16);
  const fw = col<any>("cis").find((c) => c.externalId === "fw-ruh-01")?.id;
  submitChange(u("u-sp3"), "firewall", {
    firewall: "FW-RUH-01", environment: "Production", source: "10.20.0.0/24", destination: "10.50.1.10", protocol: "TCP", port: "443", expiry: "2027-06-30",
    purpose: "Allow claims app servers to reach the new payment gateway", impact: "Medium", windowStart: start, windowEnd: end, rollbackPlan: "Remove the rule and restore the saved policy backup",
  }, { subject: "Open TCP 443 from claims subnet to payment gateway", ciIds: fw ? [fw] : [] });
  submitChange(u("u-sp1"), "device-config", { asset: "LAP-00123", location: "Riyadh", deviceType: "Laptop", checklist: "BitLocker on; AV updated; VPN profile installed", impact: "Low" }, { subject: "Standard laptop hardening" });
});

/**
 * Service catalog (Module 03, §17): Category → Subcategory → Request Type → Dynamic Form → Approval/SLA.
 * Every template change is a new version; tickets keep the version they were created with (BR-03-03).
 */
import { col, find, insert, nextId, persist } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { assertCan } from "../rbac";
import { fail } from "../errors";
import type { Level, Role, TicketKind, User } from "../types";
import { validateFields, type Condition, type FieldDef } from "./forms";
import { getTeam } from "../directory";

export interface Category { id: string; nameAr: string; nameEn: string; parentId?: string; active: boolean; order: number }
export interface TaskTemplate {
  key: string;
  titleAr: string;
  titleEn: string;
  teamId?: string;
  dependsOn?: string[];
  checklist?: string[];
  evidenceRequired?: boolean;
  showIf?: Condition[];
}
export interface TemplateVersion {
  id: string;
  templateId: string;
  version: number;
  status: "draft" | "published" | "retired";
  fields: FieldDef[];
  teamId: string;
  slaPolicyId: string;
  requiresApproval: boolean;
  taskTemplates: TaskTemplate[];
  defaultImpact: Level;
  defaultUrgency: Level;
  createdAt: string;
  createdById: string;
  publishedAt?: string;
  publishedById?: string;
  notes?: string;
}
export interface ServiceTemplate {
  id: string;
  key: string;
  kind: TicketKind;
  categoryId: string;
  subcategoryId?: string;
  nameAr: string;
  nameEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
  icon?: string;
  active: boolean;
  currentVersion?: number;
  /** who may see/submit (BR-01-01): empty = everyone */
  audienceRoles: Role[];
  audienceDepartmentIds: string[];
  /** BRD module id this template serves, e.g. "13" for licenses */
  module?: string;
}

export const categories = () => col<Category>("categories");
export const templates = () => col<ServiceTemplate>("templates");
export const versions = () => col<TemplateVersion>("templateVersions");

export function getTemplate(idOrKey: string) {
  return templates().find((t) => t.id === idOrKey || t.key === idOrKey);
}
export function getVersion(templateId: string, version?: number) {
  const t = getTemplate(templateId);
  if (!t) return undefined;
  const v = version ?? t.currentVersion;
  return versions().find((x) => x.templateId === t.id && x.version === v);
}
export function latestDraft(templateId: string) {
  return versions().filter((v) => v.templateId === templateId && v.status === "draft").sort((a, b) => b.version - a.version)[0];
}

/** Templates visible to a user in the portal (BR-01-01: "by permissions"). */
export function visibleTemplates(user: User) {
  return templates().filter((t) => t.active && t.currentVersion && canUseTemplate(user, t));
}
export function canUseTemplate(user: User, t: ServiceTemplate) {
  if (t.audienceRoles.length && !user.roles.some((r) => t.audienceRoles.includes(r))) return false;
  if (t.audienceDepartmentIds.length && !t.audienceDepartmentIds.includes(user.departmentId)) return false;
  return true;
}

export function createCategory(actor: User, input: { nameAr: string; nameEn: string; parentId?: string }) {
  assertCan(actor, "catalog.manage", "category");
  if (!input.nameAr || !input.nameEn) fail("الاسم العربي والإنجليزي مطلوبان", "Arabic and English names are required");
  const c = insert<Category>("categories", { ...input, active: true, order: categories().length + 1 }, "CAT");
  audit(actor.id, "catalog.category.create", "category", c.id, { after: c });
  return c;
}

export function createTemplate(
  actor: User,
  input: { key: string; kind: TicketKind; categoryId: string; subcategoryId?: string; nameAr: string; nameEn: string; descriptionAr?: string; descriptionEn?: string; teamId: string; slaPolicyId: string },
) {
  assertCan(actor, "catalog.manage", "template");
  if (!/^[a-z0-9-]+$/.test(input.key)) fail("المفتاح يجب أن يكون أحرفًا إنجليزية صغيرة وأرقامًا وشرطات", "Key must be lowercase letters, digits and dashes");
  if (getTemplate(input.key)) fail("يوجد نوع خدمة بنفس المفتاح", "A service type with this key already exists");
  if (!find("categories", input.categoryId)) fail("التصنيف غير موجود", "Category not found");
  const t = insert<ServiceTemplate>("templates", {
    key: input.key, kind: input.kind, categoryId: input.categoryId, subcategoryId: input.subcategoryId || undefined,
    nameAr: input.nameAr, nameEn: input.nameEn, descriptionAr: input.descriptionAr, descriptionEn: input.descriptionEn,
    active: true, audienceRoles: [], audienceDepartmentIds: [],
  }, "SVC");
  insert<TemplateVersion>("templateVersions", {
    templateId: t.id, version: 1, status: "draft",
    fields: [
      { key: "details", labelAr: "التفاصيل", labelEn: "Details", type: "textarea", required: true },
    ],
    teamId: input.teamId, slaPolicyId: input.slaPolicyId, requiresApproval: false, taskTemplates: [],
    defaultImpact: "Medium", defaultUrgency: "Medium", createdAt: nowIso(), createdById: actor.id,
  }, "TV");
  audit(actor.id, "catalog.template.create", "template", t.id, { after: t });
  return t;
}

/** Create (or return) a draft version cloned from the current published version. */
export function ensureDraft(actor: User, templateId: string) {
  assertCan(actor, "catalog.manage", "template", templateId);
  const t = getTemplate(templateId) ?? fail("نوع الخدمة غير موجود", "Service type not found");
  const existing = latestDraft(t.id);
  if (existing) return existing;
  const cur = getVersion(t.id);
  const maxV = Math.max(0, ...versions().filter((v) => v.templateId === t.id).map((v) => v.version));
  const base = cur ?? versions().filter((v) => v.templateId === t.id).sort((a, b) => b.version - a.version)[0];
  const draft = insert<TemplateVersion>("templateVersions", {
    ...JSON.parse(JSON.stringify(base)), id: nextId("TV"), version: maxV + 1, status: "draft",
    createdAt: nowIso(), createdById: actor.id, publishedAt: undefined, publishedById: undefined,
  });
  audit(actor.id, "catalog.version.draft", "template", t.id, { after: { version: draft.version } });
  return draft;
}

export function updateDraft(actor: User, versionId: string, patch: Partial<Pick<TemplateVersion, "fields" | "teamId" | "slaPolicyId" | "requiresApproval" | "taskTemplates" | "defaultImpact" | "defaultUrgency" | "notes">>) {
  assertCan(actor, "catalog.manage", "templateVersion", versionId);
  const v = find<TemplateVersion>("templateVersions", versionId) ?? fail("الإصدار غير موجود", "Version not found");
  if (v.status !== "draft") fail("لا يمكن تعديل إصدار منشور؛ أنشئ مسودة جديدة", "Published versions are immutable; create a new draft");
  const before = JSON.parse(JSON.stringify(v));
  Object.assign(v, patch);
  persist();
  audit(actor.id, "catalog.version.update", "templateVersion", v.id, { before, after: v });
  return v;
}

export function validateVersion(v: TemplateVersion): string[] {
  const errs = validateFields(v.fields);
  if (!getTeam(v.teamId)) errs.push(`Team "${v.teamId}" does not exist`);
  if (!find("slaPolicies", v.slaPolicyId)) errs.push(`SLA policy "${v.slaPolicyId}" does not exist`);
  const keys = new Set<string>();
  for (const tt of v.taskTemplates) {
    if (keys.has(tt.key)) errs.push(`Duplicate task key "${tt.key}"`);
    keys.add(tt.key);
    if (tt.teamId && !getTeam(tt.teamId)) errs.push(`Task "${tt.key}" team "${tt.teamId}" does not exist`);
  }
  for (const tt of v.taskTemplates) for (const d of tt.dependsOn ?? []) if (!keys.has(d)) errs.push(`Task "${tt.key}" depends on unknown task "${d}"`);
  // cycle detection
  const graph = new Map(v.taskTemplates.map((t) => [t.key, t.dependsOn ?? []]));
  const state = new Map<string, number>();
  const visit = (k: string): boolean => {
    if (state.get(k) === 1) return true;
    if (state.get(k) === 2) return false;
    state.set(k, 1);
    for (const d of graph.get(k) ?? []) if (visit(d)) return true;
    state.set(k, 2);
    return false;
  };
  for (const k of graph.keys()) if (visit(k)) { errs.push("Task dependencies contain a cycle"); break; }
  return errs;
}

export function publishDraft(actor: User, versionId: string) {
  assertCan(actor, "catalog.manage", "templateVersion", versionId);
  const v = find<TemplateVersion>("templateVersions", versionId) ?? fail("الإصدار غير موجود", "Version not found");
  if (v.status !== "draft") fail("الإصدار منشور مسبقًا", "Version already published");
  const errs = validateVersion(v);
  if (errs.length) fail("لا يمكن النشر: " + errs.join(" | "), "Cannot publish: " + errs.join(" | "));
  const t = getTemplate(v.templateId)!;
  for (const other of versions()) if (other.templateId === t.id && other.status === "published") other.status = "retired";
  v.status = "published";
  v.publishedAt = nowIso();
  v.publishedById = actor.id;
  const before = { currentVersion: t.currentVersion };
  t.currentVersion = v.version;
  persist();
  audit(actor.id, "catalog.version.publish", "template", t.id, { before, after: { currentVersion: v.version } });
  return v;
}

export function setTemplateActive(actor: User, templateId: string, active: boolean) {
  assertCan(actor, "catalog.manage", "template", templateId);
  const t = getTemplate(templateId) ?? fail("نوع الخدمة غير موجود", "Service type not found");
  t.active = active;
  persist();
  audit(actor.id, active ? "catalog.template.enable" : "catalog.template.disable", "template", t.id);
}

export function setAudience(actor: User, templateId: string, roles: Role[], departmentIds: string[]) {
  assertCan(actor, "catalog.manage", "template", templateId);
  const t = getTemplate(templateId) ?? fail("نوع الخدمة غير موجود", "Service type not found");
  const before = { roles: t.audienceRoles, departmentIds: t.audienceDepartmentIds };
  t.audienceRoles = roles;
  t.audienceDepartmentIds = departmentIds;
  persist();
  audit(actor.id, "catalog.template.audience", "template", t.id, { before, after: { roles, departmentIds } });
}

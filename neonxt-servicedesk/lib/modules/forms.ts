/**
 * Dynamic form engine (BR-03-02, flow 06): conditional visibility, conditional required,
 * dependent lists, HR prefill (read-only), server-side validation. Shared by catalog,
 * change rules and license request templates.
 */
import type { User } from "../types";
import { getBranch, getDept, getUser } from "../directory";

export interface FieldOption { value: string; labelAr: string; labelEn: string; parent?: string }
export interface Condition { field: string; op: "eq" | "neq" | "in" | "nin" | "notEmpty" | "empty" | "gt" | "gte" | "lt" | "contains"; value?: any }
export type FieldType = "text" | "textarea" | "number" | "date" | "datetime" | "select" | "multiselect" | "checkbox" | "email" | "cidr" | "user" | "readonly";
export interface FieldDef {
  key: string;
  labelAr: string;
  labelEn: string;
  type: FieldType;
  required?: boolean;
  requiredIf?: Condition[];
  showIf?: Condition[];
  options?: FieldOption[];
  /** dependent list: options filtered by `option.parent === data[dependsOn]` */
  dependsOn?: string;
  /** read-only value pulled from the HR profile of the beneficiary */
  prefill?: "name" | "employeeNo" | "department" | "branch" | "email" | "jobTitle" | "costCenter";
  min?: number;
  max?: number;
  pattern?: string;
  /** date fields: value must be after this other date field */
  afterField?: string;
  helpAr?: string;
  helpEn?: string;
}

const CIDR_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}(\/(3[0-2]|[12]?\d))?$/;

function get(data: Record<string, any>, path: string) {
  return path.split(".").reduce((o: any, k) => (o == null ? undefined : o[k]), data);
}

export function evalCondition(c: Condition, data: Record<string, any>): boolean {
  const v = get(data, c.field);
  switch (c.op) {
    case "eq": return String(v ?? "") === String(c.value ?? "");
    case "neq": return String(v ?? "") !== String(c.value ?? "");
    case "in": return Array.isArray(c.value) && c.value.map(String).includes(String(v ?? ""));
    case "nin": return Array.isArray(c.value) && !c.value.map(String).includes(String(v ?? ""));
    case "notEmpty": return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v) !== "";
    case "empty": return Array.isArray(v) ? v.length === 0 : v === undefined || v === null || String(v) === "";
    case "gt": return Number(v) > Number(c.value);
    case "gte": return Number(v) >= Number(c.value);
    case "lt": return Number(v) < Number(c.value);
    case "contains": return String(v ?? "").toLowerCase().includes(String(c.value ?? "").toLowerCase());
  }
  return false;
}
export const allMatch = (cs: Condition[] | undefined, data: Record<string, any>) => (cs ?? []).every((c) => evalCondition(c, data));
export const anyMatch = (cs: Condition[] | undefined, data: Record<string, any>) => (cs ?? []).some((c) => evalCondition(c, data));

export function prefillValue(f: FieldDef, u: User | undefined, lang: "ar" | "en" = "ar"): string {
  if (!u || !f.prefill) return "";
  switch (f.prefill) {
    case "name": return lang === "ar" ? u.nameAr : u.nameEn;
    case "employeeNo": return u.employeeNo;
    case "department": { const d = getDept(u.departmentId); return d ? (lang === "ar" ? d.nameAr : d.nameEn) : ""; }
    case "branch": { const b = getBranch(u.branchId); return b ? (lang === "ar" ? b.nameAr : b.nameEn) : ""; }
    case "email": return u.email;
    case "jobTitle": return u.jobTitle;
    case "costCenter": return u.costCenter;
  }
}

export function optionsFor(f: FieldDef, data: Record<string, any>): FieldOption[] {
  const opts = f.options ?? [];
  if (!f.dependsOn) return opts;
  const parent = data[f.dependsOn];
  return opts.filter((o) => o.parent === undefined || String(o.parent) === String(parent ?? ""));
}

export interface FormResult { data: Record<string, any>; errors: { key: string; ar: string; en: string }[]; visible: string[] }

/**
 * Validates raw input against a field list. Hidden fields are dropped, prefilled fields are
 * overwritten from HR data, dependent values must belong to the selected parent.
 */
export function evaluateForm(fields: FieldDef[], raw: Record<string, any>, beneficiary?: User): FormResult {
  const data: Record<string, any> = {};
  const errors: FormResult["errors"] = [];
  const visible: string[] = [];
  for (const f of fields) {
    if (f.showIf && !allMatch(f.showIf, data)) continue; // hidden -> value discarded
    visible.push(f.key);
    let v: any = raw[f.key];
    if (f.prefill) {
      data[f.key] = prefillValue(f, beneficiary, "en");
      continue;
    }
    if (f.type === "readonly") continue;
    if (f.type === "multiselect") v = Array.isArray(v) ? v.filter(Boolean) : v ? [v] : [];
    else if (f.type === "checkbox") v = v === true || v === "on" || v === "true" || v === "1";
    else v = v === undefined || v === null ? "" : String(v).trim();
    const empty = Array.isArray(v) ? v.length === 0 : v === "" || v === false;
    const required = f.required || (f.requiredIf ? allMatch(f.requiredIf, data) : false);
    if (empty) {
      if (required) errors.push({ key: f.key, ar: `الحقل «${f.labelAr}» إلزامي`, en: `"${f.labelEn}" is required` });
      continue;
    }
    if (f.type === "select" || f.type === "multiselect") {
      const allowed = optionsFor(f, data).map((o) => o.value);
      const vals = Array.isArray(v) ? v : [v];
      const bad = vals.filter((x: string) => !allowed.includes(x));
      if (bad.length) {
        errors.push({ key: f.key, ar: `قيمة غير صالحة أو غير تابعة للتصنيف المختار في «${f.labelAr}»`, en: `Invalid or non-dependent value for "${f.labelEn}"` });
        continue;
      }
    }
    if (f.type === "number") {
      const n = Number(v);
      if (isNaN(n)) { errors.push({ key: f.key, ar: `«${f.labelAr}» يجب أن يكون رقمًا`, en: `"${f.labelEn}" must be a number` }); continue; }
      if (f.min !== undefined && n < f.min) { errors.push({ key: f.key, ar: `«${f.labelAr}» أقل من الحد المسموح (${f.min})`, en: `"${f.labelEn}" must be ≥ ${f.min}` }); continue; }
      if (f.max !== undefined && n > f.max) { errors.push({ key: f.key, ar: `«${f.labelAr}» أكبر من الحد المسموح (${f.max})`, en: `"${f.labelEn}" must be ≤ ${f.max}` }); continue; }
      v = n;
    }
    if (f.type === "cidr") {
      const parts = String(v).split(/[,\s]+/).filter(Boolean);
      if (!parts.every((p) => CIDR_RE.test(p))) { errors.push({ key: f.key, ar: `صيغة IP/CIDR غير صحيحة في «${f.labelAr}»`, en: `Invalid IP/CIDR format in "${f.labelEn}"` }); continue; }
    }
    if (f.type === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v))) {
      errors.push({ key: f.key, ar: `بريد إلكتروني غير صحيح في «${f.labelAr}»`, en: `Invalid email in "${f.labelEn}"` }); continue;
    }
    if ((f.type === "date" || f.type === "datetime") && isNaN(new Date(String(v)).getTime())) {
      errors.push({ key: f.key, ar: `تاريخ غير صحيح في «${f.labelAr}»`, en: `Invalid date in "${f.labelEn}"` }); continue;
    }
    if ((f.type === "date" || f.type === "datetime") && f.afterField && data[f.afterField] && new Date(String(v)) <= new Date(String(data[f.afterField]))) {
      errors.push({ key: f.key, ar: `«${f.labelAr}» يجب أن يكون بعد ${f.afterField}`, en: `"${f.labelEn}" must be after ${f.afterField}` }); continue;
    }
    if (f.type === "user" && getUser(String(v))?.status !== "active") {
      errors.push({ key: f.key, ar: `الموظف المختار في «${f.labelAr}» غير صالح`, en: `Invalid employee in "${f.labelEn}"` }); continue;
    }
    if (f.pattern && !new RegExp(f.pattern).test(String(v))) {
      errors.push({ key: f.key, ar: `صيغة غير صحيحة في «${f.labelAr}»`, en: `Invalid format in "${f.labelEn}"` }); continue;
    }
    data[f.key] = v;
  }
  return { data, errors, visible };
}

/** Structural validation before publishing a form (flow 05 "valid active references?"). */
export function validateFields(fields: FieldDef[]): string[] {
  const errs: string[] = [];
  const seen = new Set<string>();
  for (const f of fields) {
    if (!f.key || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(f.key)) errs.push(`Invalid field key "${f.key}"`);
    if (seen.has(f.key)) errs.push(`Duplicate field key "${f.key}"`);
    if (!f.labelAr || !f.labelEn) errs.push(`Field "${f.key}" needs Arabic and English labels`);
    for (const c of [...(f.showIf ?? []), ...(f.requiredIf ?? [])]) {
      if (!seen.has(c.field.split(".")[0])) errs.push(`Field "${f.key}" condition references "${c.field}" which is not an earlier field`);
    }
    if (f.dependsOn) {
      if (!seen.has(f.dependsOn)) errs.push(`Field "${f.key}" depends on unknown/later field "${f.dependsOn}"`);
      if (!(f.options ?? []).every((o) => o.parent !== undefined)) errs.push(`Dependent field "${f.key}" options must all declare a parent`);
    }
    if ((f.type === "select" || f.type === "multiselect") && !(f.options ?? []).length) errs.push(`Field "${f.key}" has no options`);
    seen.add(f.key);
  }
  return errs;
}

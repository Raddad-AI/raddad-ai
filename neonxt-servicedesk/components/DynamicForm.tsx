"use client";
/**
 * Client renderer for FieldDef[] (catalog templates, change rules, license request templates).
 * Mirrors the server rules for UX only – the server re-validates everything (lib/modules/forms.ts).
 */
import { useMemo, useState } from "react";
import type { FieldDef, Condition } from "@/lib/modules/forms";

function ev(c: Condition, d: Record<string, any>) {
  const v = d[c.field];
  switch (c.op) {
    case "eq": return String(v ?? "") === String(c.value ?? "");
    case "neq": return String(v ?? "") !== String(c.value ?? "");
    case "in": return Array.isArray(c.value) && c.value.map(String).includes(String(v ?? ""));
    case "nin": return Array.isArray(c.value) && !c.value.map(String).includes(String(v ?? ""));
    case "notEmpty": return v !== undefined && v !== "" && v !== false;
    case "empty": return v === undefined || v === "" || v === false;
    case "gt": return Number(v) > Number(c.value);
    case "gte": return Number(v) >= Number(c.value);
    case "lt": return Number(v) < Number(c.value);
    case "contains": return String(v ?? "").toLowerCase().includes(String(c.value ?? "").toLowerCase());
  }
  return false;
}

export function DynamicForm({
  fields, lang, users = [], initial = {}, prefill = {}, namePrefix = "",
}: {
  fields: FieldDef[];
  lang: "ar" | "en";
  users?: { id: string; label: string }[];
  initial?: Record<string, any>;
  prefill?: Record<string, string>;
  namePrefix?: string;
}) {
  const [data, setData] = useState<Record<string, any>>(initial);
  const L = (f: { labelAr: string; labelEn: string }) => (lang === "ar" ? f.labelAr : f.labelEn);
  const visible = useMemo(() => {
    const out: string[] = [];
    const acc: Record<string, any> = {};
    for (const f of fields) {
      if (f.showIf && !f.showIf.every((c) => ev(c, acc))) continue;
      out.push(f.key);
      acc[f.key] = data[f.key];
    }
    return out;
  }, [fields, data]);
  const set = (k: string, v: any) => {
    setData((d) => {
      const n = { ...d, [k]: v };
      // reset dependent children whose value no longer belongs to the parent
      for (const f of fields) if (f.dependsOn === k) {
        const ok = (f.options ?? []).some((o) => o.value === n[f.key] && (o.parent === undefined || o.parent === v));
        if (!ok) n[f.key] = "";
      }
      return n;
    });
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.filter((f) => visible.includes(f.key)).map((f) => {
        const name = namePrefix + f.key;
        const required = f.required || (f.requiredIf ? f.requiredIf.every((c) => ev(c, data)) : false);
        const wide = f.type === "textarea";
        const label = (
          <span className="label">
            {L(f)} {required && !f.prefill && <span className="text-red-600">*</span>}
            {f.prefill && <span className="ms-1 rounded bg-slate-100 px-1 text-[10px] text-slate-500">{lang === "ar" ? "من الموارد البشرية – للقراءة فقط" : "from HR – read only"}</span>}
          </span>
        );
        let input: JSX.Element;
        if (f.prefill || f.type === "readonly") {
          input = <input className="input" value={prefill[f.key] ?? ""} readOnly disabled />;
        } else if (f.type === "textarea") {
          input = <textarea name={name} className="input min-h-[90px]" required={required} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />;
        } else if (f.type === "select") {
          const opts = (f.options ?? []).filter((o) => !f.dependsOn || o.parent === undefined || o.parent === data[f.dependsOn]);
          input = (
            <select name={name} className="input" required={required} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} disabled={!!f.dependsOn && !data[f.dependsOn]}>
              <option value="">{f.dependsOn && !data[f.dependsOn] ? (lang === "ar" ? "اختر الحقل الأعلى أولاً" : "Select the parent field first") : lang === "ar" ? "اختر…" : "Select…"}</option>
              {opts.map((o) => <option key={o.value + (o.parent ?? "")} value={o.value}>{lang === "ar" ? o.labelAr : o.labelEn}</option>)}
            </select>
          );
        } else if (f.type === "multiselect") {
          input = (
            <select name={name} multiple className="input min-h-[90px]" onChange={(e) => set(f.key, Array.from(e.target.selectedOptions).map((o) => o.value))}>
              {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{lang === "ar" ? o.labelAr : o.labelEn}</option>)}
            </select>
          );
        } else if (f.type === "user") {
          input = (
            <select name={name} className="input" required={required} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)}>
              <option value="">{lang === "ar" ? "اختر الموظف…" : "Select employee…"}</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          );
        } else if (f.type === "checkbox") {
          input = (
            <label className="flex items-center gap-2 pt-2 text-sm">
              <input type="checkbox" name={name} checked={!!data[f.key]} onChange={(e) => set(f.key, e.target.checked)} /> {L(f)}
            </label>
          );
          return <div key={f.key}>{input}</div>;
        } else {
          const type = f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "datetime" ? "datetime-local" : f.type === "email" ? "email" : "text";
          input = <input name={name} type={type} className="input" required={required} min={f.min} max={f.max} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} placeholder={f.type === "cidr" ? "10.0.0.0/24" : undefined} />;
        }
        return (
          <label key={f.key} className={`block ${wide ? "sm:col-span-2" : ""}`}>
            {label}
            {input}
            {(f.helpAr || f.helpEn) && <span className="mt-1 block text-xs text-slate-400">{lang === "ar" ? f.helpAr : f.helpEn}</span>}
          </label>
        );
      })}
    </div>
  );
}

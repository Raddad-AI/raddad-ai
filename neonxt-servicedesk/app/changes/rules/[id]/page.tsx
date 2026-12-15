import { syncDb } from "@/lib/remote";
import Link from "next/link";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import * as C from "@/lib/modules/changes";
import { getVersion } from "@/lib/modules/catalog";
import type { Condition, FieldDef, FieldOption } from "@/lib/modules/forms";
import type { ApprovalStage, ApproverRef } from "@/lib/modules/approvals";
import { teams, users, userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { LEVELS } from "@/lib/types";
import { PageHeader, Card, Badge, Notice, Req, Empty } from "@/components/ui";
import { DynamicForm } from "@/components/DynamicForm";

const OPS = ["eq", "neq", "in", "nin", "notEmpty", "empty", "gt", "gte", "lt", "contains"];
const FTYPES = ["text", "textarea", "number", "date", "datetime", "select", "multiselect", "checkbox", "email", "cidr", "user"];
const GROUPS = ["it_manager", "cyber_security", "service_owner", "system_owner", "data_owner", "project_owner", "finance", "executive", "hr"];

function cond(field: string, op: string, value: string): Condition | undefined {
  if (!field) return undefined;
  const v = op === "in" || op === "nin" ? value.split(",").map((x) => x.trim()).filter(Boolean) : value;
  return { field, op: op as Condition["op"], value: v };
}
async function patchDraft(id: string, lang: string, fn: (b: C.ChangeRuleBody) => Partial<C.ChangeRuleBody>) {
  await run(`/changes/rules/${id}`, (u) => { const d = C.ensureTypeDraft(u, id); C.updateTypeDraft(u, id, fn(d.body)); }, lang === "ar" ? "تم الحفظ في المسودة" : "Saved to draft");
}
const condText = (c: Condition) => `${c.field} ${c.op} ${Array.isArray(c.value) ? c.value.join("|") : c.value ?? ""}`;

export default async function RuleBuilder({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser("change.rules.manage");
  const { t, lang, calendar } = i18n();
  const type = C.getChangeType(params.id);
  if (!type) notFound();
  const draft = C.draftOf(type.id);
  const cur = C.typeVersion(type.id);
  const v = draft ?? cur!;
  const b = v.body;
  const fields = type.ownsTemplate ? b.fields : getVersion(type.templateKey)?.fields ?? [];
  const errs = C.validateBody(type, b);
  const back = `/changes/rules/${type.id}`;
  const ok = lang === "ar" ? "تم الحفظ في المسودة" : "Saved to draft";
  const versions = C.changeTypeVersions().filter((x) => x.typeId === type.id).sort((a, c) => c.version - a.version);
  const userOpts = users().filter((u) => u.status === "active").map((u) => ({ id: u.id, label: lang === "ar" ? u.nameAr : u.nameEn }));

  async function basics(fd: FormData) {
    "use server";
    await patchDraft(params.id, lang, () => ({
      nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), descriptionAr: str(fd, "descriptionAr"), descriptionEn: str(fd, "descriptionEn"),
      classification: str(fd, "classification") as C.Classification, preApproved: fd.get("preApproved") === "on", risk: str(fd, "risk") as any, order: num(fd, "order"),
      teamId: str(fd, "teamId"), ownerId: str(fd, "ownerId") || undefined, conditionMode: str(fd, "conditionMode") === "or" ? "or" : "and",
      window: { required: fd.get("windowRequired") === "on", minLeadHours: num(fd, "minLeadHours") },
      closure: { requireExecutionResult: fd.get("reqExec") === "on", requireTestResult: fd.get("reqTest") === "on", requireEvidence: fd.get("reqEvidence") === "on", requireRollbackPlan: fd.get("reqRollback") === "on", pirRisk: fd.getAll("pirRisk").map(String) as any },
      notifyGroups: fd.getAll("notifyGroups").map(String),
    }));
  }
  async function addCond(fd: FormData) { "use server"; await patchDraft(params.id, lang, (b) => { const c = cond(str(fd, "field"), str(fd, "op"), str(fd, "value")); return { conditions: c ? [...b.conditions, c] : b.conditions }; }); }
  async function delCond(fd: FormData) { "use server"; await patchDraft(params.id, lang, (b) => ({ conditions: b.conditions.filter((_, i) => i !== num(fd, "i")) })); }
  async function addField(fd: FormData) {
    "use server";
    await patchDraft(params.id, lang, (b) => {
      const options: FieldOption[] = str(fd, "options").split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const [value, parent] = x.split("@"); return { value, labelAr: value, labelEn: value, ...(parent ? { parent } : {}) }; });
      const show = cond(str(fd, "showField"), str(fd, "showOp"), str(fd, "showValue"));
      const f: FieldDef = { key: str(fd, "key"), labelAr: str(fd, "labelAr"), labelEn: str(fd, "labelEn"), type: str(fd, "type") as any, required: fd.get("required") === "on" && !show,
        ...(options.length ? { options } : {}), ...(show ? { showIf: [show], ...(fd.get("required") === "on" ? { requiredIf: [show] } : {}) } : {}), ...(str(fd, "dependsOn") ? { dependsOn: str(fd, "dependsOn") } : {}) };
      return { fields: [...b.fields, f] };
    });
  }
  async function delField(fd: FormData) { "use server"; await patchDraft(params.id, lang, (b) => ({ fields: b.fields.filter((_, i) => i !== num(fd, "i")) })); }
  async function upField(fd: FormData) { "use server"; await patchDraft(params.id, lang, (b) => { const i = num(fd, "i"); const f = [...b.fields]; if (i > 0) [f[i - 1], f[i]] = [f[i], f[i - 1]]; return { fields: f }; }); }
  async function addStage(fd: FormData) {
    "use server";
    await patchDraft(params.id, lang, (b) => {
      const at = str(fd, "approverType");
      const approvers: ApproverRef[] = at === "line_manager" ? [{ type: "line_manager" }] : at === "team_manager" ? [{ type: "team_manager" }] : str(fd, "approverValue").split(",").map((x) => x.trim()).filter(Boolean).map((value) => ({ type: at as "group" | "user", value }));
      const s: ApprovalStage = { nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), mode: str(fd, "mode") as any, count: num(fd, "count") || undefined, approvers, deadlineHours: num(fd, "deadlineHours") || 24, reminderHours: num(fd, "reminderHours") || undefined, escalateToGroup: str(fd, "escalateToGroup") || undefined };
      return { stages: [...b.stages, s] };
    });
  }
  async function delStage(fd: FormData) { "use server"; await patchDraft(params.id, lang, (b) => ({ stages: b.stages.filter((_, i) => i !== num(fd, "i")) })); }
  async function addTask(fd: FormData) {
    "use server";
    await patchDraft(params.id, lang, (b) => ({ tasks: [...b.tasks, { key: str(fd, "key"), titleAr: str(fd, "titleAr"), titleEn: str(fd, "titleEn"), teamId: str(fd, "teamId") || undefined, dependsOn: str(fd, "dependsOn").split(",").map((x) => x.trim()).filter(Boolean), evidenceRequired: fd.get("evidence") === "on", checklist: str(fd, "checklist").split(",").map((x) => x.trim()).filter(Boolean) }] }));
  }
  async function delTask(fd: FormData) { "use server"; await patchDraft(params.id, lang, (b) => ({ tasks: b.tasks.filter((_, i) => i !== num(fd, "i")) })); }
  async function test(fd: FormData) {
    "use server";
    await run(back, (u) => {
      const ty = C.getChangeType(params.id)!;
      const vv = C.draftOf(ty.id) ?? C.typeVersion(ty.id)!;
      const fs = ty.ownsTemplate ? vv.body.fields : getVersion(ty.templateKey)?.fields ?? [];
      const sample: Record<string, any> = {};
      for (const f of fs) { const all = fd.getAll("f_" + f.key).map(String); sample[f.key] = f.type === "multiselect" ? all : all[0]; }
      C.testType(u, params.id, sample);
    }, lang === "ar" ? "تمت المعاينة والاختبار" : "Previewed & tested");
  }
  async function publish() { "use server"; await run(back, (u) => C.publishType(u, params.id), lang === "ar" ? "تم النشر – الطلبات الجديدة تستخدم هذا الإصدار" : "Published – new requests use this version"); }
  async function newDraft() { "use server"; await run(back, (u) => C.ensureTypeDraft(u, params.id), ok); }
  async function toggle(fd: FormData) { "use server"; await run(back, (u) => C.setTypeEnabled(u, params.id, str(fd, "enable") === "1", str(fd, "reason")), lang === "ar" ? "تم" : "Done"); }

  const editable = !!draft;
  const Lbl = ({ children }: { children: ReactNode }) => <span className="label">{children}</span>;
  return (
    <div>
      <PageHeader code="08" title={`${type.key} · ${lang === "ar" ? b.nameAr : b.nameEn}`} subtitle={`${t("نوع الطلب", "Request type")}: ${type.templateKey} · ${t("منشور", "published")} v${type.currentVersion ?? "—"} · ${draft ? `${t("مسودة", "draft")} v${draft.version}` : t("لا مسودة", "no draft")}`}
        actions={<>
          <Badge tone={type.status === "published" ? "published" : type.status === "disabled" ? "inactive" : "draft"}>{type.status}</Badge>
          {!draft && <form action={newDraft}><button className="btn-secondary btn-sm">{t("إنشاء مسودة للتعديل", "Create draft to edit")}</button></form>}
        </>} />
      {!editable && <Notice>{t("الإصدار المنشور غير قابل للتعديل. أنشئ مسودة؛ الطلبات القائمة تحتفظ بإصدارها.", "Published versions are immutable. Create a draft; existing requests keep their version.")}</Notice>}
      {editable && errs.length > 0 && <Notice tone="warn"><b>{t("المسار غير مكتمل – لا يمكن النشر", "Incomplete path – cannot publish")}:</b><ul className="list-disc ps-5">{errs.map((e) => <li key={e}>{e}</li>)}</ul></Notice>}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={<>{t("التصنيف والمشغلات والإغلاق", "Classification, trigger & closure")}<Req ids="BR-08-01 · BR-08-02" /></>}>
          <form action={basics} className="grid gap-2 sm:grid-cols-2">
            <label><Lbl>{t("الاسم بالعربية", "Arabic name")}</Lbl><input name="nameAr" className="input" defaultValue={b.nameAr} disabled={!editable} /></label>
            <label><Lbl>{t("الاسم بالإنجليزية", "English name")}</Lbl><input name="nameEn" className="input" defaultValue={b.nameEn} disabled={!editable} /></label>
            <label><Lbl>{t("وصف عربي", "Arabic description")}</Lbl><input name="descriptionAr" className="input" defaultValue={b.descriptionAr} disabled={!editable} /></label>
            <label><Lbl>{t("وصف إنجليزي", "English description")}</Lbl><input name="descriptionEn" className="input" defaultValue={b.descriptionEn} disabled={!editable} /></label>
            <label><Lbl>{t("التصنيف (يحدده المدير)", "Classification (set by manager)")}</Lbl><select name="classification" className="input" defaultValue={b.classification} disabled={!editable}>{C.CLASSIFICATIONS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="preApproved" defaultChecked={b.preApproved} disabled={!editable} />{t("قالب معتمد مسبقًا (قياسي)", "Pre-approved template (Standard)")}</label>
            <label><Lbl>{t("المخاطر", "Risk")}</Lbl><select name="risk" className="input" defaultValue={b.risk} disabled={!editable}>{LEVELS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><Lbl>{t("أولوية التطبيق (الأقل أولاً)", "Priority of application (lower first)")}</Lbl><input type="number" name="order" className="input" defaultValue={b.order} disabled={!editable} /></label>
            <label><Lbl>{t("الفريق المالك", "Owner team")}</Lbl><select name="teamId" className="input" defaultValue={b.teamId} disabled={!editable}>{teams().map((x) => <option key={x.id} value={x.id}>{lang === "ar" ? x.nameAr : x.nameEn}</option>)}</select></label>
            <label><Lbl>{t("المسؤول", "Owner")}</Lbl><select name="ownerId" className="input" defaultValue={b.ownerId ?? ""} disabled={!editable}><option value="">—</option>{userOpts.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></label>
            <label><Lbl>{t("ربط الشروط", "Condition logic")}</Lbl><select name="conditionMode" className="input" defaultValue={b.conditionMode} disabled={!editable}><option value="and">AND</option><option value="or">OR</option></select></label>
            <label><Lbl>{t("أقل مهلة قبل النافذة (ساعات)", "Min. lead time before window (h)")}</Lbl><input type="number" name="minLeadHours" className="input" defaultValue={b.window.minLeadHours} disabled={!editable} /></label>
            <div className="space-y-1 text-sm sm:col-span-2">
              <label className="me-4"><input type="checkbox" name="windowRequired" defaultChecked={b.window.required} disabled={!editable} /> {t("نافذة تنفيذ إلزامية", "Execution window required")}</label>
              <label className="me-4"><input type="checkbox" name="reqExec" defaultChecked={b.closure.requireExecutionResult} disabled={!editable} /> {t("نتيجة التنفيذ", "Execution result")}</label>
              <label className="me-4"><input type="checkbox" name="reqTest" defaultChecked={b.closure.requireTestResult} disabled={!editable} /> {t("نتيجة الاختبار", "Test result")}</label>
              <label className="me-4"><input type="checkbox" name="reqEvidence" defaultChecked={b.closure.requireEvidence} disabled={!editable} /> {t("الدليل", "Evidence")}</label>
              <label className="me-4"><input type="checkbox" name="reqRollback" defaultChecked={b.closure.requireRollbackPlan} disabled={!editable} /> {t("خطة تراجع", "Rollback plan")}</label>
            </div>
            <label><Lbl>{t("PIR مطلوب للمخاطر", "PIR required for risk")}</Lbl><select name="pirRisk" multiple className="input" defaultValue={b.closure.pirRisk} disabled={!editable}>{LEVELS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><Lbl>{t("إشعار المجموعات", "Notify groups")}</Lbl><select name="notifyGroups" multiple className="input" defaultValue={b.notifyGroups} disabled={!editable}>{GROUPS.map((x) => <option key={x}>{x}</option>)}</select></label>
            {editable && <button className="btn-primary btn-sm sm:col-span-2">{t("حفظ", "Save")}</button>}
          </form>
          <div className="mt-4 border-t pt-3">
            <div className="label">{t("شروط المطابقة", "Trigger conditions")} ({b.conditionMode.toUpperCase()}) – {t("الحقول المتاحة", "fields")}: {[...fields.map((f) => f.key), "environment", "risk", "impact", "branch", "requestType"].join(", ")}</div>
            <ul className="text-sm">{b.conditions.map((c, i) => <li key={i} className="flex items-center gap-2"><code>{condText(c)}</code>{editable && <form action={delCond}><input type="hidden" name="i" value={i} /><button className="text-xs text-red-600">✕</button></form>}</li>)}{!b.conditions.length && <li className="text-slate-500">{t("ينطبق على جميع طلبات هذا النوع", "Applies to all requests of this type")}</li>}</ul>
            {editable && <form action={addCond} className="mt-2 flex gap-1"><input name="field" className="input" placeholder="field" required /><select name="op" className="input w-28">{OPS.map((o) => <option key={o}>{o}</option>)}</select><input name="value" className="input" placeholder="value / a,b" /><button className="btn-secondary btn-sm">+</button></form>}
          </div>
        </Card>

        <Card title={<>{t("مصفوفة الموافقات", "Approval matrix")}<Req ids="BR-08-02" /></>}>
          {!b.stages.length ? <Empty>{b.classification === "Standard" ? t("قياسي معتمد مسبقًا – لا مراحل", "Standard pre-approved – no stages") : t("لا توجد مراحل", "No stages")}</Empty> : (
            <ol className="space-y-1 text-sm">{b.stages.map((s, i) => <li key={i} className="flex items-center justify-between rounded bg-slate-50 p-2"><span>{i + 1}. {lang === "ar" ? s.nameAr : s.nameEn} · {s.mode}{s.count ? `(${s.count})` : ""} · {s.approvers.map((a) => a.type === "group" || a.type === "user" ? `${a.type}:${a.value}` : a.type).join(" + ")} · {s.deadlineHours}h{s.reminderHours ? ` / ⏰${s.reminderHours}h` : ""}{s.escalateToGroup ? ` → ${s.escalateToGroup}` : ""}</span>
              {editable && <form action={delStage}><input type="hidden" name="i" value={i} /><button className="text-xs text-red-600">✕</button></form>}</li>)}</ol>)}
          <p className="mt-2 text-xs text-slate-500">{t("المراحل تسلسلية؛ عدة معتمدين في مرحلة واحدة = توازي (الكل/أي/عدد). التفويض والتذكير والتصعيد عبر محرك الموافقات.", "Stages are sequential; several approvers in one stage = parallel (all/any/count). Delegation, reminders & escalation via the approval engine.")}</p>
          {editable && (
            <form action={addStage} className="mt-3 grid gap-1 sm:grid-cols-4">
              <input name="nameAr" className="input" placeholder={t("اسم المرحلة ع", "Stage (AR)")} required /><input name="nameEn" className="input" placeholder="Stage (EN)" required />
              <select name="approverType" className="input"><option value="group">group</option><option value="user">user</option><option value="line_manager">line_manager</option><option value="team_manager">team_manager</option></select>
              <input name="approverValue" className="input" placeholder="it_manager,cyber_security / u-…" list="grp" /><datalist id="grp">{GROUPS.map((g) => <option key={g} value={g} />)}</datalist>
              <select name="mode" className="input"><option value="all">all</option><option value="any">any</option><option value="count">count</option></select>
              <input type="number" name="count" className="input" placeholder="count" /><input type="number" name="deadlineHours" className="input" placeholder={t("المهلة (س)", "Deadline h")} defaultValue={24} /><input type="number" name="reminderHours" className="input" placeholder={t("تذكير (س)", "Reminder h")} />
              <select name="escalateToGroup" className="input"><option value="">{t("تصعيد إلى…", "Escalate to…")}</option>{GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
              <button className="btn-secondary btn-sm sm:col-span-3">{t("إضافة مرحلة", "Add stage")}</button>
            </form>)}
        </Card>

        <Card title={<>{t("النموذج الديناميكي", "Dynamic form")}<Req ids="BR-08-01" /></>}>
          {!type.ownsTemplate ? <Notice>{t("يستخدم نموذج نوع الطلب المشترك", "Uses the shared request-type form")}: {type.templateKey}</Notice> : null}
          <ul className="space-y-1 text-sm">{fields.map((f, i) => <li key={f.key} className="flex items-center justify-between gap-2 border-b border-slate-100 py-1">
            <span><code>{f.key}</code> · {lang === "ar" ? f.labelAr : f.labelEn} · {f.type}{f.required ? " *" : ""}{f.showIf ? ` · if ${f.showIf.map(condText).join(" & ")}` : ""}{f.dependsOn ? ` · ↳${f.dependsOn}` : ""}{f.options ? ` · [${f.options.map((o) => o.value).join(", ")}]` : ""}</span>
            {editable && type.ownsTemplate && <span className="flex gap-1"><form action={upField}><input type="hidden" name="i" value={i} /><button className="text-xs">↑</button></form><form action={delField}><input type="hidden" name="i" value={i} /><button className="text-xs text-red-600">✕</button></form></span>}</li>)}</ul>
          {editable && type.ownsTemplate && (
            <form action={addField} className="mt-3 grid gap-1 sm:grid-cols-4">
              <input name="key" className="input" placeholder="key" required /><input name="labelAr" className="input" placeholder={t("التسمية ع", "Label AR")} required /><input name="labelEn" className="input" placeholder="Label EN" required />
              <select name="type" className="input">{FTYPES.map((x) => <option key={x}>{x}</option>)}</select>
              <input name="options" className="input sm:col-span-2" placeholder={t("خيارات: A,B أو قيمة@أب", "Options: A,B or value@parent")} /><input name="dependsOn" className="input" placeholder="dependsOn" />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="required" />{t("إلزامي", "Required")}</label>
              <input name="showField" className="input" placeholder={t("يظهر إذا: حقل", "Show if: field")} /><select name="showOp" className="input">{OPS.map((o) => <option key={o}>{o}</option>)}</select><input name="showValue" className="input" placeholder="TCP,UDP" />
              <button className="btn-secondary btn-sm">{t("إضافة حقل", "Add field")}</button>
            </form>)}
        </Card>

        <Card title={<>{t("سير العمل والمهام", "Workflow & tasks")}<Req ids="BR-08-02" /></>}>
          <p className="mb-2 text-xs text-slate-500">{t("المراحل", "Stages")}: Submitted → {b.classification === "Standard" ? "Scheduled" : "Approval → Scheduled"} → Executing → Testing → Completed / RolledBack → Close</p>
          <ol className="space-y-1 text-sm">{b.tasks.map((k, i) => <li key={k.key} className="flex items-center justify-between rounded bg-slate-50 p-2"><span><code>{k.key}</code> · {lang === "ar" ? k.titleAr : k.titleEn} · {k.teamId}{k.dependsOn?.length ? ` · ← ${k.dependsOn.join(",")}` : ""}{k.evidenceRequired ? ` · ${t("دليل", "evidence")}` : ""}</span>
            {editable && <form action={delTask}><input type="hidden" name="i" value={i} /><button className="text-xs text-red-600">✕</button></form>}</li>)}</ol>
          {editable && (
            <form action={addTask} className="mt-3 grid gap-1 sm:grid-cols-3">
              <input name="key" className="input" placeholder="key" required /><input name="titleAr" className="input" placeholder={t("العنوان ع", "Title AR")} required /><input name="titleEn" className="input" placeholder="Title EN" required />
              <select name="teamId" className="input">{teams().map((x) => <option key={x.id} value={x.id}>{x.nameEn}</option>)}</select><input name="dependsOn" className="input" placeholder="dependsOn: a,b" /><input name="checklist" className="input" placeholder={t("قائمة تحقق: a,b", "Checklist: a,b")} />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="evidence" defaultChecked />{t("الدليل إلزامي", "Evidence required")}</label>
              <button className="btn-secondary btn-sm sm:col-span-2">{t("إضافة مهمة", "Add task")}</button>
            </form>)}
        </Card>

        <Card title={<>{t("معاينة واختبار القاعدة", "Preview & test the rule")}<Req ids="BR-08-03" /></>} className="xl:col-span-2">
          {v.lastTest && (
            <div className="mb-3 rounded bg-slate-50 p-3 text-sm">
              <div>{fmtDate(v.lastTest.at, lang, calendar)} · {t("المطابقة", "Matches")}: <Badge tone={v.lastTest.matches ? "approved" : "rejected"}>{String(v.lastTest.matches)}</Badge> · {t("النافذة", "Window")}: <Badge tone={v.lastTest.windowOk ? "approved" : "rejected"}>{String(v.lastTest.windowOk)}</Badge></div>
              {v.lastTest.formErrors.length > 0 && <div className="text-red-700">{v.lastTest.formErrors.join(" • ")}</div>}
              <div>{t("المعتمدون", "Approvers")}: {v.lastTest.approvers.map((a) => `${a.stage}: ${a.names.join(", ") || "—"}`).join(" → ") || "—"}</div>
              <div>{t("المهام", "Tasks")}: {v.lastTest.tasks.join(" → ")}</div>
              {v.lastTest.notes.map((n) => <div key={n} className="text-xs text-slate-500">{n}</div>)}
            </div>)}
          {editable ? (
            <form action={test} className="space-y-3"><DynamicForm fields={fields} lang={lang} users={userOpts} namePrefix="f_" /><button className="btn-secondary">{t("معاينة واختبار", "Preview & test")}</button></form>
          ) : <Empty>{t("الاختبار يتم على المسودة", "Testing runs on a draft")}</Empty>}
          <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
            {editable && <form action={publish}><button className="btn-primary" disabled={errs.length > 0}>{t("نشر الإصدار", "Publish version")} v{draft!.version}</button></form>}
            {type.currentVersion && (
              <form action={toggle} className="flex gap-1"><input type="hidden" name="enable" value={type.status === "disabled" ? "1" : "0"} /><input name="reason" className="input" placeholder={t("السبب", "Reason")} required />
                <button className={type.status === "disabled" ? "btn-secondary" : "btn-danger"}>{type.status === "disabled" ? t("تفعيل", "Enable") : t("تعطيل", "Disable")}</button></form>)}
          </div>
        </Card>

        <Card title={t("الإصدارات", "Versions")}>
          <ul className="space-y-1 text-sm">{versions.map((x) => <li key={x.id}>v{x.version} <Badge tone={x.status}>{x.status}</Badge> · {fmtDate(x.publishedAt ?? x.updatedAt, lang, calendar)} · {userName(x.publishedById ?? x.createdById, lang)}{x.testedAt ? ` · ${t("مختبر", "tested")}` : ""}</li>)}</ul>
          <Link className="link mt-2 block text-xs" href="/changes">{t("طلبات التغيير", "Change requests")}</Link>
        </Card>
        <Card title={t("سجل التغييرات", "Change log")}>
          <ul className="space-y-1 text-xs">{[...type.history].reverse().map((h, i) => <li key={i}>{fmtDate(h.at, lang, calendar)} · {userName(h.byId, lang)} · {h.action}{h.version ? ` v${h.version}` : ""}{h.note ? ` – ${h.note}` : ""}</li>)}</ul>
        </Card>
      </div>
    </div>
  );
}

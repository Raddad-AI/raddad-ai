import { syncDb } from "@/lib/remote";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { getTemplate, versions, latestDraft, getVersion, ensureDraft, updateDraft, publishDraft, validateVersion, setTemplateActive, setAudience } from "@/lib/modules/catalog";
import { teams, departments, users } from "@/lib/directory";
import { slaPolicies } from "@/lib/modules/sla";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Notice, Req } from "@/components/ui";
import { DynamicForm } from "@/components/DynamicForm";
import type { Role } from "@/lib/types";

const ROLES: Role[] = ["requester", "specialist", "manager", "approver", "admin", "auditor"];

export default async function TemplateAdmin({ params }: { params: { id: string } }) {
  await syncDb();
  const viewer = requireUser("catalog.manage");
  const { t, lang, calendar } = i18n();
  const tpl = getTemplate(params.id);
  if (!tpl) notFound();
  const draft = latestDraft(tpl.id);
  const pub = getVersion(tpl.id);
  const v = draft ?? pub;
  const errors = draft ? validateVersion(draft) : [];
  const back = `/admin/catalog/${tpl.id}`;
  const all = versions().filter((x) => x.templateId === tpl.id).sort((a, b) => b.version - a.version);

  async function doDraft() { "use server"; await run(back, (u) => ensureDraft(u, params.id), lang === "ar" ? "تم إنشاء مسودة" : "Draft created"); }
  async function doSave(fd: FormData) {
    "use server";
    await run(back, (u) => {
      const parse = (k: string) => { try { return JSON.parse(str(fd, k) || "[]"); } catch { throw new Error(`JSON: ${k}`); } };
      updateDraft(u, str(fd, "versionId"), {
        fields: parse("fields"), taskTemplates: parse("tasks"), teamId: str(fd, "teamId"), slaPolicyId: str(fd, "slaPolicyId"),
        requiresApproval: fd.get("requiresApproval") === "on", defaultImpact: str(fd, "defaultImpact") as any, defaultUrgency: str(fd, "defaultUrgency") as any, notes: str(fd, "notes"),
      });
    }, lang === "ar" ? "تم حفظ المسودة" : "Draft saved");
  }
  async function doPublish(fd: FormData) { "use server"; await run(back, (u) => publishDraft(u, str(fd, "versionId")), lang === "ar" ? "تم النشر؛ الطلبات القائمة تحتفظ بإصدارها" : "Published; existing tickets keep their version"); }
  async function doActive(fd: FormData) { "use server"; await run(back, (u) => setTemplateActive(u, params.id, str(fd, "active") === "1")); }
  async function doAudience(fd: FormData) {
    "use server";
    await run(back, (u) => setAudience(u, params.id, fd.getAll("roles").map(String) as Role[], fd.getAll("depts").map(String)), lang === "ar" ? "تم تحديث الجمهور" : "Audience updated");
  }
  return (
    <div>
      <PageHeader code="03" title={lang === "ar" ? tpl.nameAr : tpl.nameEn} subtitle={`${tpl.key} · ${tpl.kind}`}
        actions={<form action={doActive}><input type="hidden" name="active" value={tpl.active ? "0" : "1"} /><button className={tpl.active ? "btn-warn" : "btn-primary"}>{tpl.active ? t("إيقاف الخدمة", "Disable service") : t("تفعيل الخدمة", "Enable service")}</button></form>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {!draft && <Notice>{t("لا توجد مسودة. التعديل يتم على مسودة جديدة دون التأثير على الطلبات القائمة.", "No draft. Edits happen on a new draft without affecting existing tickets.")} <form action={doDraft} className="mt-2"><button className="btn-primary btn-sm">{t("إنشاء مسودة من الإصدار المنشور", "Create draft from published")}</button></form></Notice>}
          {draft && (
            <Card title={<>{t("تحرير المسودة", "Edit draft")} v{draft.version}<Req ids="BR-03-02" /></>}>
              {errors.length > 0 && <Notice tone="error">{errors.map((e) => <div key={e}>• {e}</div>)}</Notice>}
              <form action={doSave} className="grid gap-3">
                <input type="hidden" name="versionId" value={draft.id} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="label">{t("الفريق المنفذ", "Fulfillment team")}<select name="teamId" defaultValue={draft.teamId} className="input">{teams().map((x) => <option key={x.id} value={x.id}>{lang === "ar" ? x.nameAr : x.nameEn}</option>)}</select></label>
                  <label className="label">SLA<select name="slaPolicyId" defaultValue={draft.slaPolicyId} className="input">{slaPolicies().map((p) => <option key={p.id} value={p.id}>{lang === "ar" ? p.nameAr : p.nameEn}</option>)}</select></label>
                  <label className="label">{t("الأثر الافتراضي", "Default impact")}<select name="defaultImpact" defaultValue={draft.defaultImpact} className="input">{["High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select></label>
                  <label className="label">{t("الإلحاح الافتراضي", "Default urgency")}<select name="defaultUrgency" defaultValue={draft.defaultUrgency} className="input">{["High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select></label>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="requiresApproval" defaultChecked={draft.requiresApproval} /> {t("يتطلب موافقة (حسب مصفوفة الموافقات)", "Requires approval (via approval matrix)")}</label>
                <label className="label">{t("الحقول (JSON) — showIf / requiredIf / dependsOn / prefill", "Fields (JSON) — showIf / requiredIf / dependsOn / prefill")}<textarea name="fields" dir="ltr" rows={14} className="input font-mono text-xs" defaultValue={JSON.stringify(draft.fields, null, 2)} /></label>
                <label className="label">{t("مهام التنفيذ (JSON) — dependsOn / checklist / evidenceRequired", "Fulfillment tasks (JSON) — dependsOn / checklist / evidenceRequired")}<textarea name="tasks" dir="ltr" rows={8} className="input font-mono text-xs" defaultValue={JSON.stringify(draft.taskTemplates, null, 2)} /></label>
                <input name="notes" className="input" defaultValue={draft.notes} placeholder={t("ملاحظات الإصدار", "Version notes")} />
                <button className="btn-secondary">{t("حفظ المسودة", "Save draft")}</button>
              </form>
              <form action={doPublish} className="mt-3"><input type="hidden" name="versionId" value={draft.id} /><button className="btn-primary" disabled={errors.length > 0}>{t("نشر الإصدار", "Publish version")} v{draft.version}</button></form>
            </Card>
          )}
          {v && (
            <Card title={t("معاينة النموذج", "Form preview")}>
              <DynamicForm fields={v.fields} lang={lang} users={users().map((u) => ({ id: u.id, label: lang === "ar" ? u.nameAr : u.nameEn }))} prefill={{}} namePrefix="p_" />
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card title={<>{t("الجمهور المسموح", "Audience")}<Req ids="BR-01-01" /></>}>
            <form action={doAudience} className="space-y-2 text-sm">
              <div className="text-xs text-slate-500">{t("فارغ = متاح للجميع", "Empty = everyone")}</div>
              <div className="flex flex-wrap gap-2">{ROLES.map((r) => <label key={r} className="flex items-center gap-1"><input type="checkbox" name="roles" value={r} defaultChecked={tpl.audienceRoles.includes(r)} />{r}</label>)}</div>
              <div className="flex flex-wrap gap-2">{departments().map((d) => <label key={d.id} className="flex items-center gap-1"><input type="checkbox" name="depts" value={d.id} defaultChecked={tpl.audienceDepartmentIds.includes(d.id)} />{lang === "ar" ? d.nameAr : d.nameEn}</label>)}</div>
              <button className="btn-secondary btn-sm">{t("حفظ", "Save")}</button>
            </form>
          </Card>
          <Card title={<>{t("سجل الإصدارات", "Version history")}<Req ids="BR-03-03" /></>}>
            <ul className="space-y-1 text-sm">{all.map((x) => <li key={x.id}>v{x.version} <Badge tone={x.status === "published" ? "ok" : x.status === "draft" ? "warning" : "slate"}>{x.status}</Badge> <span className="text-xs text-slate-500">{fmtDate(x.publishedAt ?? x.createdAt, lang, calendar)}</span></li>)}</ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

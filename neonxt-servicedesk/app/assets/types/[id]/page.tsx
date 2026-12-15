import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import {
  addSubStatus, addTypeField, deleteAssetType, enableTypeField, getAssetType, removeTypeField, saveAssetType, saveHandoverTemplate, setAssetTypeActive, toggleSubStatus, typeInUse,
} from "@/lib/modules/assets";
import type { FieldDef, FieldType } from "@/lib/modules/forms";
import { PageHeader, Card, Req, Badge, Field, Notice } from "@/components/ui";
import { lines, tr } from "../../_shared";

const FIELD_TYPES: FieldType[] = ["text", "textarea", "number", "date", "select", "multiselect", "checkbox", "email", "cidr"];

export default async function AssetTypeEdit({ params }: { params: { id: string } }) {
  await syncDb();
  requireUser("asset.manage");
  const { t, lang } = i18n();
  const ty = getAssetType(params.id);
  if (!ty) notFound();
  const id = ty.id;
  const back = `/assets/types/${id}`;
  const inUse = typeInUse(id);

  async function saveBasics(fd: FormData) {
    "use server";
    await run(back, (u) => { const x = getAssetType(id)!; saveAssetType(u, { id, key: x.key, nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), prefix: str(fd, "prefix"), warrantyAlertDays: num(fd, "warrantyAlertDays") }); }, tr("تم الحفظ", "Saved"));
  }
  async function toggle() {
    "use server";
    await run(back, (u) => setAssetTypeActive(u, id, !getAssetType(id)!.active), tr("تم التحديث", "Updated"));
  }
  async function del() {
    "use server";
    await run(back, (u) => { deleteAssetType(u, id); return "/assets/types"; }, tr("تم الحذف", "Deleted"));
  }
  async function addField(fd: FormData) {
    "use server";
    await run(back, (u) => {
      const type = str(fd, "type") as FieldType;
      const f: FieldDef = { key: str(fd, "key"), labelAr: str(fd, "labelAr"), labelEn: str(fd, "labelEn"), type, required: fd.get("required") === "on" };
      if (type === "select" || type === "multiselect") f.options = lines(str(fd, "options")).map((o) => ({ value: o, labelAr: o, labelEn: o }));
      if (str(fd, "pattern")) f.pattern = str(fd, "pattern");
      addTypeField(u, id, f);
    }, tr("تمت إضافة الحقل", "Field added"));
  }
  async function removeField(fd: FormData) {
    "use server";
    await run(back, (u) => { const r = removeTypeField(u, id, str(fd, "key")); if (r === "disabled") return back; }, tr("تم (الحقول المستخدمة تُعطّل ولا تُحذف)", "Done (fields in use are disabled, not deleted)"));
  }
  async function enableField(fd: FormData) {
    "use server";
    await run(back, (u) => enableTypeField(u, id, str(fd, "key")), tr("تم التفعيل", "Enabled"));
  }
  async function addStatus(fd: FormData) {
    "use server";
    await run(back, (u) => addSubStatus(u, id, { key: str(fd, "key"), labelAr: str(fd, "labelAr"), labelEn: str(fd, "labelEn") }), tr("تمت الإضافة", "Added"));
  }
  async function toggleStatus(fd: FormData) {
    "use server";
    await run(back, (u) => toggleSubStatus(u, id, str(fd, "key")), tr("تم التحديث", "Updated"));
  }
  async function saveTpl(fd: FormData) {
    "use server";
    await run(back, (u) => saveHandoverTemplate(u, id, { accessories: lines(str(fd, "accessories")), termsAr: str(fd, "termsAr"), termsEn: str(fd, "termsEn") }), tr("تم حفظ النموذج", "Template saved"));
  }

  return (
    <div>
      <PageHeader code="09" title={`${lang === "ar" ? ty.nameAr : ty.nameEn} (${ty.key})`} actions={<>
        <form action={toggle}><button className={ty.active ? "btn-danger" : "btn-primary"}>{ty.active ? t("تعطيل التصنيف", "Disable classification") : t("تفعيل", "Enable")}</button></form>
        {!inUse && <form action={del}><button className="btn-secondary">{t("حذف (غير مستخدم)", "Delete (unused)")}</button></form>}
        <Link href="/assets/types" className="btn-secondary">{t("رجوع", "Back")}</Link>
      </>} />
      {inUse && <Notice>{t("هذا التصنيف مستخدم؛ يمكن تعطيله فقط ولا يمكن حذفه.", "This classification is in use – it can be disabled but not deleted.")}<Req ids="BR-09-08" /></Notice>}
      <form action={saveBasics} className="mb-4">
        <Card title={t("البيانات الأساسية", "Basics")}>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label={t("الاسم بالعربية", "Arabic name")}><input name="nameAr" defaultValue={ty.nameAr} className="input" /></Field>
            <Field label={t("الاسم بالإنجليزية", "English name")}><input name="nameEn" defaultValue={ty.nameEn} className="input" /></Field>
            <Field label={t("البادئة", "Prefix")}><input name="prefix" defaultValue={ty.prefix} className="input" /></Field>
            <Field label={t("تنبيه الضمان (يوم)", "Warranty alert (days)")}><input name="warrantyAlertDays" type="number" defaultValue={ty.warrantyAlertDays} className="input" /></Field>
          </div>
          <button className="btn-primary mt-3">{t("حفظ", "Save")}</button>
        </Card>
      </form>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("الحقول المخصصة", "Custom fields")}<Req ids="BR-09-08" /></>}>
          <table className="table mb-3 text-sm"><tbody>{ty.fields.map((f) => {
            const off = ty.disabledFields.includes(f.key);
            return (
              <tr key={f.key}><td className="font-mono">{f.key}</td><td>{lang === "ar" ? f.labelAr : f.labelEn}</td><td>{f.type}{f.required ? " *" : ""}</td>
                <td>{off ? <Badge tone="inactive">{t("معطل", "Disabled")}</Badge> : <Badge tone="active">{t("مفعل", "Active")}</Badge>}</td>
                <td><form action={off ? enableField : removeField}><input type="hidden" name="key" value={f.key} /><button className="btn-secondary btn-sm">{off ? t("تفعيل", "Enable") : t("إزالة/تعطيل", "Remove/disable")}</button></form></td></tr>
            );
          })}</tbody></table>
          <form action={addField} className="grid gap-2 sm:grid-cols-3">
            <input name="key" required pattern="[a-zA-Z][a-zA-Z0-9_]*" className="input" placeholder="key" />
            <input name="labelAr" required className="input" placeholder={t("التسمية بالعربية", "Arabic label")} />
            <input name="labelEn" required className="input" placeholder={t("التسمية بالإنجليزية", "English label")} />
            <select name="type" className="input">{FIELD_TYPES.map((x) => <option key={x}>{x}</option>)}</select>
            <input name="options" className="input" placeholder={t("خيارات مفصولة بفواصل", "Options, comma-separated")} />
            <input name="pattern" className="input" placeholder={t("نمط (اختياري)", "Regex pattern (optional)")} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="required" />{t("إلزامي", "Required")}</label>
            <button className="btn-primary">{t("إضافة حقل", "Add field")}</button>
          </form>
        </Card>
        <Card title={<>{t("الحالات الفرعية للنوع", "Type statuses")}<Req ids="BR-09-08 · BR-09-14" /></>}>
          <p className="mb-2 text-xs text-slate-500">{t("تكمّل الحالات القياسية (التخصيص/الحالة المادية/الخدمة) ولا تُحذف بل تُعطّل.", "Complement the standard allocation/condition/service statuses; they are disabled, never deleted.")}</p>
          <ul className="mb-3 space-y-1 text-sm">{ty.subStatuses.map((s) => (
            <li key={s.key} className="flex items-center justify-between"><span><span className="font-mono">{s.key}</span> · {lang === "ar" ? s.labelAr : s.labelEn} <Badge tone={s.active ? "active" : "inactive"}>{s.active ? t("مفعل", "Active") : t("معطل", "Disabled")}</Badge></span>
              <form action={toggleStatus}><input type="hidden" name="key" value={s.key} /><button className="btn-secondary btn-sm">{s.active ? t("تعطيل", "Disable") : t("تفعيل", "Enable")}</button></form></li>
          ))}</ul>
          <form action={addStatus} className="grid gap-2 sm:grid-cols-4">
            <input name="key" required className="input" placeholder="key" /><input name="labelAr" required className="input" placeholder={t("عربي", "Arabic")} /><input name="labelEn" required className="input" placeholder={t("إنجليزي", "English")} />
            <button className="btn-primary">{t("إضافة", "Add")}</button>
          </form>
        </Card>
      </div>
      <form action={saveTpl} className="mt-4">
        <Card title={<>{t("نموذج التسليم", "Handover template")}<Req ids="BR-09-08 · BR-09-09" /></>}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("الملحقات الافتراضية (سطر لكل ملحق)", "Default accessories (one per line)")}><textarea name="accessories" defaultValue={ty.handoverTemplate.accessories.join("\n")} className="input min-h-[100px]" /></Field>
            <Field label={t("الإقرار بالعربية", "Arabic terms")}><textarea name="termsAr" defaultValue={ty.handoverTemplate.termsAr} className="input min-h-[100px]" /></Field>
            <Field label={t("الإقرار بالإنجليزية", "English terms")}><textarea name="termsEn" defaultValue={ty.handoverTemplate.termsEn} className="input min-h-[100px]" /></Field>
          </div>
          <button className="btn-primary mt-3">{t("حفظ النموذج", "Save template")}</button>
        </Card>
      </form>
    </div>
  );
}

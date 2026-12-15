import { syncDb } from "@/lib/remote";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { canUseTemplate, getTemplate, getVersion } from "@/lib/modules/catalog";
import { prefillValue } from "@/lib/modules/forms";
import { createTicket } from "@/lib/modules/tickets";
import { saveAttachment } from "@/lib/modules/attachments";
import { users } from "@/lib/directory";
import { isStaff } from "@/lib/rbac";
import { PageHeader, Card, Notice, Req } from "@/components/ui";
import { DynamicForm } from "@/components/DynamicForm";

export default async function NewRequest({ params }: { params: { templateId: string } }) {
  await syncDb();
  const user = requireUser("portal.use");
  const { t, lang } = i18n();
  const tpl = getTemplate(params.templateId);
  if (!tpl || !tpl.active || !tpl.currentVersion) notFound();
  if (!canUseTemplate(user, tpl)) return <Notice tone="error">{t("هذه الخدمة غير متاحة لك", "This service is not available to you")}</Notice>;
  const ver = getVersion(tpl.id)!;
  const prefill = Object.fromEntries(ver.fields.filter((f) => f.prefill).map((f) => [f.key, prefillValue(f, user, lang)]));
  const canOnBehalf = isStaff(user) || users().some((u) => u.managerId === user.id);
  const userOpts = users().filter((u) => u.status === "active").map((u) => ({ id: u.id, label: `${lang === "ar" ? u.nameAr : u.nameEn} (${u.employeeNo})` }));

  async function submit(fd: FormData) {
    "use server";
    await run(`/portal/new/${params.templateId}`, async (u) => {
      const tplNow = getTemplate(params.templateId)!;
      const v = getVersion(tplNow.id)!;
      const form: Record<string, any> = {};
      for (const f of v.fields) {
        const all = fd.getAll("f_" + f.key).filter((x) => typeof x === "string") as string[];
        form[f.key] = f.type === "multiselect" ? all : all[0];
      }
      const ticket = createTicket(u, { templateId: tplNow.id, form, subject: str(fd, "subject"), beneficiaryId: str(fd, "beneficiaryId") || undefined });
      for (const file of fd.getAll("files")) {
        if (file instanceof File && file.size > 0) {
          saveAttachment(u, "ticket", ticket.id, { name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) }, { recordStatus: ticket.status });
        }
      }
      return `/tickets/${ticket.id}`;
    }, lang === "ar" ? "تم إنشاء الطلب بنجاح" : "Request submitted");
  }

  return (
    <div>
      <PageHeader code="01" title={lang === "ar" ? tpl.nameAr : tpl.nameEn} subtitle={`${tpl.key} · v${ver.version}`} />
      {(tpl.descriptionAr || tpl.descriptionEn) && <Notice>{lang === "ar" ? tpl.descriptionAr : tpl.descriptionEn}</Notice>}
      <form action={submit} className="space-y-4">
        <Card title={<>{t("بيانات الطلب", "Request details")}<Req ids="BR-01-01 · BR-03-02" /></>}>
          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="label">{t("الموضوع", "Subject")}</span>
              <input name="subject" className="input" maxLength={200} placeholder={lang === "ar" ? tpl.nameAr : tpl.nameEn} />
            </label>
            {canOnBehalf && (
              <label className="block">
                <span className="label">{t("المستفيد (للمخولين فقط)", "Beneficiary (authorized users only)")}</span>
                <select name="beneficiaryId" className="input" defaultValue={user.id}>
                  {userOpts.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
                </select>
              </label>
            )}
          </div>
          <DynamicForm fields={ver.fields} lang={lang} users={userOpts} prefill={prefill} namePrefix="f_" />
        </Card>
        <Card title={<>{t("المرفقات", "Attachments")}<Req ids="BR-16-02" /></>}>
          <input type="file" name="files" multiple className="text-sm" />
          <p className="mt-1 text-xs text-slate-400">{t("يتم فحص الحجم والنوع والبرمجيات الخبيثة لكل ملف.", "Size, type and malware are checked for every file.")}</p>
        </Card>
        <div className="flex gap-2">
          <button className="btn-primary">{t("إرسال الطلب", "Submit request")}</button>
          <a href="/portal" className="btn-secondary">{t("إلغاء", "Cancel")}</a>
        </div>
      </form>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { getChangeType, submitChange, typeVersion } from "@/lib/modules/changes";
import { getVersion } from "@/lib/modules/catalog";
import { cis } from "@/lib/modules/cmdb";
import { users } from "@/lib/directory";
import { PageHeader, Card, Notice, Req } from "@/components/ui";
import { DynamicForm } from "@/components/DynamicForm";

export default async function NewChangeForm({ params }: { params: { typeKey: string } }) {
  await syncDb();
  requireUser("change.request");
  const { t, lang } = i18n();
  const ct = getChangeType(params.typeKey);
  if (!ct || ct.status !== "published") notFound();
  const ver = getVersion(ct.templateKey);
  if (!ver) notFound();
  const b = typeVersion(ct.id)!.body;
  const userOpts = users().filter((u) => u.status === "active").map((u) => ({ id: u.id, label: lang === "ar" ? u.nameAr : u.nameEn }));
  async function submit(fd: FormData) {
    "use server";
    await run(`/changes/new/${params.typeKey}`, (u) => {
      const c = getChangeType(params.typeKey)!;
      const v = getVersion(c.templateKey)!;
      const form: Record<string, any> = {};
      for (const f of v.fields) { const all = fd.getAll("f_" + f.key).map(String); form[f.key] = f.type === "multiselect" ? all : all[0]; }
      const tk = submitChange(u, c.key, form, { subject: str(fd, "subject"), ciIds: fd.getAll("ciIds").map(String) });
      return `/changes/${tk.id}`;
    }, lang === "ar" ? "تم تقديم طلب التغيير" : "Change submitted");
  }
  return (
    <div>
      <PageHeader code="08" title={lang === "ar" ? b.nameAr : b.nameEn} subtitle={`${ct.key} · ${t("قاعدة", "rule")} v${ct.currentVersion} · ${t("نموذج", "form")} v${ver.version}`} />
      {(b.descriptionAr || b.descriptionEn) && <Notice>{lang === "ar" ? b.descriptionAr : b.descriptionEn}</Notice>}
      {ct.templateKey === "it-config-change" && <Notice tone="warn">{t("يُحدد التصنيف النهائي وفق القاعدة التي يضبطها المدير؛ التغيير الطارئ لا يتجاوز الموافقات.", "The final classification follows the manager-defined rule; emergency changes never bypass approvals.")}</Notice>}
      <form action={submit} className="space-y-4">
        <Card title={<>{t("تفاصيل التغيير", "Change details")}<Req ids="BR-08-02 · Flow 16" /></>}>
          <input name="subject" className="input mb-4" placeholder={t("الموضوع", "Subject")} required maxLength={200} />
          <DynamicForm fields={ver.fields} lang={lang} users={userOpts} namePrefix="f_" />
        </Card>
        <Card title={<>{t("عناصر التكوين المتأثرة", "Affected configuration items")}<Req ids="BR-10-02" /></>}>
          <select name="ciIds" multiple className="input min-h-[120px]">{cis().filter((c) => c.status === "active").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </Card>
        <button className="btn-primary">{t("تقديم", "Submit")}</button>
      </form>
    </div>
  );
}

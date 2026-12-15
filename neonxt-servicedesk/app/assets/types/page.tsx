import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { assets, assetTypes, saveAssetType } from "@/lib/modules/assets";
import { PageHeader, Card, Req, Badge, Field } from "@/components/ui";
import { tr } from "../_shared";

export default async function AssetTypesPage() {
  await syncDb();
  requireUser("asset.manage");
  const { t, lang } = i18n();
  async function create(fd: FormData) {
    "use server";
    await run("/assets/types", (u) => `/assets/types/${saveAssetType(u, { key: str(fd, "key"), nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), prefix: str(fd, "prefix"), warrantyAlertDays: num(fd, "warrantyAlertDays") || 30 }).id}`, tr("تم إنشاء النوع", "Type created"));
  }
  return (
    <div>
      <PageHeader code="09" title={t("أنواع الأصول", "Asset types")} subtitle={t("تعريف الأنواع وحالاتها وحقولها ونماذج التسليم دون برمجة", "Define types, statuses, fields and handover templates without code")} actions={<Link href="/assets" className="btn-secondary">{t("السجل", "Register")}</Link>} />
      <Card title={<>{t("الأنواع", "Types")}<Req ids="BR-09-08" /></>} className="mb-4">
        <table className="table">
          <thead><tr><th>{t("المفتاح", "Key")}</th><th>{t("الاسم", "Name")}</th><th>{t("البادئة", "Prefix")}</th><th>{t("الحقول", "Fields")}</th><th>{t("الأصول", "Assets")}</th><th>{t("الحالة", "State")}</th></tr></thead>
          <tbody>{assetTypes().map((x) => (
            <tr key={x.id}><td><Link className="link font-mono" href={`/assets/types/${x.id}`}>{x.key}</Link></td><td>{lang === "ar" ? x.nameAr : x.nameEn}</td><td>{x.prefix}</td>
              <td>{x.fields.length - x.disabledFields.length}/{x.fields.length}</td><td>{assets().filter((a) => a.typeId === x.id).length}</td>
              <td><Badge tone={x.active ? "active" : "inactive"}>{x.active ? t("مفعل", "Active") : t("معطل", "Disabled")}</Badge></td></tr>
          ))}</tbody>
        </table>
      </Card>
      <form action={create}>
        <Card title={t("نوع جديد", "New type")}>
          <div className="grid gap-3 sm:grid-cols-5">
            <Field label={t("المفتاح (إنجليزي)", "Key")}><input name="key" required pattern="[a-z][a-z0-9_]*" className="input" /></Field>
            <Field label={t("الاسم بالعربية", "Arabic name")}><input name="nameAr" required className="input" /></Field>
            <Field label={t("الاسم بالإنجليزية", "English name")}><input name="nameEn" required className="input" /></Field>
            <Field label={t("بادئة الترقيم", "Tag prefix")}><input name="prefix" required className="input" /></Field>
            <Field label={t("تنبيه الضمان (يوم)", "Warranty alert (days)")}><input name="warrantyAlertDays" type="number" defaultValue={30} className="input" /></Field>
          </div>
          <button className="btn-primary mt-3">{t("إنشاء", "Create")}</button>
        </Card>
      </form>
    </div>
  );
}

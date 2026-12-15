import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { activeFields, assetTypes, assetVendors, createAsset, getAssetType, importAssetsCsv, CONDITIONS, al, type Condition } from "@/lib/modules/assets";
import { branches } from "@/lib/directory";
import { flash } from "@/lib/session";
import { PageHeader, Card, Field, Req, Notice } from "@/components/ui";
import { DynamicForm } from "@/components/DynamicForm";
import { tr, curLang } from "../_shared";

export default async function NewAsset({ searchParams }: { searchParams: { type?: string } }) {
  await syncDb();
  requireUser("asset.manage");
  const { t, lang } = i18n();
  const types = assetTypes().filter((x) => x.active);
  const type = getAssetType(searchParams.type) ?? types[0];
  const L = (x: { nameAr: string; nameEn: string }) => (lang === "ar" ? x.nameAr : x.nameEn);

  async function create(fd: FormData) {
    "use server";
    await run(`/assets/new?type=${type.id}`, (u) => {
      const ty = getAssetType(str(fd, "typeId"))!;
      const custom: Record<string, any> = {};
      for (const f of activeFields(ty)) {
        const all = fd.getAll("c_" + f.key).filter((x) => typeof x === "string") as string[];
        custom[f.key] = f.type === "multiselect" ? all : all[0];
      }
      const a = createAsset(u, {
        tag: str(fd, "tag"), serial: str(fd, "serial"), barcode: str(fd, "barcode"), typeId: ty.id, brand: str(fd, "brand"), model: str(fd, "model"),
        specs: str(fd, "specs"), vendor: str(fd, "vendor"), cost: num(fd, "cost"), purchaseDate: str(fd, "purchaseDate"), warrantyEnd: str(fd, "warrantyEnd"),
        branchId: str(fd, "branchId"), location: str(fd, "location"), condition: str(fd, "condition") as Condition, custom,
      });
      return `/assets/${a.id}`;
    }, tr("تم تسجيل الأصل", "Asset registered"));
  }
  async function doImport(fd: FormData) {
    "use server";
    await run("/assets/new", (u) => {
      const r = importAssetsCsv(u, str(fd, "csv"));
      const rej = r.rejected.map((x) => `#${x.row} ${x.tag}: ${curLang() === "ar" ? x.reasonAr : x.reasonEn}`).join(" | ");
      flash(r.rejected.length ? "err" : "ok", `${tr("تم إنشاء", "Created")} ${r.created.length}; ${tr("مرفوض", "rejected")} ${r.rejected.length}${rej ? " – " + rej : ""}`);
    });
  }

  return (
    <div>
      <PageHeader code="09" title={t("تسجيل أصل", "Register asset")} actions={<Link href="/assets" className="btn-secondary">{t("رجوع", "Back")}</Link>} />
      <div className="mb-3 flex flex-wrap gap-2">
        {types.map((x) => <Link key={x.id} href={`/assets/new?type=${x.id}`} className={x.id === type.id ? "btn-primary btn-sm" : "btn-secondary btn-sm"}>{L(x)}</Link>)}
      </div>
      <form action={create} className="space-y-4">
        <input type="hidden" name="typeId" value={type.id} />
        <Card title={<>{t("بيانات الأصل", "Asset record")} – {L(type)}<Req ids="BR-09-05 · BR-09-01" /></>}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("رقم الأصل *", "Asset number *")}><input name="tag" required className="input" placeholder={`${type.prefix}-0100`} /></Field>
            <Field label={t("الرقم التسلسلي *", "Serial *")}><input name="serial" required className="input" /></Field>
            <Field label={t("الباركود", "Barcode")}><input name="barcode" className="input" /></Field>
            <Field label={t("الماركة", "Brand")}><input name="brand" className="input" /></Field>
            <Field label={t("الطراز", "Model")}><input name="model" className="input" /></Field>
            <Field label={t("المورد", "Vendor")}><select name="vendor" className="input"><option value="">—</option>{assetVendors().map((v) => <option key={v.id}>{v.name}</option>)}</select></Field>
            <Field label={t("التكلفة (ر.س)", "Cost (SAR)")}><input name="cost" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label={t("تاريخ الشراء", "Purchase date")}><input name="purchaseDate" type="date" className="input" /></Field>
            <Field label={t("نهاية الضمان", "Warranty end")}><input name="warrantyEnd" type="date" className="input" /></Field>
            <Field label={t("الفرع", "Branch")}><select name="branchId" className="input">{branches().map((b) => <option key={b.id} value={b.id}>{L(b)}</option>)}</select></Field>
            <Field label={t("الموقع", "Location")}><input name="location" className="input" /></Field>
            <Field label={t("الحالة المادية", "Condition")}><select name="condition" className="input">{CONDITIONS.map((c) => <option key={c} value={c}>{al(c, lang)}</option>)}</select></Field>
            <label className="block sm:col-span-3"><span className="label">{t("المواصفات", "Specs")}</span><textarea name="specs" className="input" /></label>
          </div>
        </Card>
        <Card title={<>{t("حقول النوع المخصصة", "Type-specific fields")}<Req ids="BR-09-08" /></>}>
          {activeFields(type).length ? <DynamicForm fields={activeFields(type)} lang={lang} namePrefix="c_" /> : <p className="text-sm text-slate-500">—</p>}
        </Card>
        <button className="btn-primary">{t("تسجيل", "Register")}</button>
      </form>
      <form action={doImport} className="mt-6">
        <Card title={<>{t("استيراد CSV", "CSV import")}<Req ids="Flow 17" /></>}>
          <Notice>{t("الصف الأول عناوين. الأعمدة: tag, serial, type (المفتاح أو الاسم الإنجليزي), barcode, brand, model, vendor, cost, purchaseDate, warrantyEnd, branch, location, condition, custom.<حقل>. يُرفض كل صف مكرر في الرقم أو التسلسلي مع السبب.",
            "First row is the header. Columns: tag, serial, type (key or English name), barcode, brand, model, vendor, cost, purchaseDate, warrantyEnd, branch, location, condition, custom.<field>. Rows with a duplicate tag/serial are rejected individually with a reason.")}</Notice>
          <textarea name="csv" className="input min-h-[140px] font-mono text-xs" defaultValue={"tag,serial,type,brand,model,branch,location,custom.size\nMON-0200,SN-MON-0200,monitor,Dell,P2423,BR-RUH,HQ – IT store,24"} />
          <button className="btn-primary mt-2">{t("استيراد", "Import")}</button>
        </Card>
      </form>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import { vendors, saveVendor, setVendorActive, vendorTickets, contracts } from "@/lib/modules/vendors";
import { PageHeader, Card, Badge, Req, Field } from "@/components/ui";
import { VenTabs } from "@/app/licenses/_parts/LicTabs";

export default async function VendorsPage({ searchParams }: { searchParams: { edit?: string } }) {
  await syncDb();
  const user = requireUser("vendor.view");
  const { t, lang } = i18n();
  const manage = can(user, "vendor.manage");
  const editing = vendors().find((v) => v.id === searchParams.edit);
  async function save(fd: FormData) {
    "use server"; const { t } = i18n();
    await run("/vendors", (u) => {
      saveVendor(u, { id: str(fd, "id") || undefined, name: str(fd, "name"), nameAr: str(fd, "nameAr"), kind: str(fd, "kind"), contactName: str(fd, "contactName"), email: str(fd, "email"), phone: str(fd, "phone") });
      return "/vendors";
    }, t("تم الحفظ", "Saved"));
  }
  async function toggle(fd: FormData) {
    "use server"; const { t } = i18n();
    await run("/vendors", (u) => setVendorActive(u, str(fd, "id"), str(fd, "active") === "1"), t("تم", "Done"));
  }
  return (
    <div>
      <PageHeader code="13" title={t("الموردون والعقود", "Vendors & contracts")} subtitle={t("الموردون، تذاكر الموردين، العقود والتجديدات ومراجع ERP", "Vendors, vendor tickets, contracts, renewals and ERP references")} />
      <VenTabs t={t} active="vendors" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={<>{t("الموردون", "Vendors")}<Req ids="BR-13-09 · BR-13-12" /></>}>
          <table className="table">
            <thead><tr><th>{t("المورد", "Vendor")}</th><th>{t("النوع", "Type")}</th><th>{t("جهة الاتصال", "Contact")}</th><th>{t("العقود", "Contracts")}</th><th>{t("تذاكر مفتوحة", "Open tickets")}</th><th>{t("الحالة", "Status")}</th><th /></tr></thead>
            <tbody>
              {vendors().map((v) => (
                <tr key={v.id}>
                  <td className="font-semibold">{lang === "ar" ? v.nameAr : v.name}<div className="text-xs text-slate-400">{v.id}</div></td>
                  <td>{v.kind}</td>
                  <td className="text-xs">{v.contactName}<br />{v.email} {v.phone}</td>
                  <td>{contracts().filter((c) => c.vendorId === v.id).length}</td>
                  <td>{vendorTickets().filter((x) => x.vendorId === v.id && !["resolved", "closed"].includes(x.status)).length}</td>
                  <td><Badge tone={v.active ? "active" : "inactive"}>{v.active ? t("نشط", "Active") : t("معطل", "Disabled")}</Badge></td>
                  <td className="whitespace-nowrap">
                    {manage && (
                      <form action={toggle} className="inline">
                        <input type="hidden" name="id" value={v.id} /><input type="hidden" name="active" value={v.active ? "0" : "1"} />
                        <a className="btn-secondary btn-sm me-1" href={`/vendors?edit=${v.id}`}>{t("تعديل", "Edit")}</a>
                        <button className="btn-secondary btn-sm">{v.active ? t("تعطيل", "Disable") : t("تفعيل", "Enable")}</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-400">{t("لا يُحذف المورد الذي له سجل؛ يُعطل للاستخدام الجديد فقط.", "Vendors with history are never deleted – they are disabled for new use only.")}</p>
        </Card>
        {manage && (
          <Card title={editing ? t("تعديل مورد", "Edit vendor") : t("مورد جديد", "New vendor")}>
            <form action={save} className="space-y-3">
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label={t("الاسم (EN)", "Name (EN)")}><input name="name" className="input" defaultValue={editing?.name} required /></Field>
              <Field label={t("الاسم (AR)", "Name (AR)")}><input name="nameAr" className="input" defaultValue={editing?.nameAr} required /></Field>
              <Field label={t("النوع", "Type")}>
                <select name="kind" className="input" defaultValue={editing?.kind ?? "software"}>{["software", "hardware", "isp", "security", "services"].map((k) => <option key={k}>{k}</option>)}</select>
              </Field>
              <Field label={t("جهة الاتصال", "Contact")}><input name="contactName" className="input" defaultValue={editing?.contactName} /></Field>
              <Field label={t("البريد", "Email")}><input name="email" className="input" defaultValue={editing?.email} /></Field>
              <Field label={t("الهاتف", "Phone")}><input name="phone" className="input" defaultValue={editing?.phone} /></Field>
              <button className="btn-primary">{t("حفظ", "Save")}</button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}

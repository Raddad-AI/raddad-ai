import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import { assets, getAssetType, isAvailableForHandover, CONDITIONS, al, type Condition } from "@/lib/modules/assets";
import { createHandover } from "@/lib/modules/custody";
import { branches, getBranch, users } from "@/lib/directory";
import { nowIso } from "@/lib/clock";
import { PageHeader, Card, Req, Field, Empty, Notice } from "@/components/ui";
import { lines, tr } from "../../assets/_shared";

export default async function NewHandover({ searchParams }: { searchParams: { branch?: string; employee?: string; ticket?: string } }) {
  await syncDb();
  const user = requireUser("custody.manage");
  const { t, lang } = i18n();
  const branch = searchParams.branch ?? user.branchId;
  const avail = assets().filter((a) => isAvailableForHandover(a) && (!branch || branch === "all" || a.branchId === branch));
  const L = (x?: { nameAr: string; nameEn: string }) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : "—");
  const staff = users().filter((u) => u.status === "active" && can(u, "custody.manage"));
  async function create(fd: FormData) {
    "use server";
    await run("/custody/new", (u) => {
      const ids = fd.getAll("asset").filter((x) => typeof x === "string") as string[];
      const c = createHandover(u, {
        employeeId: str(fd, "employeeId"), method: str(fd, "method") as any, responsibleId: str(fd, "responsibleId"), handoverDate: str(fd, "handoverDate"),
        location: str(fd, "location"), ticketId: str(fd, "ticketId") || undefined, notes: str(fd, "notes"),
        items: ids.map((id) => ({ assetId: id, condition: str(fd, `cond_${id}`) as Condition, accessories: lines(str(fd, `acc_${id}`)) })),
      });
      return `/custody/${c.id}`;
    }, tr("تم إنشاء سجل التسليم وحجز الأصول", "Handover created and assets reserved"));
  }
  return (
    <div>
      <PageHeader code="09" title={t("سجل تسليم جديد", "New handover record")} actions={<Link href="/custody" className="btn-secondary">{t("رجوع", "Back")}</Link>} />
      <Notice>{t("سجل واحد يضم عدة أصول لكل منها رقمها وحالتها وملحقاتها. يتم حجز الأصول فورًا ولا تُعد العهدة مؤكدة إلا بعد التحقق.", "One record holds several assets, each with its own number, condition and accessories. Assets are reserved immediately; custody is confirmed only after verification.")}</Notice>
      <form className="mb-3 flex gap-2">
        <select name="branch" defaultValue={branch} className="input max-w-xs"><option value="all">{t("كل الفروع", "All branches")}</option>{branches().map((b) => <option key={b.id} value={b.id}>{L(b)}</option>)}</select>
        <button className="btn-secondary">{t("عرض الأصول المتاحة", "Show available assets")}</button>
      </form>
      <form action={create} className="space-y-4">
        <Card title={<>{t("الموظف والتسليم", "Employee & handover")}<Req ids="BR-09-04 · BR-09-06" /></>}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("الموظف المستلم", "Receiving employee")}><select name="employeeId" required defaultValue={searchParams.employee ?? ""} className="input"><option value="">—</option>{users().filter((u) => u.status === "active").map((u) => <option key={u.id} value={u.id}>{L(u)} ({u.employeeNo})</option>)}</select></Field>
            <Field label={t("المسؤول عن التسليم", "Responsible person")}><select name="responsibleId" defaultValue={user.id} className="input">{staff.map((u) => <option key={u.id} value={u.id}>{L(u)}</option>)}</select></Field>
            <Field label={t("طريقة التأكيد", "Confirmation method")}><select name="method" className="input"><option value="digital">{al("digital", lang)}</option><option value="paper">{al("paper", lang)}</option></select></Field>
            <Field label={t("تاريخ التسليم", "Handover date")}><input type="date" name="handoverDate" defaultValue={nowIso().slice(0, 10)} className="input" /></Field>
            <Field label={t("الموقع", "Location")}><input name="location" className="input" placeholder={L(getBranch(branch))} /></Field>
            <Field label={t("التذكرة المرتبطة", "Linked ticket")}><input name="ticketId" defaultValue={searchParams.ticket} className="input" /></Field>
            <label className="block sm:col-span-3"><span className="label">{t("ملاحظات", "Notes")}</span><input name="notes" className="input" /></label>
          </div>
        </Card>
        <Card title={<>{t("الأصول المتاحة للتسليم", "Assets available for handover")} ({avail.length})<Req ids="BR-09-15" /></>}>
          {avail.length === 0 ? <Empty>{t("لا توجد أصول جاهزة غير مخصصة", "No ready, unallocated assets")}</Empty> : (
            <table className="table text-sm"><thead><tr><th></th><th>{t("الأصل", "Asset")}</th><th>{t("الوصف", "Description")}</th><th>{t("الحالة عند التسليم", "Condition at handover")}</th><th>{t("الملحقات (مفصولة بفواصل)", "Accessories (comma-separated)")}</th></tr></thead>
              <tbody>{avail.map((a) => (
                <tr key={a.id}><td><input type="checkbox" name="asset" value={a.id} /></td><td className="font-mono">{a.tag}<div className="text-xs text-slate-400">{a.serial}</div></td>
                  <td>{L(getAssetType(a.typeId))} · {a.brand} {a.model}<div className="text-xs text-slate-400">{a.location}</div></td>
                  <td><select name={`cond_${a.id}`} defaultValue={a.condition} className="input">{CONDITIONS.filter((c) => c !== "Damaged").map((c) => <option key={c} value={c}>{al(c, lang)}</option>)}</select></td>
                  <td><input name={`acc_${a.id}`} defaultValue={getAssetType(a.typeId)?.handoverTemplate.accessories.join(", ")} className="input" /></td></tr>
              ))}</tbody></table>
          )}
        </Card>
        <button className="btn-primary">{t("إنشاء التسليم وحجز الأصول", "Create handover & reserve assets")}</button>
      </form>
    </div>
  );
}

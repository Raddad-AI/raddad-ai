import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { cancelErpRequest, createItem, erpRequests, getItem, items, openErpFor, recordMovement, stockAlerts } from "@/lib/modules/inventory";
import { branches, getBranch, users } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { redirect } from "next/navigation";
import { PageHeader, Card, Req, Stat, Field, Badge } from "@/components/ui";
import { SBadge, tr } from "../assets/_shared";

export default async function InventoryPage({ searchParams }: { searchParams: { branch?: string; low?: string } }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "inventory.manage") && !can(user, "asset.view")) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const manage = can(user, "inventory.manage");
  const L = (x?: { nameAr: string; nameEn: string }) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : "—");
  const list = items().filter((i) => (!searchParams.branch || i.branchId === searchParams.branch) && (!searchParams.low || i.balance <= i.reorderThreshold));
  async function move(fd: FormData) {
    "use server";
    await run("/inventory", (u) => { recordMovement(u, { itemId: str(fd, "itemId"), type: str(fd, "type") as any, qty: num(fd, "qty"), ref: str(fd, "ref"), issuedToId: str(fd, "issuedToId"), ticketId: str(fd, "ticketId"), note: str(fd, "note") }); }, tr("تم تسجيل الحركة", "Movement recorded"));
  }
  async function add(fd: FormData) {
    "use server";
    await run("/inventory", (u) => { createItem(u, { sku: str(fd, "sku"), nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), unit: str(fd, "unit"), branchId: str(fd, "branchId"), reorderThreshold: num(fd, "threshold"), reorderQty: num(fd, "reorderQty") }); }, tr("تمت إضافة الصنف", "Item added"));
  }
  async function cancelErp(fd: FormData) {
    "use server";
    await run("/inventory", (u) => cancelErpRequest(u, str(fd, "id")), tr("تم إلغاء الطلب", "Request cancelled"));
  }
  const low = items().filter((i) => i.balance <= i.reorderThreshold).length;
  const openErp = erpRequests().filter((r) => r.status === "Open");
  return (
    <div>
      <PageHeader code="09" title={t("المخزون والمستهلكات", "Inventory & consumables")} subtitle={t("حركات الاستلام والصرف ومنع الرصيد السالب وإعادة الطلب عبر ERP", "Receipt/issue movements, no negative balance, ERP reorder")} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("الأصناف", "Items")} value={items().length} href="/inventory" />
        <Stat label={t("عند/تحت حد الطلب", "At/below reorder")} value={low} tone="red" href="/inventory?low=1" />
        <Stat label={t("طلبات ERP مفتوحة", "Open ERP requests")} value={openErp.length} tone="amber" />
        <Stat label={t("تنبيهات", "Alerts")} value={stockAlerts().length} tone="slate" />
      </div>
      <Card title={<>{t("الأرصدة", "Balances")}<Req ids="BR-09-02 · BR-09-03" /></>} className="mb-4"
        actions={<form className="flex gap-2"><select name="branch" defaultValue={searchParams.branch ?? ""} className="input"><option value="">{t("كل الفروع", "All branches")}</option>{branches().map((b) => <option key={b.id} value={b.id}>{L(b)}</option>)}</select><button className="btn-secondary btn-sm">{t("تصفية", "Filter")}</button></form>}>
        <table className="table text-sm"><thead><tr><th>{t("الرمز", "SKU")}</th><th>{t("الصنف", "Item")}</th><th>{t("الفرع", "Branch")}</th><th>{t("الرصيد", "Balance")}</th><th>{t("حد الطلب", "Reorder at")}</th><th>{t("كمية الطلب", "Reorder qty")}</th><th>{t("مرجع ERP", "ERP ref")}</th></tr></thead>
          <tbody>{list.map((i) => (
            <tr key={i.id}><td className="font-mono">{i.sku}</td><td><Link className="link" href={`/inventory/${i.id}`}>{L(i)}</Link></td><td>{L(getBranch(i.branchId))}</td>
              <td className={i.balance <= i.reorderThreshold ? "font-bold text-red-600" : "font-bold"}>{i.balance} {i.unit}</td><td>{i.reorderThreshold}</td><td>{i.reorderQty}</td><td className="font-mono">{openErpFor(i.id)?.id ?? "—"}</td></tr>
          ))}</tbody></table>
      </Card>
      {manage && (
        <form action={move} className="mb-4">
          <Card title={<>{t("حركة استلام / صرف", "Receipt / issue movement")}<Req ids="Flow 18" /></>}>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label={t("الصنف", "Item")}><select name="itemId" className="input">{items().filter((i) => i.active).map((i) => <option key={i.id} value={i.id}>{L(i)} – {L(getBranch(i.branchId))} ({i.balance})</option>)}</select></Field>
              <Field label={t("النوع", "Type")}><select name="type" className="input"><option value="issue">{t("صرف", "Issue")}</option><option value="receipt">{t("استلام", "Receipt")}</option></select></Field>
              <Field label={t("الكمية", "Quantity")}><input name="qty" type="number" min={1} step={1} required className="input" /></Field>
              <Field label={t("المرجع (مثل ERP-PR)", "Reference (e.g. ERP-PR)")}><input name="ref" className="input" /></Field>
              <Field label={t("المستلم (للصرف)", "Issued to")}><select name="issuedToId" className="input"><option value="">—</option>{users().filter((u) => u.status === "active").map((u) => <option key={u.id} value={u.id}>{L(u)}</option>)}</select></Field>
              <Field label={t("التذكرة", "Ticket")}><input name="ticketId" className="input" /></Field>
              <Field label={t("ملاحظة", "Note")}><input name="note" className="input" /></Field>
            </div>
            <button className="btn-primary mt-3">{t("تسجيل الحركة", "Commit movement")}</button>
          </Card>
        </form>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("طلبات الشراء في ERP", "ERP purchase requests")}<Req ids="BR-09-03" /></>}>
          <table className="table text-sm"><thead><tr><th>{t("المرجع", "Reference")}</th><th>{t("الصنف", "Item")}</th><th>{t("الكمية", "Qty")}</th><th>{t("التاريخ", "Date")}</th><th>{t("الحالة", "Status")}</th><th></th></tr></thead>
            <tbody>{[...erpRequests()].reverse().map((r) => (
              <tr key={r.id}><td className="font-mono">{r.id}</td><td>{L(getItem(r.itemId))}</td><td>{r.qty}</td><td>{fmtDate(r.createdAt, lang, calendar)}</td><td><SBadge v={r.status} lang={lang} /></td>
                <td>{manage && r.status === "Open" && <form action={cancelErp}><input type="hidden" name="id" value={r.id} /><button className="btn-secondary btn-sm">{t("إلغاء", "Cancel")}</button></form>}</td></tr>
            ))}</tbody></table>
        </Card>
        <Card title={t("تنبيهات إعادة الطلب", "Reorder alerts")}>
          <ul className="space-y-1 text-sm">{[...stockAlerts()].reverse().map((a) => <li key={a.id}>{fmtDate(a.at, lang, calendar)} · {L(getItem(a.itemId))}: {a.balance} ≤ {a.threshold} → <span className="font-mono">{a.erpRef}</span> <Badge tone="pending">{t("طلب جديد", "new request")}</Badge></li>)}</ul>
        </Card>
      </div>
      {manage && (
        <form action={add} className="mt-4">
          <Card title={t("صنف جديد", "New item")}>
            <div className="grid gap-3 sm:grid-cols-7">
              <input name="sku" required className="input" placeholder="SKU" /><input name="nameAr" required className="input" placeholder={t("الاسم بالعربية", "Arabic name")} />
              <input name="nameEn" required className="input" placeholder={t("الاسم بالإنجليزية", "English name")} /><input name="unit" className="input" placeholder="pcs" />
              <select name="branchId" className="input">{branches().map((b) => <option key={b.id} value={b.id}>{L(b)}</option>)}</select>
              <input name="threshold" type="number" min={0} required className="input" placeholder={t("حد الطلب", "Reorder at")} /><input name="reorderQty" type="number" min={1} required className="input" placeholder={t("كمية الطلب", "Reorder qty")} />
            </div>
            <button className="btn-primary mt-3">{t("إضافة", "Add")}</button>
          </Card>
        </form>
      )}
    </div>
  );
}

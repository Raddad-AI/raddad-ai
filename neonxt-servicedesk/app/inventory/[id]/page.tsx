import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser, i18n, run, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { erpRequests, getItem, itemMovements, updateReorder } from "@/lib/modules/inventory";
import { getBranch, userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, KV, Req, Empty } from "@/components/ui";
import { SBadge, tr } from "../../assets/_shared";

export default async function ItemPage({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "inventory.manage") && !can(user, "asset.view")) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const it = getItem(params.id);
  if (!it) notFound();
  const id = it.id;
  const L = (x?: { nameAr: string; nameEn: string }) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : "—");
  async function save(fd: FormData) {
    "use server";
    await run(`/inventory/${id}`, (u) => updateReorder(u, id, num(fd, "threshold"), num(fd, "qty")), tr("تم الحفظ", "Saved"));
  }
  const mv = itemMovements(id);
  return (
    <div>
      <PageHeader code="09" title={`${L(it)} · ${it.sku}`} actions={<Link href="/inventory" className="btn-secondary">{t("رجوع", "Back")}</Link>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t("الصنف", "Item")}>
          <KV items={[[t("الفرع", "Branch"), L(getBranch(it.branchId))], [t("الرصيد", "Balance"), `${it.balance} ${it.unit}`], [t("حد الطلب", "Reorder at"), it.reorderThreshold], [t("كمية الطلب", "Reorder qty"), it.reorderQty]]} />
          {can(user, "inventory.manage") && (
            <form action={save} className="mt-3 flex gap-2">
              <input name="threshold" type="number" min={0} defaultValue={it.reorderThreshold} className="input" /><input name="qty" type="number" min={1} defaultValue={it.reorderQty} className="input" />
              <button className="btn-secondary btn-sm">{t("تحديث حد الطلب", "Update reorder")}</button>
            </form>
          )}
        </Card>
        <Card title={<>{t("طلبات ERP", "ERP requests")}<Req ids="BR-09-03" /></>}>
          <ul className="text-sm">{erpRequests().filter((r) => r.itemId === id).map((r) => <li key={r.id}><span className="font-mono">{r.id}</span> · {r.qty} · <SBadge v={r.status} lang={lang} /> · {fmtDate(r.createdAt, lang, calendar)}</li>)}</ul>
        </Card>
      </div>
      <Card title={<>{t("سجل الحركات", "Movement history")}<Req ids="BR-09-02" /></>} className="mt-4">
        {mv.length === 0 ? <Empty>—</Empty> : (
          <table className="table text-sm"><thead><tr><th>#</th><th>{t("التاريخ", "Date")}</th><th>{t("النوع", "Type")}</th><th>{t("الكمية", "Qty")}</th><th>{t("قبل → بعد", "Before → after")}</th><th>{t("المستلم", "Issued to")}</th><th>{t("المرجع", "Ref")}</th><th>{t("بواسطة", "By")}</th></tr></thead>
            <tbody>{mv.map((m) => <tr key={m.id}><td>{m.id}</td><td>{fmtDate(m.at, lang, calendar)}</td><td>{m.type === "issue" ? t("صرف", "Issue") : t("استلام", "Receipt")}</td><td>{m.qty}</td><td>{m.balanceBefore} → {m.balanceAfter}</td><td>{m.issuedToId ? userName(m.issuedToId, lang) : "—"}</td><td>{m.ref ?? m.ticketId ?? "—"}</td><td>{userName(m.actorId, lang)}</td></tr>)}</tbody></table>
        )}
      </Card>
    </div>
  );
}

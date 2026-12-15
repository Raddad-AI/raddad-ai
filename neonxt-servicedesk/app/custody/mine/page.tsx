import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { custodyOf } from "@/lib/modules/custody";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Req, Empty } from "@/components/ui";
import { SBadge } from "../../assets/_shared";

/** BR-09-07: the employee's confirmed, pending and returned custody with receipt downloads. */
export default async function MyCustody() {
  await syncDb();
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const list = custodyOf(user.id);
  const groups: [string, typeof list][] = [
    [t("بانتظار تأكيدي", "Awaiting my confirmation"), list.filter((c) => c.status === "Pending" || c.status === "Reserved")],
    [t("مؤكدة", "Confirmed"), list.filter((c) => c.status === "Confirmed")],
    [t("مُعادة", "Returned"), list.filter((c) => c.status === "Returned")],
  ];
  return (
    <div>
      <PageHeader code="09" title={t("عهدتي", "My custody")} />
      {groups.map(([title, rows]) => (
        <Card key={title} title={<>{title} ({rows.length})<Req ids="BR-09-07" /></>} className="mb-4">
          {rows.length === 0 ? <Empty>—</Empty> : (
            <table className="table text-sm"><thead><tr><th>#</th><th>{t("الأصول", "Assets")}</th><th>{t("الحالة", "Status")}</th><th>{t("التسليم", "Handover")}</th><th>{t("الإثبات", "Proof")}</th></tr></thead>
              <tbody>{rows.map((c) => (
                <tr key={c.id}><td><Link className="link" href={`/custody/${c.id}`}>{c.id}</Link></td>
                  <td>{c.items.map((i) => <div key={i.assetId}>{i.tag} · {i.description} {i.returnedAt && <SBadge v="Returned" lang={lang} />}</div>)}</td>
                  <td><SBadge v={c.status} lang={lang} /></td><td>{fmtDate(c.handoverDate, lang, calendar, false)}</td>
                  <td className="space-x-2">{c.confirmation && <Link className="link" href={`/custody/${c.id}/receipt`}>{t("إيصال الاستلام", "Receipt")} {c.confirmation.receiptNo}</Link>}
                    {c.returnProofs.map((p) => <Link key={p.no} className="link ms-2" href={`/custody/${c.id}/receipt?proof=${p.no}`}>{p.no}</Link>)}</td></tr>
              ))}</tbody></table>
          )}
        </Card>
      ))}
    </div>
  );
}

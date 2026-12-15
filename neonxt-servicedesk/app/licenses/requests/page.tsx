import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate } from "@/lib/i18n";
import { userName } from "@/lib/directory";
import { licRequests, planLabel, seatState } from "@/lib/modules/licenses";
import { visibleTemplates } from "@/lib/modules/catalog";
import { PageHeader, Card, Badge, Req, Empty } from "@/components/ui";
import { LicTabs } from "../_parts/LicTabs";

export default async function Requests({ searchParams }: { searchParams: { status?: string } }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "license.request") && !can(user, "license.view")) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const all = can(user, "license.view");
  const list = licRequests().filter((r) => (all || r.requesterId === user.id || r.userId === user.id) && (!searchParams.status || r.status === searchParams.status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const types = visibleTemplates(user).filter((x) => x.module === "13" && x.key.startsWith("lic-"));
  return (
    <div>
      <PageHeader code="13" title={t("طلبات التراخيص", "License requests")} actions={<Link className="btn-primary" href="/licenses/requests/new">{t("طلب ترخيص جديد", "Request a license")}</Link>} />
      {all && <LicTabs t={t} active="requests" />}
      <Card title={<>{t("أنواع الطلبات المتاحة لك", "Request types available to you")}<Req ids="BR-13-14 · page 35" /></>}>
        <div className="flex flex-wrap gap-2">{types.map((x) => <Link key={x.id} className="btn-secondary btn-sm" href={x.key === "lic-new" ? "/licenses/requests/new" : `/portal/new/${x.key}`}>{lang === "ar" ? x.nameAr : x.nameEn}</Link>)}</div>
      </Card>
      <Card className="mt-4" title={<>{t("الطلبات", "Requests")}<Req ids="BR-13-15 · BR-13-16 · BR-13-18" /></>}>
        {!list.length ? <Empty>{t("لا توجد طلبات", "No requests")}</Empty> : (
          <table className="table">
            <thead><tr><th>ID</th><th>{t("النوع", "Type")}</th><th>{t("الترخيص", "License")}</th><th>{t("المستفيد", "Beneficiary")}</th><th>{t("الحالة", "Status")}</th><th>{t("المقعد", "Seat")}</th><th>{t("التذكرة", "Ticket")}</th><th>{t("التاريخ", "Date")}</th></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.id}>
                <td><Link className="link" href={`/licenses/requests/${r.id}`}>{r.id}</Link></td><td>{r.action}</td>
                <td>{r.fromPlanId && `${planLabel(r.fromPlanId, lang)} → `}{planLabel(r.planId, lang)}</td>
                <td>{r.assetTag ?? userName(r.userId, lang)}</td><td><Badge tone={r.status === "completed" ? "Done" : r.status === "waiting_supply" ? "warning" : undefined}>{r.status}</Badge></td>
                <td><Badge>{seatState(r)}</Badge></td><td><Link className="link" href={`/tickets/${r.ticketId}`}>{r.ticketId}</Link></td><td className="text-xs">{fmtDate(r.createdAt, lang, calendar)}</td>
              </tr>))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

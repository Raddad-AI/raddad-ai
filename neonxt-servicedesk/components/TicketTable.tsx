import Link from "next/link";
import type { Ticket } from "@/lib/types";
import { Badge, Empty } from "./ui";
import { fmtDate, label, type Lang } from "@/lib/i18n";
import { userName, getTeam } from "@/lib/directory";
import { slaView } from "@/lib/modules/sla";

export function TicketTable({ list, lang, calendar, showRequester = true }: { list: Ticket[]; lang: Lang; calendar: any; showRequester?: boolean }) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  if (!list.length) return <Empty>{t("لا توجد سجلات", "No records")}</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>{t("الرقم", "No.")}</th><th>{t("التاريخ", "Date")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("الأولوية", "Priority")}</th>
            <th>{t("الحالة", "Status")}</th>{showRequester && <th>{t("المستفيد", "Requester")}</th>}<th>{t("الفريق", "Team")}</th>
            <th>{t("المسند إليه", "Assigned to")}</th><th>SLA</th>
          </tr>
        </thead>
        <tbody>
          {list.map((x) => {
            const s = slaView(x);
            return (
              <tr key={x.id}>
                <td className="whitespace-nowrap font-mono"><Link className="link" href={`/tickets/${x.id}`}>{x.id}</Link></td>
                <td className="whitespace-nowrap text-xs">{fmtDate(x.createdAt, lang, calendar)}</td>
                <td><div className="font-medium">{x.subject}</div><div className="text-xs text-slate-500">{lang === "ar" ? x.serviceNameAr : x.serviceNameEn}</div></td>
                <td><Badge>{x.priority}</Badge></td>
                <td>
                  <Badge tone={x.status}>{label(x.status, lang)}</Badge>
                  {(x.approvalState === "pending" || x.approvalState === "no_rule") && <div className="mt-1"><Badge tone={x.approvalState}>{label(x.approvalState, lang)}</Badge></div>}
                </td>
                {showRequester && <td className="text-xs">{lang === "ar" ? x.requesterSnapshot.nameAr : x.requesterSnapshot.nameEn}</td>}
                <td className="text-xs">{lang === "ar" ? getTeam(x.teamId)?.nameAr : getTeam(x.teamId)?.nameEn}</td>
                <td className="text-xs">{x.assigneeId ? userName(x.assigneeId, lang) : <span className="text-amber-600">{t("غير مسند", "Unassigned")}</span>}</td>
                <td>{s ? <Badge tone={s.stopped ? "ok" : s.state}>{s.stopped ? t("مكتمل", "Met") : s.paused ? t("متوقف مؤقتًا", "Paused") : `${s.pct}%`}</Badge> : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

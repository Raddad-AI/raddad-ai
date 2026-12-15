import { syncDb } from "@/lib/remote";
import { requireUser, i18n, run } from "@/lib/session";
import { col, persist } from "@/lib/db";
import { nowIso } from "@/lib/clock";
import type { Notification } from "@/lib/types";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Empty, Badge } from "@/components/ui";

export default async function Notifications() {
  await syncDb();
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const list = col<Notification>("notifications").filter((n) => n.toUserId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);
  async function markAll() {
    "use server";
    await run("/notifications", (u) => {
      for (const n of col<Notification>("notifications")) if (n.toUserId === u.id && !n.readAt) n.readAt = nowIso();
      persist();
    });
  }
  return (
    <div>
      <PageHeader title={t("الإشعارات", "Notifications")} subtitle={t("داخل النظام والبريد وTeams حسب الأحداث", "In-app, email and Teams by event")} actions={<form action={markAll}><button className="btn-secondary">{t("تعليم الكل كمقروء", "Mark all read")}</button></form>} />
      <Card>
        {list.length ? (
          <table className="table">
            <thead><tr><th>{t("القناة", "Channel")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("الحالة", "Status")}</th><th>{t("التاريخ", "Date")}</th></tr></thead>
            <tbody>{list.map((n) => (
              <tr key={n.id} className={!n.readAt && n.channel === "inapp" ? "font-semibold" : ""}>
                <td><Badge tone="slate">{n.channel}</Badge></td>
                <td>{n.link ? <a className="link" href={n.link}>{n.subject}</a> : n.subject}<div className="text-xs font-normal text-slate-500">{n.body}</div></td>
                <td><Badge tone={n.status === "sent" ? "ok" : n.status === "failed" ? "breached" : "warning"}>{n.status}</Badge></td>
                <td className="whitespace-nowrap text-xs">{fmtDate(n.createdAt, lang, calendar)}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty>{t("لا توجد إشعارات", "No notifications")}</Empty>}
      </Card>
    </div>
  );
}

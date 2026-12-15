import { syncDb } from "@/lib/remote";
import { requireUser, i18n } from "@/lib/session";
import { queues } from "@/lib/modules/tickets";
import { PageHeader, Card, Req } from "@/components/ui";
import { TicketTable } from "@/components/TicketTable";

export default async function MyRequests() {
  await syncDb();
  const user = requireUser("portal.use");
  const { t, lang, calendar } = i18n();
  const list = queues(user).myRequests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div>
      <PageHeader code="01" title={t("طلباتي", "My requests")} subtitle={t("تتبع الطلبات والردود العامة والمرفقات وتأكيد الحل أو طلب إعادة الفتح", "Track requests, public replies and attachments; confirm or reopen")} actions={<a href="/portal" className="btn-primary">{t("طلب جديد", "New request")}</a>} />
      <Card title={<>{t("الطلبات", "Requests")}<Req ids="BR-01-03" /></>}>
        <TicketTable list={list} lang={lang} calendar={calendar} showRequester={false} />
      </Card>
    </div>
  );
}

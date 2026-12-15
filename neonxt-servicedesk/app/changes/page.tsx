import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, i18n } from "@/lib/session";
import { can } from "@/lib/rbac";
import { visibleChanges, getChangeType } from "@/lib/modules/changes";
import { userName } from "@/lib/directory";
import { fmtDate, label } from "@/lib/i18n";
import { PageHeader, Card, Stat, Badge, Empty, Req } from "@/components/ui";
import { TERMINAL_STATUSES } from "@/lib/types";

export default async function Changes({ searchParams }: { searchParams: { stage?: string } }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "change.request") && !can(user, "ticket.view.all")) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const all = visibleChanges(user).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const list = searchParams.stage ? all.filter((x) => x.change?.stage === searchParams.stage) : all;
  const open = all.filter((x) => !TERMINAL_STATUSES.includes(x.status));
  const st = (s: string) => open.filter((x) => x.change?.stage === s).length;
  return (
    <div>
      <PageHeader code="08" title={t("إدارة التغييرات التقنية", "IT change management")} subtitle={t("تغييرات البنية التحتية فقط: الشبكات والأمن والخوادم والسحابة والأجهزة وأنظمة التشغيل", "Infrastructure only: network, security, servers, cloud, devices and OS (no application development / CI-CD)")}
        actions={<>
          {can(user, "change.request") && <Link href="/changes/new" className="btn-primary">{t("طلب تغيير", "Request a change")}</Link>}
          {can(user, "change.rules.manage") && <Link href="/changes/rules" className="btn-secondary">{t("أنواع وقواعد التغيير", "Change types & rules")}</Link>}
        </>} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label={t("مراجعة المدير", "Manager review")} value={st("ManagerReview")} tone="red" href="/changes?stage=ManagerReview" />
        <Stat label={t("بانتظار الموافقة", "Awaiting approval")} value={st("Approval")} tone="amber" href="/changes?stage=Approval" />
        <Stat label={t("مجدولة", "Scheduled")} value={st("Scheduled")} href="/changes?stage=Scheduled" />
        <Stat label={t("قيد التنفيذ/الاختبار", "Executing / testing")} value={st("Executing") + st("Testing")} href="/changes?stage=Executing" />
        <Stat label={t("تم التراجع", "Rolled back")} value={all.filter((x) => x.change?.stage === "RolledBack").length} tone="slate" href="/changes?stage=RolledBack" />
      </div>
      <Card title={<>{t("طلبات التغيير", "Change requests")}<Req ids="BR-08-02 · Flow 16" /></>}>
        {!list.length ? <Empty>{t("لا توجد طلبات", "No changes")}</Empty> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>{t("الرقم", "No.")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("النوع / الإصدار", "Type / version")}</th><th>{t("التصنيف", "Class.")}</th><th>{t("المخاطر", "Risk")}</th><th>{t("المرحلة", "Stage")}</th><th>{t("الحالة", "Status")}</th><th>{t("النافذة", "Window")}</th><th>{t("مقدم الطلب", "Requester")}</th></tr></thead>
            <tbody>{list.map((x) => (
              <tr key={x.id}><td className="font-mono"><Link className="link" href={`/changes/${x.id}`}>{x.id}</Link></td><td>{x.subject}</td>
                <td className="text-xs">{getChangeType(x.change?.ruleId)?.key ?? <Badge tone="no_rule">{t("بلا قاعدة", "no rule")}</Badge>} {x.change?.ruleVersion ? `v${x.change.ruleVersion}` : ""}</td>
                <td><Badge tone={x.change?.classification === "Emergency" ? "Critical" : x.change?.classification === "Standard" ? "Low" : "Normal"}>{x.change?.classification}</Badge></td>
                <td><Badge>{x.change?.risk}</Badge></td><td><Badge tone="InProgress">{x.change?.stage}</Badge></td><td><Badge>{label(x.status, lang)}</Badge></td>
                <td className="whitespace-nowrap text-xs">{fmtDate(x.change?.windowStart, lang, calendar)}</td><td className="text-xs">{userName(x.requesterId, lang)}</td></tr>))}</tbody>
          </table></div>)}
      </Card>
    </div>
  );
}

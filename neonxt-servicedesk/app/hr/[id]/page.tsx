import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import * as HR from "@/lib/modules/hr";
import { taskEffort } from "@/lib/modules/itasks";
import { getTicket } from "@/lib/modules/tickets";
import { hasRole } from "@/lib/rbac";
import { ForbiddenError } from "@/lib/errors";
import { hasProvider, query } from "@/lib/registry";
import { getUser, getDept, userName } from "@/lib/directory";
import { fmtDate, fmtMinutes, label } from "@/lib/i18n";
import { PageHeader, Card, Badge, KV, Notice, Req, Empty } from "@/components/ui";

export default async function HrCasePage({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser("hr.view");
  const { t, lang, calendar } = i18n();
  const c = HR.getCase(params.id);
  if (!c) notFound();
  const emp = getUser(c.userId);
  const ticket = getTicket(c.ticketId);
  const gate = HR.gateStatus(c);
  const licenses = query<{ id: string; label: string }[]>("licenses.activeAssignments", c.userId);
  const custody = query<number>("assets.openCustodyCount", c.userId);
  const events = HR.hrEvents().filter((e) => e.caseId === c.id);
  const back = `/hr/${c.id}`;

  async function doException(fd: FormData) {
    "use server";
    await run(back, (u) => HR.approveException(u, params.id, str(fd, "reason")), lang === "ar" ? "تم اعتماد الاستثناء وإشعار الموارد البشرية" : "Exception approved and HR notified");
  }
  async function doEvaluate() {
    "use server";
    await run(back, (u) => {
      if (!hasRole(u, "manager", "admin")) throw new ForbiddenError();
      HR.evaluateGate(params.id, u.id);
    }, lang === "ar" ? "تم تقييم بوابة الإكمال" : "Completion gate evaluated");
  }

  return (
    <div className="space-y-4">
      <PageHeader code="11" title={`${c.id} · ${c.type === "onboarding" ? t("تجهيز موظف", "Onboarding") : t("إنهاء خدمة", "Offboarding")} · ${emp ? (lang === "ar" ? emp.nameAr : emp.nameEn) : c.userId}`}
        subtitle={`${t("حدث", "Event")} ${c.eventId}`}
        actions={<Link className="btn-secondary btn-sm" href={`/tickets/${c.ticketId}`}>{t("فتح الطلب", "Open request")} {c.ticketId}</Link>} />
      {c.status === "completed" ? (
        <Notice tone="ok">{t("اكتملت الحالة وتم إشعار الموارد البشرية", "Case completed and HR notified")} · {fmtDate(c.hrNotifiedAt, lang, calendar)} · {c.result?.outcome}</Notice>
      ) : (
        <Notice tone="warn">{t("معلقة حتى تكتمل جميع المهام أو يُعتمد استثناء", "Pending until all tasks complete or an exception is approved")}: {gate.reasons.join(" • ") || "—"}</Notice>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={<>{t("المهام والاعتماديات", "Tasks & dependencies")}<Req ids="BR-11-02 · BR-11-03" /></>}>
            {gate.tasks.length ? (
              <table className="table">
                <thead><tr><th>{t("المهمة", "Task")}</th><th>{t("الحالة", "Status")}</th><th>{t("تعتمد على", "Depends on")}</th><th>{t("المسند إليه", "Assignee")}</th><th>{t("الجهد", "Effort")}</th><th>{t("ملاحظات", "Notes")}</th></tr></thead>
                <tbody>{gate.tasks.map((k) => (
                  <tr key={k.id}>
                    <td><Link className="link" href={`/tasks/${k.id}`}>{k.id}</Link> · {lang === "ar" ? k.description ?? k.title : k.title}</td>
                    <td><Badge>{label(k.status, lang)}</Badge></td>
                    <td className="text-xs">{k.dependsOn.map((d) => gate.tasks.find((x) => x.id === d)?.key ?? d).join(", ") || "—"}</td>
                    <td>{userName(k.assigneeId, lang)}</td>
                    <td>{fmtMinutes(taskEffort(k.id), lang)}</td>
                    <td className="text-xs">
                      {k.meta?.inventory && <div>{t("المخزون", "Stock")} {k.meta.inventory.deviceType}: {k.meta.inventory.available ?? "n/a"}</div>}
                      {k.meta?.licenseBundle && <div>{k.meta.licenseBundle.join(", ")}</div>}
                      {k.meta?.revokeOnStart && <div>{t("ألغيت", "Revoked")}: {k.meta.revokedAt ? k.meta.revokedCount ?? "n/a" : "—"}</div>}
                      {k.meta?.wipeApprovalRequired && <div>{k.meta.wipeApproval ? `${t("مسح معتمد", "Wipe approved")} · ${userName(k.meta.wipeApproval.approverId, lang)}` : t("بانتظار موافقة المسح", "Wipe approval pending")}</div>}
                      {k.meta?.cancelReason && <div>{k.meta.cancelReason}</div>}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty>{t("لا توجد مهام", "No tasks")}</Empty>}
          </Card>
          <Card title={t("أحداث الموارد البشرية المرتبطة", "Related HR events")}>
            <table className="table"><tbody>{events.map((e) => (
              <tr key={e.id}><td>{e.id}</td><td className="font-mono text-xs">{e.eventId}</td><td>{e.type}</td><td><Badge tone={e.status === "processed" ? "approved" : "pending"}>{e.status}</Badge></td><td>{fmtDate(e.receivedAt, lang, calendar)}</td></tr>
            ))}</tbody></table>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title={t("الموظف", "Employee")}>
            <KV items={[
              [t("الرقم الوظيفي", "Employee no."), emp?.employeeNo],
              [t("الإدارة", "Department"), emp ? (lang === "ar" ? getDept(emp.departmentId)?.nameAr : getDept(emp.departmentId)?.nameEn) : "—"],
              [t("الوظيفة", "Job"), emp?.jobTitle],
              [t("حالة الحساب", "Account status"), <Badge key="s" tone={emp?.status === "active" ? "active" : "inactive"}>{emp?.status ?? "—"}</Badge>],
              [t("ملف التجهيز", "Provisioning profile"), c.profile ?? "—"],
              [t("الجهاز", "Device"), c.deviceType ?? "—"],
              [t("حالة الطلب", "Request status"), ticket ? label(ticket.status, lang) : "—"],
            ]} />
          </Card>
          <Card title={<>{t("الوصول والعهد الحالية", "Current access & custody")}<Req ids="BR-11-03" /></>}>
            <KV items={[
              [t("تراخيص نشطة", "Active licenses"), hasProvider("licenses.activeAssignments") ? (licenses?.length ? licenses.map((l) => l.label).join(", ") : "0") : t("وحدة التراخيص غير متاحة", "licenses module n/a")],
              [t("عهد مفتوحة", "Open custody items"), hasProvider("assets.openCustodyCount") ? String(custody ?? 0) : t("وحدة الأصول غير متاحة", "assets module n/a")],
            ]} />
          </Card>
          <Card title={<>{t("بوابة الإكمال", "Completion gate")}<Req ids="BR-11-04" /></>}>
            {c.exception && <Notice tone="warn">{t("استثناء معتمد", "Approved exception")}: {c.exception.reason} · {userName(c.exception.byId, lang)} · {fmtDate(c.exception.at, lang, calendar)}</Notice>}
            {c.result && <KV items={[[t("النتيجة", "Outcome"), c.result.outcome], [t("مهام مكتملة", "Tasks done"), c.result.tasksDone], [t("مهام ملغاة", "Tasks cancelled"), c.result.tasksCancelled], [t("عهد مفتوحة", "Open custody"), c.result.openCustody]]} />}
            {c.status === "open" && (
              <div className="space-y-3">
                {hasRole(user, "manager", "admin") && <form action={doEvaluate}><button className="btn-secondary btn-sm w-full">{t("إعادة تقييم البوابة", "Re-evaluate gate")}</button></form>}
                {hasRole(user, "manager", "admin") && (
                  <form action={doException} className="space-y-2">
                    <textarea name="reason" rows={2} className="input" placeholder={t("سبب الاستثناء (مثل جهاز مفقود)", "Exception reason (e.g. device lost)")} required />
                    <button className="btn-danger btn-sm w-full">{t("اعتماد استثناء وإغلاق", "Approve exception & close")}</button>
                  </form>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

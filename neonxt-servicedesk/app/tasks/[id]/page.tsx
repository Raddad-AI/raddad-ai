import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { assignTask, cancelTask, canWorkTask, toggleChecklist } from "@/lib/modules/tasks";
import * as IT from "@/lib/modules/itasks";
import { approveWipe, caseForTicket, getCase } from "@/lib/modules/hr";
import { getTicket } from "@/lib/modules/tickets";
import { getTeam, getUser, userName } from "@/lib/directory";
import { can, hasRole } from "@/lib/rbac";
import { query } from "@/lib/registry";
import { audit } from "@/lib/audit";
import { fmtDate, fmtMinutes, label } from "@/lib/i18n";
import { PageHeader, Card, Badge, KV, Notice, Req, Empty } from "@/components/ui";

export default async function TaskDetail({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const task = IT.getTask(params.id);
  if (!task) notFound();
  if (!IT.canViewTask(user, task)) {
    audit(user.id, "task.view", "task", task.id, { result: "denied" });
    return <Notice tone="error">{t("ليس لديك صلاحية على هذه المهمة. تم تسجيل المحاولة.", "You are not authorized to view this task. The attempt was logged.")}</Notice>;
  }
  const back = `/tasks/${task.id}`;
  const canWork = canWorkTask(user, task);
  const open = !["Done", "Cancelled"].includes(task.status);
  const ticket = task.ticketId ? getTicket(task.ticketId) : undefined;
  const hrCase = getCase(task.meta?.hrCaseId) ?? caseForTicket(task.ticketId);
  const deps = task.dependsOn.map((d) => IT.getTask(d)).filter(Boolean) as NonNullable<ReturnType<typeof IT.getTask>>[];
  const dependents = IT.projectChildren(task.id).concat(IT.internalTasks().filter((x) => x.dependsOn.includes(task.id)));
  const allTasksDependents = Array.from(new Map(dependents.map((d) => [d.id, d])).values());
  const logs = IT.worklogs().filter((w) => w.taskId === task.id);
  const team = getTeam(task.teamId);
  const assignees = IT.workers().filter((w) => !task.teamId || team?.memberIds.includes(w.id) || team?.managerId === w.id);
  const parent = task.parentTaskId ? IT.getTask(task.parentTaskId) : undefined;
  const custodyOpen = task.meta?.custodyGate && hrCase ? query<number>("assets.openCustodyCount", hrCase.userId) : undefined;

  async function doStart() {
    "use server";
    await run(back, (u) => IT.startWorkTask(u, params.id), lang === "ar" ? "تم بدء المهمة" : "Task started");
  }
  async function doToggle(fd: FormData) {
    "use server";
    await run(back, (u) => toggleChecklist(u, params.id, num(fd, "i"), str(fd, "done") === "1"));
  }
  async function doComplete(fd: FormData) {
    "use server";
    await run(back, (u) => IT.completeWorkTask(u, params.id, str(fd, "evidence")), lang === "ar" ? "تم إكمال المهمة" : "Task completed");
  }
  async function doAssign(fd: FormData) {
    "use server";
    await run(back, (u) => assignTask(u, params.id, str(fd, "assigneeId")), lang === "ar" ? "تم الإسناد" : "Assigned");
  }
  async function doCancel(fd: FormData) {
    "use server";
    await run(back, (u) => cancelTask(u, params.id, str(fd, "reason")), lang === "ar" ? "تم الإلغاء" : "Cancelled");
  }
  async function doLog(fd: FormData) {
    "use server";
    await run(back, (u) => IT.logWork(u, { taskId: params.id, minutes: num(fd, "minutes"), startedAt: str(fd, "startedAt") || undefined, note: str(fd, "note"), evidence: str(fd, "evidence") }), lang === "ar" ? "تم تسجيل الجهد" : "Effort logged");
  }
  async function doAppointment(fd: FormData) {
    "use server";
    await run(back, (u) => IT.setAppointment(u, params.id, str(fd, "at")), lang === "ar" ? "تم حفظ الموعد" : "Appointment saved");
  }
  async function doWipe(fd: FormData) {
    "use server";
    await run(back, (u) => approveWipe(u, params.id, str(fd, "reason")), lang === "ar" ? "تم اعتماد المسح" : "Wipe approved");
  }

  return (
    <div className="space-y-4">
      <PageHeader code="12" title={`${task.id} · ${lang === "ar" ? task.description ?? task.title : task.title}`}
        subtitle={`${task.kind}${task.cycleKey ? ` · ${task.cycleKey}` : ""}`}
        actions={<>
          {ticket && <Link className="btn-secondary btn-sm" href={`/tickets/${ticket.id}`}>{t("الطلب الأصلي", "Parent request")} {ticket.id}</Link>}
          {hrCase && can(user, "hr.view") && <Link className="btn-secondary btn-sm" href={`/hr/${hrCase.id}`}>{t("حالة الموارد البشرية", "HR case")} {hrCase.id}</Link>}
          <Link className="btn-secondary btn-sm" href="/tasks">{t("كل المهام", "All tasks")}</Link>
        </>} />
      {task.status === "Blocked" && <Notice tone="warn">{t("المهمة محجوبة حتى تكتمل المهام السابقة.", "This task is blocked until its dependencies are complete.")}</Notice>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={<>{t("تفاصيل المهمة", "Task details")}<Req ids="BR-12-02" /></>}>
            <KV items={[
              [t("الحالة", "Status"), <Badge key="s">{label(task.status, lang)}</Badge>],
              [t("الفريق", "Team"), team ? (lang === "ar" ? team.nameAr : team.nameEn) : "—"],
              [t("المسند إليه", "Assignee"), userName(task.assigneeId, lang)],
              [t("الاستحقاق", "Due"), fmtDate(task.dueAt, lang, calendar)],
              [t("الموعد", "Appointment"), fmtDate(task.meta?.appointmentAt, lang, calendar)],
              [t("الجهد الفعلي", "Actual effort"), fmtMinutes(IT.taskEffort(task.id), lang)],
              [t("الدليل", "Evidence"), task.evidence ?? (task.evidenceRequired ? t("إلزامي – لم يُرفق", "Required – missing") : "—")],
              [t("المشروع", "Project"), parent ? <Link key="p" className="link" href={`/tasks/${parent.id}`}>{parent.title}</Link> : "—"],
              [t("أنشئت", "Created"), `${fmtDate(task.createdAt, lang, calendar)} · ${userName(task.createdById, lang)}`],
              [t("اكتملت", "Completed"), fmtDate(task.completedAt, lang, calendar)],
            ]} />
            {task.meta?.cancelReason && <p className="mt-2 text-sm text-slate-500">{t("سبب الإلغاء", "Cancel reason")}: {task.meta.cancelReason}</p>}
          </Card>

          {task.kind === "project" && (
            <Card title={<>{t("مهام المشروع", "Project tasks")} · {IT.projectProgress(task.id)}%<Req ids="BR-12-01" /></>}>
              <div className="mb-3 h-2 rounded bg-slate-100"><div className="h-2 rounded bg-brand-500" style={{ width: `${IT.projectProgress(task.id)}%` }} /></div>
              <KV items={[[t("المالك", "Owner"), userName(task.meta?.ownerId, lang)], [t("من", "From"), task.meta?.startDate], [t("إلى", "To"), task.meta?.endDate]]} />
            </Card>
          )}

          <Card title={t("قائمة التحقق", "Checklist")}>
            {task.checklist.length ? (
              <ul className="space-y-1">
                {task.checklist.map((c, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm">
                    <form action={doToggle}>
                      <input type="hidden" name="i" value={i} />
                      <input type="hidden" name="done" value={c.done ? "0" : "1"} />
                      <button disabled={!canWork || !open} className={`h-5 w-5 rounded border text-xs ${c.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300"}`}>{c.done ? "✓" : ""}</button>
                    </form>
                    <span className={c.done ? "text-slate-400 line-through" : ""}>{c.text}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>{t("لا توجد بنود", "No checklist items")}</Empty>}
          </Card>

          <Card title={t("الاعتماديات", "Dependencies")}>
            {deps.length || allTasksDependents.length ? (
              <table className="table">
                <tbody>
                  {deps.map((d) => <tr key={d.id}><td>{t("تعتمد على", "Depends on")}</td><td><Link className="link" href={`/tasks/${d.id}`}>{d.id}</Link> {d.title}</td><td><Badge>{label(d.status, lang)}</Badge></td></tr>)}
                  {allTasksDependents.map((d) => <tr key={d.id}><td>{d.parentTaskId === task.id ? t("مهمة فرعية", "Child task") : t("تعتمد عليها", "Dependent")}</td><td><Link className="link" href={`/tasks/${d.id}`}>{d.id}</Link> {d.title}</td><td><Badge>{label(d.status, lang)}</Badge></td></tr>)}
                </tbody>
              </table>
            ) : <Empty>{t("لا توجد اعتماديات", "No dependencies")}</Empty>}
          </Card>

          {(task.meta?.inventory || task.meta?.revokeOnStart || task.meta?.wipeApprovalRequired || task.meta?.custodyGate || task.meta?.licenseBundle) && (
            <Card title={<>{t("ضوابط دورة حياة الموظف", "Employee lifecycle controls")}<Req ids="BR-11-02 · BR-11-03" /></>}>
              <div className="space-y-2 text-sm">
                {task.meta?.licenseBundle && <p>{t("حزمة التراخيص", "License bundle")}: <b>{task.meta.licenseBundle.join(", ")}</b></p>}
                {task.meta?.inventory && (
                  <p>{t("فحص المخزون", "Inventory check")} ({task.meta.inventory.deviceType}): <b>{task.meta.inventory.available ?? t("غير متاح (وحدة الأصول غير مفعّلة)", "n/a (assets module not available)")}</b> · {fmtDate(task.meta.inventory.checkedAt, lang, calendar)}</p>
                )}
                {task.meta?.revokeOnStart && <p>{t("إلغاء التراخيص عند البدء", "Licenses revoked on start")}: <b>{task.meta.revokedAt ? `${task.meta.revokedCount ?? "—"} · ${fmtDate(task.meta.revokedAt, lang, calendar)}` : t("لم يبدأ", "not started")}</b></p>}
                {task.meta?.custodyGate && <p>{t("عهد مفتوحة", "Open custody items")}: <b>{custodyOpen ?? "—"}</b></p>}
                {task.meta?.wipeApprovalRequired && (task.meta.wipeApproval ? (
                  <Notice tone="ok">{t("تم اعتماد المسح", "Wipe approved")}: {userName(task.meta.wipeApproval.approverId, lang)} · {task.meta.wipeApproval.reason} · {fmtDate(task.meta.wipeApproval.at, lang, calendar)}</Notice>
                ) : (
                  <>
                    <Notice tone="warn">{t("مسح الجهاز يتطلب موافقة منفصلة من مدير غير المنفذ قبل الإكمال.", "Device wipe needs a separate approval by a manager other than the executor before completion.")}</Notice>
                    {hasRole(user, "manager", "admin") && open && (
                      <form action={doWipe} className="flex gap-2">
                        <input name="reason" className="input" placeholder={t("سبب الموافقة", "Approval reason")} required />
                        <button className="btn-primary btn-sm">{t("اعتماد المسح", "Approve wipe")}</button>
                      </form>
                    )}
                  </>
                ))}
              </div>
            </Card>
          )}

          <Card title={<>{t("سجل الجهد الفعلي", "Actual effort log")}<Req ids="BR-12-02 · BR-12-03" /></>}>
            {logs.length ? (
              <table className="table">
                <thead><tr><th>{t("المختص", "Specialist")}</th><th>{t("البدء", "Start")}</th><th>{t("المدة", "Duration")}</th><th>{t("الوصف", "Note")}</th><th>{t("الدليل", "Evidence")}</th></tr></thead>
                <tbody>{logs.map((w) => <tr key={w.id}><td>{userName(w.userId, lang)}</td><td>{fmtDate(w.startedAt, lang, calendar)}</td><td>{fmtMinutes(w.minutes, lang)}</td><td>{w.note}</td><td>{w.evidence ?? "—"}</td></tr>)}</tbody>
              </table>
            ) : <Empty>{t("لا يوجد جهد مسجل", "No effort recorded")}</Empty>}
            {canWork && can(user, "worklog.create") && task.status !== "Cancelled" && (
              <form action={doLog} className="mt-3 grid gap-2 sm:grid-cols-5">
                <input name="minutes" type="number" min={1} max={720} className="input" placeholder={t("دقائق", "Minutes")} required />
                <input name="startedAt" type="datetime-local" className="input" title={t("وقت البدء", "Start time")} />
                <input name="note" className="input sm:col-span-2" placeholder={t("العمل المنجز", "Work done")} required />
                <input name="evidence" className="input" placeholder={t("دليل التنفيذ", "Execution evidence")} />
                <button className="btn-secondary btn-sm sm:col-span-5">{t("تسجيل الجهد", "Log effort")}</button>
              </form>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {canWork && open && (
            <Card title={t("الإجراءات", "Actions")}>
              <div className="space-y-3">
                {task.status === "Open" && <form action={doStart}><button className="btn-primary w-full">{t("بدء التنفيذ", "Start work")}</button></form>}
                {task.status !== "Blocked" && (
                  <form action={doComplete} className="space-y-2">
                    <textarea name="evidence" className="input" rows={2} placeholder={task.evidenceRequired ? t("الدليل (إلزامي)", "Evidence (required)") : t("الدليل (اختياري)", "Evidence (optional)")} defaultValue={task.evidence} />
                    <button className="btn-primary w-full">{t("إكمال المهمة", "Complete task")}</button>
                  </form>
                )}
                <form action={doAppointment} className="space-y-2">
                  <span className="label">{t("تحديد موعد", "Set appointment")}</span>
                  <input name="at" type="datetime-local" className="input" required />
                  <button className="btn-secondary btn-sm w-full">{t("حفظ الموعد", "Save appointment")}</button>
                </form>
              </div>
            </Card>
          )}
          {can(user, "task.assign") && open && (
            <Card title={t("الإسناد", "Assignment")}>
              <form action={doAssign} className="space-y-2">
                <select name="assigneeId" className="input" defaultValue={task.assigneeId}>
                  {assignees.map((a) => <option key={a.id} value={a.id}>{lang === "ar" ? a.nameAr : a.nameEn}</option>)}
                </select>
                <button className="btn-secondary btn-sm w-full">{t("إسناد", "Assign")}</button>
              </form>
            </Card>
          )}
          {hasRole(user, "manager", "admin") && open && (
            <Card title={t("إلغاء المهمة", "Cancel task")}>
              <form action={doCancel} className="space-y-2">
                <input name="reason" className="input" placeholder={t("السبب", "Reason")} required />
                <button className="btn-danger btn-sm w-full">{t("إلغاء", "Cancel")}</button>
              </form>
            </Card>
          )}
          {ticket && (
            <Card title={t("الطلب الأصلي", "Parent request")}>
              <KV items={[[t("الرقم", "ID"), <Link key="l" className="link" href={`/tickets/${ticket.id}`}>{ticket.id}</Link>], [t("الحالة", "Status"), <Badge key="b">{label(ticket.status, lang)}</Badge>], [t("الجهد الإجمالي", "Total effort"), fmtMinutes(IT.ticketEffort(ticket.id), lang)], [t("المستفيد", "Beneficiary"), getUser(ticket.beneficiaryId) ? userName(ticket.beneficiaryId, lang) : "—"]]} />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

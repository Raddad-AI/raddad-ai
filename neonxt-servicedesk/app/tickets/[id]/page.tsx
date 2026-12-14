import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import * as T from "@/lib/modules/tickets";
import { getVersion } from "@/lib/modules/catalog";
import { find } from "@/lib/db";
import { approvalRuns, decide, type ApprovalRun } from "@/lib/modules/approvals";
import { ticketTasks } from "@/lib/modules/tasks";
import { slaView } from "@/lib/modules/sla";
import { attachmentsOf, saveAttachment } from "@/lib/modules/attachments";
import { getTeam, getUser, userName, getDept, getBranch } from "@/lib/directory";
import { can, isStaff } from "@/lib/rbac";
import { query } from "@/lib/registry";
import { fmtDate, fmtMinutes, label } from "@/lib/i18n";
import { PageHeader, Card, Badge, KV, Notice, Req, Empty } from "@/components/ui";
import { LEVELS, PRIORITIES, TERMINAL_STATUSES, type TicketStatus } from "@/lib/types";
import { audit } from "@/lib/audit";

const STATUS_ACTION: Record<string, [string, string]> = {
  InProgress: ["بدء المعالجة / استئناف", "Start / resume work"], Pending: ["تعليق", "Put on hold"], Resolved: ["حل", "Resolve"],
  Closed: ["إغلاق", "Close"], Rejected: ["رفض", "Reject"], Cancelled: ["إلغاء", "Cancel"],
};

export default function TicketDetail({ params }: { params: { id: string } }) {
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const tk = T.getTicket(params.id);
  if (!tk) notFound();
  if (!T.canView(user, tk)) {
    audit(user.id, "ticket.view", "ticket", tk.id, { result: "denied" });
    return <Notice tone="error">{t("ليس لديك صلاحية على هذه التذكرة. تم تسجيل المحاولة.", "You are not authorized to view this ticket. The attempt was logged.")}</Notice>;
  }
  const ver = tk.templateId ? getVersion(tk.templateId, tk.templateVersion) : undefined;
  const run_ = tk.approvalRunId ? find<ApprovalRun>("approvalRuns", tk.approvalRunId) : approvalRuns().find((r) => r.ticketId === tk.id);
  const tasks = ticketTasks(tk.id);
  const comments = T.visibleComments(user, tk.id);
  const events = T.events().filter((e) => e.ticketId === tk.id);
  const atts = attachmentsOf("ticket", tk.id, user);
  const s = slaView(tk);
  const staff = isStaff(user);
  const canAssign = T.canAssign(user, tk);
  const transitions = T.allowedTransitions(user, tk).filter((x) => x !== "Assigned");
  const team = getTeam(tk.teamId);
  const back = `/tickets/${tk.id}`;
  const isRequester = tk.requesterId === user.id || tk.beneficiaryId === user.id;
  const vendorTickets = (query<any[]>("vendors.ticketsForRecord", tk.id) ?? []) as { id: string; label: string; status: string }[];
  const amApprover = run_ && run_.status === "pending" && run_.stageApprovers.includes(user.id) && !run_.decisions.some((d) => d.stageIndex === run_.stageIndex && (d.onBehalfOfId ?? d.approverId) === user.id);

  // ------------------------------------------------------------ actions
  async function doAssign(fd: FormData) {
    "use server";
    await run(back, (u) => T.assign(u, params.id, str(fd, "assigneeId"), num(fd, "version"), str(fd, "note")), lang === "ar" ? "تم الإسناد" : "Assigned");
  }
  async function doTransition(fd: FormData) {
    "use server";
    await run(back, (u) => T.transition(u, params.id, str(fd, "to") as TicketStatus, { reason: str(fd, "reason"), resolution: str(fd, "resolution"), expectedVersion: num(fd, "version") }), lang === "ar" ? "تم تحديث الحالة" : "Status updated");
  }
  async function doComment(fd: FormData) {
    "use server";
    await run(back, async (u) => {
      const vis = str(fd, "visibility") === "internal" ? "internal" : "public";
      const body = str(fd, "body");
      const files = fd.getAll("files").filter((f) => f instanceof File && f.size > 0) as File[];
      if (body) T.addComment(u, params.id, body, vis);
      for (const f of files) saveAttachment(u, "ticket", params.id, { name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) }, { visibility: vis, recordStatus: T.getTicket(params.id)?.status });
      if (!body && !files.length) T.addComment(u, params.id, "", vis);
    }, lang === "ar" ? "تمت الإضافة" : "Added");
  }
  async function doEscalate(fd: FormData) {
    "use server";
    await run(back, (u) => T.escalate(u, params.id, str(fd, "reason")), lang === "ar" ? "تم التصعيد للمدير مع بقاء المالك" : "Escalated to manager; owner retained");
  }
  async function doPriority(fd: FormData) {
    "use server";
    await run(back, (u) => T.overridePriority(u, params.id, str(fd, "priority") as any, str(fd, "reason"), num(fd, "version")), lang === "ar" ? "تم تعديل الأولوية" : "Priority updated");
  }
  async function doImpact(fd: FormData) {
    "use server";
    await run(back, (u) => T.setImpactUrgency(u, params.id, str(fd, "impact") as any, str(fd, "urgency") as any), lang === "ar" ? "تم التحديث" : "Updated");
  }
  async function doConfirm() {
    "use server";
    await run(back, (u) => T.confirmResolution(u, params.id), lang === "ar" ? "شكرًا، تم إغلاق الطلب" : "Thank you – ticket closed");
  }
  async function doReopen(fd: FormData) {
    "use server";
    await run(back, (u) => T.reopen(u, params.id, str(fd, "reason")), lang === "ar" ? "أعيد فتح الطلب" : "Ticket reopened");
  }
  async function doCancelOwn(fd: FormData) {
    "use server";
    await run(back, (u) => T.transition(u, params.id, "Cancelled", { reason: str(fd, "reason") }), lang === "ar" ? "تم إلغاء الطلب" : "Request cancelled");
  }
  async function doDecide(fd: FormData) {
    "use server";
    await run(back, (u) => decide(u, str(fd, "runId"), str(fd, "decision") as any, str(fd, "reason")), lang === "ar" ? "تم تسجيل القرار" : "Decision recorded");
  }
  async function doNoRule(fd: FormData) {
    "use server";
    await run(back, (u) => T.reviewNoRule(u, params.id, str(fd, "decision") as any, str(fd, "reason")), lang === "ar" ? "تمت المراجعة" : "Reviewed");
  }
  async function doLink(fd: FormData) {
    "use server";
    await run(back, (u) => T.linkRecords(u, params.id, str(fd, "type"), str(fd, "targetId")), lang === "ar" ? "تم الربط" : "Linked");
  }

  const fieldLabel = (k: string) => {
    const f = ver?.fields.find((x) => x.key === k);
    return f ? (lang === "ar" ? f.labelAr : f.labelEn) : k;
  };
  const fmtVal = (k: string, v: any) => {
    const f = ver?.fields.find((x) => x.key === k);
    if (f?.type === "user") return userName(String(v), lang);
    if (typeof v === "boolean") return v ? t("نعم", "Yes") : t("لا", "No");
    if (Array.isArray(v)) return v.join(", ");
    return String(v);
  };
  const teamMembers = team ? Array.from(new Set([team.managerId, ...team.memberIds])).map((id) => getUser(id)!).filter((u) => u && can(u, "ticket.work")) : [];

  return (
    <div>
      <PageHeader code={tk.kind === "incident" ? "06" : tk.kind === "change" ? "08" : "02"} title={`${tk.id} · ${tk.subject}`}
        subtitle={`${lang === "ar" ? tk.serviceNameAr : tk.serviceNameEn} · ${t("الإصدار", "version")} ${tk.templateVersion ?? "-"} · ${t("القناة", "channel")}: ${tk.channel}`}
        actions={<>
          {tk.kind === "incident" && staff && <Link href={`/incidents/${tk.id}`} className="btn-secondary">{t("مساحة الحادث", "Incident workspace")}</Link>}
          {tk.kind === "change" && staff && <Link href={`/changes/${tk.id}`} className="btn-secondary">{t("مساحة التغيير", "Change workspace")}</Link>}
          <Link href={staff ? "/tickets" : "/my-requests"} className="btn-secondary">{t("رجوع", "Back")}</Link>
        </>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={tk.status}>{label(tk.status, lang)}</Badge>
        <Badge>{tk.priority}</Badge>
        <Badge tone={tk.approvalState === "not_required" ? "inactive" : tk.approvalState}>{label(tk.approvalState, lang)}</Badge>
        <Badge tone="slate">{label(tk.kind, lang)}</Badge>
        {tk.escalated && <Badge tone="High">{t("مُصعّد", "Escalated")}</Badge>}
        {tk.tags.map((x) => <Badge key={x} tone="slate">#{x}</Badge>)}
        {tk.pendingReason && tk.status === "Pending" && <span className="text-sm text-amber-700">{t("سبب التعليق", "Hold reason")}: {tk.pendingReason}</span>}
      </div>

      {isRequester && tk.status === "Resolved" && (
        <Card className="mb-4 border-emerald-300" title={<>{t("هل تم حل طلبك؟", "Was your request resolved?")}<Req ids="BR-01-03" /></>}>
          <p className="mb-3 text-sm">{t("الحل", "Resolution")}: <b>{tk.resolution}</b></p>
          <div className="flex flex-wrap items-end gap-3">
            <form action={doConfirm}><button className="btn-primary">{t("نعم، تأكيد الحل وإغلاق الطلب", "Yes, confirm & close")}</button></form>
            <form action={doReopen} className="flex flex-wrap items-end gap-2">
              <input name="reason" required className="input w-72" placeholder={t("سبب طلب إعادة الفتح", "Why should it be reopened?")} />
              <button className="btn-warn">{t("طلب إعادة الفتح", "Request reopen")}</button>
            </form>
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={t("تفاصيل الطلب", "Request details")}>
            <KV items={[
              [t("المستفيد", "Beneficiary"), `${lang === "ar" ? tk.requesterSnapshot.nameAr : tk.requesterSnapshot.nameEn} (${tk.requesterSnapshot.employeeNo})`],
              [t("مقدم الطلب", "Submitted by"), userName(tk.requesterId, lang)],
              [t("الإدارة / الفرع", "Department / branch"), `${lang === "ar" ? getDept(tk.requesterSnapshot.departmentId)?.nameAr : getDept(tk.requesterSnapshot.departmentId)?.nameEn} / ${lang === "ar" ? getBranch(tk.requesterSnapshot.branchId)?.nameAr : getBranch(tk.requesterSnapshot.branchId)?.nameEn}`],
              [t("الفريق", "Team"), lang === "ar" ? team?.nameAr : team?.nameEn],
              [t("المسند إليه", "Assigned to"), userName(tk.assigneeId, lang)],
              [t("الأثر × الاستعجال", "Impact × urgency"), `${label(tk.impact, lang)} × ${label(tk.urgency, lang)}`],
              [t("تاريخ الإنشاء", "Created"), fmtDate(tk.createdAt, lang, calendar)],
              [t("تاريخ الحل", "Resolved"), fmtDate(tk.resolvedAt, lang, calendar)],
              ...(tk.incident ? [[t("وقت الاكتشاف", "Detected"), fmtDate(tk.incident.detectedAt, lang, calendar)], [t("وقت الاستعادة", "Restored"), fmtDate(tk.incident.restoredAt, lang, calendar)]] as [string, string][] : []),
              ...(tk.priorityOverride ? [[t("تعديل الأولوية", "Priority override"), `${tk.priorityOverride.computed} → ${tk.priority}: ${tk.priorityOverride.reason}`]] as [string, string][] : []),
            ]} />
            {tk.description && <p className="mt-4 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm">{tk.description}</p>}
            {Object.keys(tk.formData).length > 0 && (
              <div className="mt-4">
                <div className="label">{t("بيانات النموذج", "Form data")}</div>
                <KV items={Object.entries(tk.formData).map(([k, v]) => [fieldLabel(k), fmtVal(k, v)])} />
              </div>
            )}
          </Card>

          {run_ && (
            <Card title={<>{t("مسار الموافقات", "Approval path")} · {lang === "ar" ? run_.ruleSnapshot.nameAr : run_.ruleSnapshot.nameEn} v{run_.ruleVersion}<Req ids="BR-04-01 · BR-04-02 · BR-04-03" /></>}>
              <ol className="space-y-2">
                {run_.ruleSnapshot.stages.map((st, i) => {
                  const ds = run_.decisions.filter((d) => d.stageIndex === i);
                  const state = ds.some((d) => d.decision === "rejected") ? "rejected" : i < run_.stageIndex || run_.status === "approved" ? "approved" : i === run_.stageIndex && run_.status === "pending" ? "pending" : "inactive";
                  return (
                    <li key={i} className="rounded border border-slate-200 p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{i + 1}. {lang === "ar" ? st.nameAr : st.nameEn} <span className="text-xs text-slate-400">({st.mode})</span></span>
                        <Badge tone={state}>{state === "inactive" ? t("لم تبدأ", "Not started") : label(state, lang)}</Badge>
                      </div>
                      {i === run_.stageIndex && run_.status === "pending" && <div className="mt-1 text-xs text-slate-500">{t("المعتمدون", "Approvers")}: {run_.stageApprovers.map((a) => userName(a, lang)).join("، ") || t("لا يوجد معتمد – مراجعة يدوية", "none – manual review")}</div>}
                      {ds.map((d, j) => <div key={j} className="mt-1 text-xs">{d.decision === "approved" ? "✔" : "✘"} {userName(d.approverId, lang)}{d.onBehalfOfId ? ` (${t("بالنيابة عن", "on behalf of")} ${userName(d.onBehalfOfId, lang)})` : ""} · {fmtDate(d.at, lang, calendar)} {d.reason && `· ${d.reason}`}</div>)}
                    </li>
                  );
                })}
              </ol>
              {amApprover && (
                <form action={doDecide} className="mt-3 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="runId" value={run_.id} />
                  <input name="reason" className="input w-72" placeholder={t("ملاحظة / سبب الرفض (إلزامي عند الرفض)", "Comment / rejection reason (required to reject)")} />
                  <button name="decision" value="approved" className="btn-primary">{t("موافقة", "Approve")}</button>
                  <button name="decision" value="rejected" className="btn-danger">{t("رفض", "Reject")}</button>
                </form>
              )}
            </Card>
          )}
          {tk.approvalState === "no_rule" && canAssign && (
            <Card title={t("لا توجد قاعدة موافقة مطابقة – مراجعة المدير", "No matching approval rule – manager review")}>
              <form action={doNoRule} className="flex flex-wrap items-end gap-2">
                <input name="reason" required className="input w-72" placeholder={t("سبب القرار", "Decision reason")} />
                <button name="decision" value="approve" className="btn-primary">{t("اعتماد يدوي", "Approve manually")}</button>
                <button name="decision" value="reject" className="btn-danger">{t("رفض", "Reject")}</button>
              </form>
            </Card>
          )}

          <Card title={<>{t("المهام", "Tasks")} ({tasks.length})<Req ids="BR-03-03 · flow 06" /></>}>
            {tasks.length ? (
              <table className="table">
                <thead><tr><th>{t("المهمة", "Task")}</th><th>{t("الحالة", "Status")}</th><th>{t("يعتمد على", "Depends on")}</th><th>{t("المسؤول", "Owner")}</th></tr></thead>
                <tbody>{tasks.map((k) => (
                  <tr key={k.id}>
                    <td><Link className="link" href={`/tasks/${k.id}`}>{k.id}</Link> · {lang === "ar" ? k.description ?? k.title : k.title}{k.evidenceRequired && <span className="ms-1 text-[10px] text-amber-600">({t("دليل إلزامي", "evidence required")})</span>}</td>
                    <td><Badge>{k.status}</Badge></td>
                    <td className="text-xs">{k.dependsOn.join(", ") || "—"}</td>
                    <td className="text-xs">{userName(k.assigneeId, lang)}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty>{tk.approvalState === "pending" ? t("تُنشأ مهام التنفيذ بعد اكتمال الموافقات", "Fulfillment tasks are created after approvals complete") : t("لا توجد مهام", "No tasks")}</Empty>}
          </Card>

          <Card title={<>{t("المحادثة", "Conversation")}<Req ids="BR-02-03" /></>}>
            <div className="space-y-3">
              {comments.map((c) => (
                <div key={c.id} className={`rounded-md border p-3 text-sm ${c.visibility === "internal" ? "border-amber-200 bg-amber-50" : "border-slate-200"}`}>
                  <div className="mb-1 flex justify-between text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{userName(c.authorId, lang)} {c.visibility === "internal" && <Badge tone="Pending">{t("ملاحظة داخلية", "Internal note")}</Badge>} {c.source === "email" && <Badge tone="slate">email</Badge>}</span>
                    <span>{fmtDate(c.createdAt, lang, calendar)}</span>
                  </div>
                  <div className="whitespace-pre-wrap">{c.body}</div>
                </div>
              ))}
              {!comments.length && <Empty>{t("لا توجد ردود بعد", "No replies yet")}</Empty>}
            </div>
            {!TERMINAL_STATUSES.includes(tk.status) && (
              <form action={doComment} className="mt-4 space-y-2">
                <textarea name="body" className="input min-h-[80px]" placeholder={t("اكتب ردًا…", "Write a reply…")} />
                <div className="flex flex-wrap items-center gap-3">
                  {staff ? (
                    <select name="visibility" className="input w-56"><option value="public">{t("رد عام (يظهر للمستفيد)", "Public reply (visible to requester)")}</option><option value="internal">{t("ملاحظة داخلية (للفريق فقط)", "Internal note (team only)")}</option></select>
                  ) : <input type="hidden" name="visibility" value="public" />}
                  <input type="file" name="files" multiple className="text-xs" />
                  <button className="btn-primary">{t("إرسال", "Send")}</button>
                </div>
              </form>
            )}
          </Card>

          <Card title={<>{t("المرفقات", "Attachments")}<Req ids="BR-16-02" /></>}>
            {atts.length ? (
              <ul className="space-y-1 text-sm">{atts.map((a) => <li key={a.id}><a className="link" href={`/api/attachments/${a.id}`}>{a.fileName}</a> <span className="text-xs text-slate-400">({Math.ceil(a.size / 1024)} KB · {userName(a.uploadedById, lang)} · {fmtDate(a.uploadedAt, lang, calendar)}{a.visibility === "internal" ? " · internal" : ""})</span></li>)}</ul>
            ) : <Empty>{t("لا توجد مرفقات", "No attachments")}</Empty>}
          </Card>

          <Card title={t("سجل الطلب", "Ticket history")}>
            <ol className="space-y-1 text-xs">
              {events.map((e) => (
                <li key={e.id} className="flex gap-2 border-b border-slate-100 py-1">
                  <span className="w-36 shrink-0 text-slate-400">{fmtDate(e.at, lang, calendar)}</span>
                  <span className="font-semibold">{userName(e.actorId, lang)}</span>
                  <span>{e.type}{e.from || e.to ? `: ${e.from ?? ""} → ${e.to ?? ""}` : ""}</span>
                  {e.note && staff && <span className="text-slate-500">· {e.note}</span>}
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          {s && (
            <Card title={<>{t("مستوى الخدمة", "SLA")}<Req ids="BR-05-01 · BR-05-03" /></>}>
              {[
                [t("الاستجابة", "Response"), tk.sla!.responseElapsedMin, tk.sla!.responseTargetMin, s.responded, s.rpct],
                [tk.kind === "incident" ? t("الاستعادة", "Restoration") : t("الحل", "Resolution"), tk.sla!.resolutionElapsedMin, tk.sla!.resolutionTargetMin, s.stopped, s.pct],
              ].map(([name, el, tg, done, pct]: any) => (
                <div key={name} className="mb-3">
                  <div className="flex justify-between text-xs"><span className="font-semibold">{name}</span><span>{fmtMinutes(el, lang)} / {fmtMinutes(tg, lang)} {done && "✓"}</span></div>
                  <div className="mt-1 h-2 rounded bg-slate-100"><div className={`h-2 rounded ${pct >= 100 ? "bg-red-500" : pct >= 75 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                </div>
              ))}
              <div className="text-xs text-slate-500">{s.paused ? t("العداد متوقف مؤقتًا (معلّق)", "Clock paused (pending)") : ""} {t("لا يُعاد ضبط العداد عند إعادة الإسناد.", "Reassignment never resets the clock.")}</div>
            </Card>
          )}

          {canAssign && !["Resolved", ...TERMINAL_STATUSES].includes(tk.status) && (
            <Card title={<>{t("الإسناد", "Assignment")}<Req ids="BR-02-01 · BR-02-04" /></>}>
              <form action={doAssign} className="space-y-2">
                <input type="hidden" name="version" value={tk.version} />
                <select name="assigneeId" className="input" defaultValue={tk.assigneeId}>
                  {teamMembers.map((m) => <option key={m.id} value={m.id}>{lang === "ar" ? m.nameAr : m.nameEn}</option>)}
                  {!teamMembers.some((m) => m.id === user.id) && <option value={user.id}>{t("نفسي", "Myself")}</option>}
                </select>
                <input name="note" className="input" placeholder={t("ملاحظة (اختياري)", "Note (optional)")} />
                <button className="btn-primary w-full">{t("إسناد", "Assign")}</button>
              </form>
            </Card>
          )}

          {staff && transitions.length > 0 && (
            <Card title={t("تغيير الحالة", "Change status")}>
              <div className="space-y-3">
                {transitions.map((to) => (
                  <form key={to} action={doTransition} className="space-y-1">
                    <input type="hidden" name="to" value={to} />
                    <input type="hidden" name="version" value={tk.version} />
                    {to === "Resolved" && <textarea name="resolution" required className="input" placeholder={t("وصف الحل (إلزامي)", "Resolution (required)")} />}
                    {["Pending", "Rejected", "Cancelled"].includes(to) && <input name="reason" required className="input" placeholder={t("السبب (إلزامي)", "Reason (required)")} />}
                    <button className={to === "Rejected" || to === "Cancelled" ? "btn-danger w-full" : "btn-secondary w-full"}>{lang === "ar" ? STATUS_ACTION[to][0] : STATUS_ACTION[to][1]}</button>
                  </form>
                ))}
              </div>
            </Card>
          )}

          {isRequester && !staff && ["New", "Assigned"].includes(tk.status) && (
            <Card title={t("إلغاء الطلب", "Cancel request")}>
              <form action={doCancelOwn} className="space-y-2">
                <input name="reason" required className="input" placeholder={t("السبب", "Reason")} />
                <button className="btn-danger w-full">{t("إلغاء الطلب", "Cancel request")}</button>
              </form>
            </Card>
          )}

          {staff && tk.assigneeId === user.id && !TERMINAL_STATUSES.includes(tk.status) && (
            <Card title={<>{t("التصعيد للمدير", "Escalate to manager")}<Req ids="BR-02-03" /></>}>
              <form action={doEscalate} className="space-y-2">
                <textarea name="reason" required className="input" placeholder={t("سبب التصعيد (يبقى المالك كما هو)", "Escalation reason (owner is kept)")} />
                <button className="btn-warn w-full">{t("تصعيد", "Escalate")}</button>
              </form>
            </Card>
          )}

          {canAssign && can(user, "ticket.priority.override") && !TERMINAL_STATUSES.includes(tk.status) && (
            <Card title={<>{t("الأولوية", "Priority")}<Req ids="BR-05-02" /></>}>
              <form action={doImpact} className="mb-3 grid grid-cols-2 gap-2">
                <select name="impact" defaultValue={tk.impact} className="input">{LEVELS.map((l) => <option key={l} value={l}>{t("الأثر", "Impact")}: {label(l, lang)}</option>)}</select>
                <select name="urgency" defaultValue={tk.urgency} className="input">{LEVELS.map((l) => <option key={l} value={l}>{t("الاستعجال", "Urgency")}: {label(l, lang)}</option>)}</select>
                <button className="btn-secondary col-span-2">{t("إعادة احتساب الأولوية", "Recalculate priority")}</button>
              </form>
              <form action={doPriority} className="space-y-2">
                <input type="hidden" name="version" value={tk.version} />
                <select name="priority" defaultValue={tk.priority} className="input">{PRIORITIES.map((p) => <option key={p} value={p}>{label(p, lang)}</option>)}</select>
                <input name="reason" required className="input" placeholder={t("سبب موثّق للتعديل", "Documented reason")} />
                <button className="btn-secondary w-full">{t("تعديل الأولوية يدويًا", "Override priority")}</button>
              </form>
            </Card>
          )}

          {staff && (
            <Card title={<>{t("الربط", "Links")}<Req ids="BR-06-03" /></>}>
              <ul className="mb-2 space-y-1 text-sm">
                {tk.links.map((l) => <li key={l.type + l.id}><Badge tone="slate">{l.type}</Badge> <a className="link" href={l.type === "kb" ? `/kb/${l.id}` : l.type === "problem" ? `/problems/${l.id}` : l.type === "asset" ? `/assets/${l.id}` : `/tickets/${l.id}`}>{l.id}</a></li>)}
                {vendorTickets.map((v) => <li key={v.id}><Badge tone="slate">vendor</Badge> {v.label} · {v.status}</li>)}
              </ul>
              {!TERMINAL_STATUSES.includes(tk.status) && (
                <form action={doLink} className="flex gap-1">
                  <select name="type" className="input w-28"><option value="problem">problem</option><option value="change">change</option><option value="incident">incident</option><option value="kb">kb</option><option value="asset">asset</option></select>
                  <input name="targetId" required className="input" placeholder="PRB-00001" />
                  <button className="btn-secondary btn-sm">+</button>
                </form>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

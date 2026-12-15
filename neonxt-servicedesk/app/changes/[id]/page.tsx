import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import * as T from "@/lib/modules/tickets";
import * as C from "@/lib/modules/changes";
import { find } from "@/lib/db";
import type { ApprovalRun } from "@/lib/modules/approvals";
import { ticketTasks } from "@/lib/modules/tasks";
import { affectedServicesOfTicket, cis, getCi } from "@/lib/modules/cmdb";
import { can } from "@/lib/rbac";
import { userName } from "@/lib/directory";
import { fmtDate, label } from "@/lib/i18n";
import { PageHeader, Card, Badge, KV, Notice, Req, Empty } from "@/components/ui";

const STAGES = ["Submitted", "ManagerReview", "Approval", "Scheduled", "Executing", "Testing", "Completed", "RolledBack", "Rejected"];

export default async function ChangeWorkspace({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const tk = T.getTicket(params.id);
  if (!tk || tk.kind !== "change" || !tk.change) notFound();
  if (!T.canView(user, tk)) return <Notice tone="error">{t("ليس لديك صلاحية", "Not authorized")}</Notice>;
  const c = tk.change;
  const back = `/changes/${tk.id}`;
  const type = C.getChangeType(c.ruleId);
  const body = c.ruleId ? C.typeVersion(c.ruleId, c.ruleVersion)?.body : undefined;
  const run_ = tk.approvalRunId ? find<ApprovalRun>("approvalRuns", tk.approvalRunId) : undefined;
  const exec = can(user, "change.execute") && T.canWork(user, tk);
  const reviewer = can(user, "change.review") && T.canAssign(user, tk);
  const gaps = C.closureGaps(tk);
  const impact = affectedServicesOfTicket(tk);
  const candidates = C.changeTypes().filter((x) => x.status === "published" && x.templateKey === (tk as any).templateKey);
  const ok = lang === "ar" ? "تم" : "Done";
  async function review(fd: FormData) { "use server"; await run(back, (u) => C.managerReview(u, params.id, str(fd, "decision") === "reject" ? "reject" : "assign", { typeId: str(fd, "typeId"), reason: str(fd, "reason") }), ok); }
  async function resched(fd: FormData) { "use server"; await run(back, (u) => C.reschedule(u, params.id, str(fd, "windowStart"), str(fd, "windowEnd")), ok); }
  async function start() { "use server"; await run(back, (u) => C.startExecution(u, params.id), ok); }
  async function execution(fd: FormData) { "use server"; await run(back, (u) => C.recordExecution(u, params.id, str(fd, "result")), ok); }
  async function test(fd: FormData) { "use server"; await run(back, (u) => C.recordTest(u, params.id, { passed: str(fd, "passed") === "yes", evidence: str(fd, "evidence"), failureReason: str(fd, "failureReason") }), ok); }
  async function rollback(fd: FormData) { "use server"; await run(back, (u) => C.recordRollback(u, params.id, str(fd, "notes")), ok); }
  async function pir(fd: FormData) { "use server"; await run(back, (u) => C.recordPir(u, params.id, str(fd, "notes")), ok); }
  async function setCis(fd: FormData) { "use server"; await run(back, (u) => C.setChangeCis(u, params.id, fd.getAll("ciIds").map(String)), ok); }
  return (
    <div>
      <PageHeader code="08" title={`${tk.id} · ${tk.subject}`} subtitle={`${label(tk.status, lang)} · ${userName(tk.requesterId, lang)} → ${userName(tk.assigneeId, lang)}`}
        actions={<Link href={`/tickets/${tk.id}`} className="btn-secondary">{t("تفاصيل التذكرة (إسناد/حل/إغلاق)", "Ticket detail (assign/resolve/close)")}</Link>} />
      <div className="mb-4 flex flex-wrap gap-1 text-xs">{STAGES.map((s) => <span key={s} className={`rounded px-2 py-1 ${s === c.stage ? "bg-brand-600 font-bold text-white" : "bg-slate-100 text-slate-500"}`}>{s}</span>)}<Req ids="Flow 16" /></div>
      {c.stage === "ManagerReview" && <Notice tone="error">{(c as any).conflictRuleIds ? t("تعارض غير محسوم بين القواعد: ", "Unresolved rule conflict: ") + (c as any).conflictRuleIds.join(", ") : t("لم تطابق أي قاعدة نشطة. التنفيذ متوقف حتى مراجعة المدير.", "No active rule matched. Execution is stopped until manager review.")}</Notice>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={<>{t("المسار المطبق", "Applied path")}<Req ids="BR-08-02 · BR-08-03" /></>}>
            <KV items={[
              [t("القاعدة", "Rule"), type ? <Link className="link" href={`/changes/rules/${type.id}`}>{type.key} v{c.ruleVersion}</Link> : "—"],
              [t("التصنيف", "Classification"), c.classification], [t("المخاطر", "Risk"), c.risk], [t("البيئة", "Environment"), c.environment],
              [t("نافذة التنفيذ", "Execution window"), c.windowStart ? `${fmtDate(c.windowStart, lang, calendar)} → ${fmtDate(c.windowEnd, lang, calendar)}` : "—"],
              [t("الموافقة", "Approval"), <Badge key="a" tone={tk.approvalState}>{label(tk.approvalState, lang)}</Badge>],
              [t("خطة التراجع", "Rollback plan"), c.rollbackPlan], [t("نتيجة التنفيذ", "Execution result"), c.executionResult],
              [t("نتيجة الاختبار", "Test result"), c.testResult], [t("الدليل", "Evidence"), c.evidence], [t("سبب الفشل", "Failure reason"), c.failureReason], [t("المراجعة بعد التنفيذ", "PIR"), c.pirNotes],
            ]} />
            {run_ && <div className="mt-3 text-sm">{run_.ruleSnapshot.stages.map((s, i) => <div key={i}>{i + 1}. {lang === "ar" ? s.nameAr : s.nameEn} {i < run_.stageIndex || run_.status === "approved" ? <Badge tone="approved">✓</Badge> : i === run_.stageIndex && run_.status === "pending" ? <Badge tone="pending">{run_.stageApprovers.map((a) => userName(a, lang)).join("، ")}</Badge> : null}</div>)}</div>}
          </Card>
          <Card title={t("التنفيذ والاختبار والإغلاق", "Execution, testing & closure")}>
            {!exec ? <Empty>{t("الإجراءات متاحة لمالك التغيير أو مدير الفريق", "Actions are available to the change owner or team manager")}</Empty> : (
              <div className="space-y-3">
                {c.stage === "Scheduled" && <form action={start}><button className="btn-primary">{t("بدء التنفيذ (ضمن النافذة)", "Start execution (within window)")}</button></form>}
                {c.stage === "Executing" && <form action={execution} className="flex gap-2"><input name="result" className="input" placeholder={t("نتيجة التنفيذ", "Execution result")} required /><button className="btn-primary">{t("تسجيل", "Record")}</button></form>}
                {c.stage === "Testing" && c.testResult !== "failed" && (
                  <form action={test} className="grid gap-2 sm:grid-cols-2">
                    <select name="passed" className="input"><option value="yes">{t("نجح الاختبار", "Test passed")}</option><option value="no">{t("فشل الاختبار", "Test failed")}</option></select>
                    <input name="evidence" className="input" placeholder={t("الدليل", "Evidence")} />
                    <input name="failureReason" className="input sm:col-span-2" placeholder={t("سبب الفشل (عند الفشل)", "Failure reason (if failed)")} />
                    <button className="btn-primary">{t("تسجيل نتيجة الاختبار", "Record test result")}</button>
                  </form>)}
                {c.testResult === "failed" && c.stage === "Testing" && <form action={rollback} className="flex gap-2"><input name="notes" className="input" placeholder={t("ما تم في التراجع", "Rollback performed")} required /><button className="btn-danger">{t("تسجيل التراجع", "Record rollback")}</button></form>}
                {["Completed", "RolledBack"].includes(c.stage) && !c.pirNotes && <form action={pir} className="flex gap-2"><input name="notes" className="input" placeholder={t("المراجعة بعد التنفيذ", "Post-implementation review")} required /><button className="btn-secondary">{t("حفظ", "Save")}</button></form>}
                {["Approval", "Scheduled", "ManagerReview"].includes(c.stage) && (
                  <form action={resched} className="flex flex-wrap gap-2"><input type="datetime-local" name="windowStart" className="input w-auto" required /><input type="datetime-local" name="windowEnd" className="input w-auto" required /><button className="btn-secondary btn-sm">{t("تعديل النافذة", "Reschedule")}</button></form>)}
              </div>)}
            {gaps.length > 0 && <div className="mt-3 text-xs text-amber-700"><b>{t("متطلبات الإغلاق الناقصة", "Missing closure requirements")}:</b> {gaps.map((g) => (lang === "ar" ? g.ar : g.en)).join(" • ")}</div>}
          </Card>
          <Card title={t("المهام", "Tasks")}>
            {!ticketTasks(tk.id).length ? <Empty>{t("تُنشأ المهام بعد الموافقة", "Tasks are created after approval")}</Empty> : <ul className="text-sm">{ticketTasks(tk.id).map((k) => <li key={k.id}><Link className="link" href={`/tasks/${k.id}`}>{k.id}</Link> · {k.title} <Badge>{label(k.status, lang)}</Badge></li>)}</ul>}
          </Card>
        </div>
        <div className="space-y-4">
          {reviewer && c.stage === "ManagerReview" && (
            <Card title={t("مراجعة المدير", "Manager review")}>
              <form action={review} className="space-y-2">
                <select name="typeId" className="input"><option value="">{t("اختر قاعدة منشورة…", "Select a published rule…")}</option>{candidates.map((x) => <option key={x.id} value={x.id}>{x.key} v{x.currentVersion}</option>)}</select>
                <input name="reason" className="input" placeholder={t("السبب", "Reason")} required />
                <div className="flex gap-2"><button name="decision" value="assign" className="btn-primary btn-sm">{t("تطبيق القاعدة", "Apply rule")}</button><button name="decision" value="reject" className="btn-danger btn-sm">{t("رفض", "Reject")}</button></div>
              </form>
            </Card>)}
          <Card title={<>{t("الأثر على الخدمات", "Service impact")}<Req ids="BR-10-02" /></>}>
            <div className="mb-2 flex flex-wrap gap-1">{(c.affectedCiIds ?? []).map((id) => <Link key={id} href={`/cmdb/${id}`} className="rounded bg-slate-100 px-2 text-xs">{getCi(id)?.name}</Link>)}</div>
            <ul className="text-sm">{impact.services.map((s) => <li key={s.ci.id}>{s.ci.name} {s.unknown && <Badge tone="Pending">{t("غير معروف", "Unknown")}</Badge>}</li>)}{!impact.services.length && <li className="text-slate-500">—</li>}</ul>
            {can(user, "change.request") && <form action={setCis} className="mt-2 flex gap-1"><select name="ciIds" multiple className="input min-h-[90px]" defaultValue={c.affectedCiIds}>{cis().map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><button className="btn-secondary btn-sm self-end">{t("حفظ", "Save")}</button></form>}
          </Card>
          <Card title={t("بيانات النموذج", "Form data")}><KV items={Object.entries(tk.formData).map(([k, v]) => [k, String(v)] as [string, string])} /></Card>
          {body && <Card title={t("متطلبات الإغلاق للقاعدة", "Rule closure requirements")}><ul className="text-xs">
            {body.closure.requireExecutionResult && <li>• {t("نتيجة التنفيذ", "Execution result")}</li>}{body.closure.requireTestResult && <li>• {t("نتيجة الاختبار", "Test result")}</li>}
            {body.closure.requireEvidence && <li>• {t("الدليل", "Evidence")}</li>}<li>• PIR: {body.closure.pirRisk.join(", ")} / rollback</li></ul></Card>}
        </div>
      </div>
    </div>
  );
}

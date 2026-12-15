import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import * as IT from "@/lib/modules/itasks";
import { can } from "@/lib/rbac";
import { teams, userName, getTeam } from "@/lib/directory";
import { fmtDate, fmtMinutes, label } from "@/lib/i18n";
import { PageHeader, Card, Badge, Tabs, Empty, Req, Field, Stat } from "@/components/ui";
import type { Task } from "@/lib/types";

type SP = { tab?: string; edit?: string; from?: string; to?: string; teamId?: string; userId?: string; recordType?: string };
const RECORD_TYPES = ["ticket", "task", "project", "meeting", "other"];

export default async function TasksPage({ searchParams }: { searchParams: SP }) {
  await syncDb();
  const user = requireUser();
  if (!can(user, "task.work") && !can(user, "itask.manage")) redirect("/forbidden");
  const { t, lang, calendar } = i18n();
  const tab = searchParams.tab ?? "mine";
  const manage = can(user, "itask.manage");
  const mine = IT.myTasks(user);
  const team = IT.teamTasks(user);
  const internal = IT.internalTasks().filter((x) => x.kind !== "project");
  const projects = IT.projects();
  const tpls = IT.recurringTemplates();
  const workers = IT.workers();
  const name = (u: { nameAr: string; nameEn: string }) => (lang === "ar" ? u.nameAr : u.nameEn);

  async function createTask(fd: FormData) {
    "use server";
    await run("/tasks?tab=internal", (u) => {
      const tk = IT.createInternalTask(u, {
        title: str(fd, "title"), description: str(fd, "description"), teamId: str(fd, "teamId"), assigneeId: str(fd, "assigneeId"), dueAt: str(fd, "dueAt") || undefined,
        appointmentAt: str(fd, "appointmentAt") || undefined, checklist: str(fd, "checklist").split("\n").map((s) => s.trim()).filter(Boolean),
        evidenceRequired: str(fd, "evidenceRequired") === "on", projectId: str(fd, "projectId") || undefined,
        dependsOn: str(fd, "dependsOn").split(/[,\s]+/).filter(Boolean),
      });
      return `/tasks/${tk.id}`;
    }, lang === "ar" ? "تم إنشاء المهمة" : "Task created");
  }
  async function createProject(fd: FormData) {
    "use server";
    await run("/tasks?tab=internal", (u) => IT.createProject(u, { title: str(fd, "title"), ownerId: str(fd, "ownerId"), teamId: str(fd, "teamId"), startDate: str(fd, "startDate"), endDate: str(fd, "endDate") }), lang === "ar" ? "تم إنشاء المشروع" : "Project created");
  }
  async function saveTpl(fd: FormData) {
    "use server";
    await run("/tasks?tab=recurring", (u) => IT.saveRecurringTemplate(u, {
      id: str(fd, "id") || undefined, titleAr: str(fd, "titleAr"), titleEn: str(fd, "titleEn"), frequency: str(fd, "frequency") as any,
      dayOfWeek: num(fd, "dayOfWeek"), dayOfMonth: num(fd, "dayOfMonth"), teamId: str(fd, "teamId"), assigneeId: str(fd, "assigneeId"),
      checklist: str(fd, "checklist").split("\n"), evidenceRequired: str(fd, "evidenceRequired") === "on",
    }), lang === "ar" ? "تم حفظ القالب" : "Template saved");
  }
  async function toggleTpl(fd: FormData) {
    "use server";
    await run("/tasks?tab=recurring", (u) => IT.setRecurringActive(u, str(fd, "id"), str(fd, "active") === "1"));
  }
  async function runNow() {
    "use server";
    await run("/tasks?tab=recurring", (u) => {
      IT.runRecurringNow(u);
    }, lang === "ar" ? "تم تشغيل الجدولة" : "Scheduler run completed");
  }

  const taskTable = (list: Task[]) =>
    list.length ? (
      <table className="table">
        <thead><tr><th>{t("المهمة", "Task")}</th><th>{t("النوع", "Kind")}</th><th>{t("الحالة", "Status")}</th><th>{t("المسند إليه", "Assignee")}</th><th>{t("الطلب", "Request")}</th><th>{t("الاستحقاق", "Due")}</th><th>{t("الجهد", "Effort")}</th></tr></thead>
        <tbody>
          {list.map((k) => (
            <tr key={k.id}>
              <td><Link className="link" href={`/tasks/${k.id}`}>{k.id}</Link> · {lang === "ar" ? k.description ?? k.title : k.title}</td>
              <td>{k.kind}</td>
              <td><Badge>{label(k.status, lang)}</Badge></td>
              <td>{userName(k.assigneeId, lang)}</td>
              <td>{k.ticketId ? <Link className="link" href={`/tickets/${k.ticketId}`}>{k.ticketId}</Link> : "—"}</td>
              <td>{fmtDate(k.dueAt, lang, calendar, false)}</td>
              <td>{fmtMinutes(IT.taskEffort(k.id), lang)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : <Empty>{t("لا توجد مهام", "No tasks")}</Empty>;

  const editTpl = searchParams.edit ? tpls.find((x) => x.id === searchParams.edit) : undefined;
  const f = { from: searchParams.from, to: searchParams.to, teamId: searchParams.teamId, userId: searchParams.userId, recordType: searchParams.recordType };
  const rep = tab === "workload" ? IT.workloadReport(user, f) : undefined;
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div>
      <PageHeader code="12" title={t("مهام IT وعبء العمل", "IT tasks & workload")} subtitle={t("العمل الداخلي والمشاريع والمهام الدورية والجهد الفعلي", "Internal work, projects, recurring tasks and actual effort")} />
      <Tabs active={tab} tabs={[
        { key: "mine", href: "/tasks?tab=mine", label: t("مهامي", "My tasks"), count: mine.length },
        { key: "team", href: "/tasks?tab=team", label: t("مهام الفريق", "Team tasks"), count: team.length },
        { key: "internal", href: "/tasks?tab=internal", label: t("داخلية / مشاريع", "Internal / projects"), count: internal.filter((x) => !["Done", "Cancelled"].includes(x.status)).length },
        { key: "recurring", href: "/tasks?tab=recurring", label: t("القوالب الدورية", "Recurring templates"), count: tpls.length },
        { key: "workload", href: "/tasks?tab=workload", label: t("تقرير عبء العمل", "Workload report") },
      ]} />

      {tab === "mine" && <Card title={<>{t("مهامي المفتوحة", "My open tasks")}<Req ids="BR-12-02" /></>}>{taskTable(mine)}</Card>}
      {tab === "team" && <Card title={t("مهام الفريق المفتوحة", "Open team tasks")}>{taskTable(team)}</Card>}

      {tab === "internal" && (
        <div className="space-y-4">
          <Card title={<>{t("المشاريع", "Projects")}<Req ids="BR-12-01" /></>}>
            {projects.length ? (
              <table className="table">
                <thead><tr><th>{t("المشروع", "Project")}</th><th>{t("المالك", "Owner")}</th><th>{t("الفترة", "Period")}</th><th>{t("التقدم", "Progress")}</th><th>{t("الحالة", "Status")}</th></tr></thead>
                <tbody>{projects.map((p) => (
                  <tr key={p.id}>
                    <td><Link className="link" href={`/tasks/${p.id}`}>{p.id}</Link> · {p.title}</td>
                    <td>{userName(p.meta?.ownerId, lang)}</td>
                    <td>{p.meta?.startDate} → {p.meta?.endDate}</td>
                    <td><div className="h-2 w-24 rounded bg-slate-100"><div className="h-2 rounded bg-brand-500" style={{ width: `${IT.projectProgress(p.id)}%` }} /></div> {IT.projectProgress(p.id)}%</td>
                    <td><Badge>{label(p.status, lang)}</Badge></td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty>{t("لا توجد مشاريع", "No projects")}</Empty>}
          </Card>
          <Card title={<>{t("المهام الداخلية والدورية", "Internal & recurring tasks")}<Req ids="BR-12-01 · BR-12-02" /></>}>{taskTable(internal)}</Card>
          {manage && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title={t("مهمة داخلية جديدة (بدون طلب موظف)", "New internal task (no employee request)")}>
                <form action={createTask} className="grid gap-3">
                  <Field label={t("العنوان", "Title")}><input name="title" className="input" required /></Field>
                  <Field label={t("الوصف", "Description")}><input name="description" className="input" /></Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={t("الفريق", "Team")}><select name="teamId" className="input"><option value="">—</option>{teams().map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
                    <Field label={t("المسند إليه", "Assignee")}><select name="assigneeId" className="input"><option value="">—</option>{workers.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
                    <Field label={t("الاستحقاق", "Due")}><input name="dueAt" type="datetime-local" className="input" /></Field>
                    <Field label={t("الموعد", "Appointment")}><input name="appointmentAt" type="datetime-local" className="input" /></Field>
                    <Field label={t("المشروع", "Project")}><select name="projectId" className="input"><option value="">—</option>{projects.filter((p) => p.status !== "Done").map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></Field>
                    <Field label={t("تعتمد على (أرقام المهام)", "Depends on (task ids)")}><input name="dependsOn" className="input" placeholder="TSK-00001" /></Field>
                  </div>
                  <Field label={t("قائمة التحقق (بند في كل سطر)", "Checklist (one per line)")}><textarea name="checklist" rows={3} className="input" /></Field>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="evidenceRequired" defaultChecked /> {t("الدليل إلزامي", "Evidence required")}</label>
                  <button className="btn-primary">{t("إنشاء", "Create")}</button>
                </form>
              </Card>
              <Card title={t("مشروع جديد", "New project")}>
                <form action={createProject} className="grid gap-3">
                  <Field label={t("اسم المشروع", "Project name")}><input name="title" className="input" required /></Field>
                  <Field label={t("المالك", "Owner")}><select name="ownerId" className="input">{workers.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
                  <Field label={t("الفريق", "Team")}><select name="teamId" className="input"><option value="">—</option>{teams().map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={t("البداية", "Start")}><input name="startDate" type="date" className="input" required /></Field>
                    <Field label={t("النهاية", "End")}><input name="endDate" type="date" className="input" required /></Field>
                  </div>
                  <button className="btn-primary">{t("إنشاء المشروع", "Create project")}</button>
                </form>
              </Card>
            </div>
          )}
        </div>
      )}

      {tab === "recurring" && (
        <div className="space-y-4">
          <Card title={<>{t("قوالب المهام الدورية", "Recurring task templates")}<Req ids="BR-12-01" /></>}
            actions={manage ? <form action={runNow}><button className="btn-primary btn-sm">{t("تشغيل الجدولة الآن", "Run scheduler now")}</button></form> : undefined}>
            {tpls.length ? (
              <table className="table">
                <thead><tr><th>{t("القالب", "Template")}</th><th>{t("الجدول", "Schedule")}</th><th>{t("الفريق / المسند", "Team / assignee")}</th><th>{t("الدورة الحالية", "Current cycle")}</th><th>{t("آخر تشغيل", "Last run")}</th><th>{t("الحالة", "Status")}</th><th /></tr></thead>
                <tbody>{tpls.map((r) => (
                  <tr key={r.id}>
                    <td>{lang === "ar" ? r.titleAr : r.titleEn}<div className="text-xs text-slate-400">{r.checklist.length} {t("بنود", "checklist items")}</div></td>
                    <td>{r.frequency}{r.frequency === "weekly" ? ` · ${t("اليوم", "day")} ${r.dayOfWeek}` : r.frequency === "monthly" ? ` · ${t("يوم", "day")} ${r.dayOfMonth}` : ""}</td>
                    <td>{getTeam(r.teamId)?.nameEn ?? "—"} / {userName(r.assigneeId, lang)}</td>
                    <td className="font-mono text-xs">{IT.cycleInfo(r).key}</td>
                    <td>{r.lastCycleKey ?? "—"} · {fmtDate(r.lastRunAt, lang, calendar)}</td>
                    <td><Badge tone={r.active ? "active" : "inactive"}>{r.active ? t("نشط", "Active") : t("موقوف", "Paused")}</Badge></td>
                    <td className="flex gap-1">
                      {manage && <Link className="btn-secondary btn-sm" href={`/tasks?tab=recurring&edit=${r.id}`}>{t("تعديل", "Edit")}</Link>}
                      {manage && <form action={toggleTpl}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.active ? "0" : "1"} /><button className="btn-secondary btn-sm">{r.active ? t("إيقاف", "Pause") : t("استئناف", "Resume")}</button></form>}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty>{t("لا توجد قوالب", "No templates")}</Empty>}
          </Card>
          {manage && (
            <Card title={editTpl ? `${t("تعديل", "Edit")} ${editTpl.id}` : t("قالب دوري جديد", "New recurring template")}>
              <form action={saveTpl} className="grid gap-3 sm:grid-cols-2" key={editTpl?.id ?? "new"}>
                <input type="hidden" name="id" value={editTpl?.id ?? ""} />
                <Field label={t("العنوان (عربي)", "Title (Arabic)")}><input name="titleAr" className="input" defaultValue={editTpl?.titleAr} /></Field>
                <Field label={t("العنوان (إنجليزي)", "Title (English)")}><input name="titleEn" className="input" defaultValue={editTpl?.titleEn} required /></Field>
                <Field label={t("التكرار", "Frequency")}>
                  <select name="frequency" className="input" defaultValue={editTpl?.frequency ?? "weekly"}>
                    <option value="daily">{t("يومي", "Daily")}</option><option value="weekly">{t("أسبوعي", "Weekly")}</option><option value="monthly">{t("شهري", "Monthly")}</option>
                  </select>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label={t("يوم الأسبوع (0=الأحد)", "Weekday (0=Sun)")}><input name="dayOfWeek" type="number" min={0} max={6} className="input" defaultValue={editTpl?.dayOfWeek ?? 0} /></Field>
                  <Field label={t("يوم الشهر", "Day of month")}><input name="dayOfMonth" type="number" min={1} max={28} className="input" defaultValue={editTpl?.dayOfMonth ?? 1} /></Field>
                </div>
                <Field label={t("الفريق", "Team")}><select name="teamId" className="input" defaultValue={editTpl?.teamId ?? ""}><option value="">—</option>{teams().map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
                <Field label={t("المسند إليه", "Assignee")}><select name="assigneeId" className="input" defaultValue={editTpl?.assigneeId ?? ""}><option value="">—</option>{workers.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
                <Field label={t("قائمة التحقق (بند في كل سطر)", "Checklist (one per line)")}><textarea name="checklist" rows={3} className="input" defaultValue={editTpl?.checklist.join("\n")} required /></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="evidenceRequired" defaultChecked={editTpl?.evidenceRequired ?? true} /> {t("الدليل إلزامي", "Evidence required")}</label>
                <button className="btn-primary sm:col-span-2">{t("حفظ", "Save")}</button>
              </form>
            </Card>
          )}
        </div>
      )}

      {tab === "workload" && rep && (
        <div className="space-y-4">
          <Card title={<>{t("تقرير عبء العمل", "Workload report")}<Req ids="BR-12-03" /></>}
            actions={can(user, "export") ? <a className="btn-secondary btn-sm" href={`/tasks/workload/export?${qs}`}>CSV</a> : undefined}>
            <form className="mb-4 grid gap-2 sm:grid-cols-6">
              <input type="hidden" name="tab" value="workload" />
              <Field label={t("من", "From")}><input name="from" type="date" className="input" defaultValue={f.from} /></Field>
              <Field label={t("إلى", "To")}><input name="to" type="date" className="input" defaultValue={f.to} /></Field>
              <Field label={t("الفريق", "Team")}><select name="teamId" className="input" defaultValue={f.teamId ?? ""}><option value="">{t("الكل", "All")}</option>{teams().map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
              <Field label={t("المختص", "Specialist")}><select name="userId" className="input" defaultValue={f.userId ?? ""}><option value="">{t("الكل", "All")}</option>{workers.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
              <Field label={t("نوع السجل", "Record type")}><select name="recordType" className="input" defaultValue={f.recordType ?? ""}><option value="">{t("الكل", "All")}</option>{RECORD_TYPES.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
              <div className="flex items-end"><button className="btn-secondary w-full">{t("تطبيق", "Apply")}</button></div>
            </form>
            <div className="mb-4 grid gap-3 sm:grid-cols-6">
              <Stat label={t("الإجمالي", "Total")} value={fmtMinutes(rep.total, lang)} />
              {RECORD_TYPES.map((k) => <Stat key={k} label={k} value={fmtMinutes(rep.byType[k] ?? 0, lang)} tone="slate" />)}
            </div>
            <p className="mb-2 text-xs text-slate-500">{t("يُحتسب الجهد الفعلي المسجل فقط؛ لا يُحتسب وقت الانتظار ولا يتكرر جهد المهام في الطلب الأصلي.", "Only recorded actual effort counts; waiting time is excluded and task effort is never duplicated in the parent request.")}</p>
            {rep.rows.length ? (
              <table className="table">
                <thead><tr><th>{t("المختص", "Specialist")}</th><th>{t("الفريق", "Team")}</th>{RECORD_TYPES.map((k) => <th key={k}>{k}</th>)}<th>{t("الإجمالي", "Total")}</th></tr></thead>
                <tbody>{rep.rows.map((r) => (
                  <tr key={r.userId}><td>{userName(r.userId, lang)}</td><td>{getTeam(r.teamId)?.nameEn ?? "—"}</td>{RECORD_TYPES.map((k) => <td key={k}>{fmtMinutes(r[k] ?? 0, lang)}</td>)}<td className="font-bold">{fmtMinutes(r.total, lang)}</td></tr>
                ))}</tbody>
              </table>
            ) : <Empty>{t("لا يوجد جهد مسجل للفترة", "No effort recorded for the period")}</Empty>}
          </Card>
          <Card title={t("حسب الفريق", "By team")}>
            <table className="table"><tbody>{Object.entries(rep.byTeam).map(([k, v]) => <tr key={k}><td>{getTeam(k)?.nameEn ?? k}</td><td>{fmtMinutes(v, lang)}</td></tr>)}</tbody></table>
          </Card>
          <Card title={t("قيود الجهد", "Effort entries")}>
            <table className="table">
              <thead><tr><th>ID</th><th>{t("المختص", "Specialist")}</th><th>{t("النوع", "Type")}</th><th>{t("المهمة / الطلب", "Task / request")}</th><th>{t("البدء", "Start")}</th><th>{t("الدقائق", "Minutes")}</th><th>{t("الوصف", "Note")}</th></tr></thead>
              <tbody>{rep.entries.map((w) => (
                <tr key={w.id}><td>{w.id}</td><td>{userName(w.userId, lang)}</td><td>{w.recordType}</td>
                  <td>{w.taskId ? <Link className="link" href={`/tasks/${w.taskId}`}>{w.taskId}</Link> : null} {w.ticketId ? <Link className="link" href={`/tickets/${w.ticketId}`}>{w.ticketId}</Link> : null}</td>
                  <td>{fmtDate(w.startedAt, lang, calendar)}</td><td>{w.minutes}</td><td>{w.note}</td></tr>
              ))}</tbody>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
}

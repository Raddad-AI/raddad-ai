import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import * as HR from "@/lib/modules/hr";
import { can, hasRole } from "@/lib/rbac";
import { departments, branches, users, userName, getDept } from "@/lib/directory";
import { nowIso } from "@/lib/clock";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Tabs, Empty, Req, Field, Notice } from "@/components/ui";

export default async function HrPage({ searchParams }: { searchParams: { tab?: string; edit?: string } }) {
  await syncDb();
  const user = requireUser("hr.view");
  const { t, lang, calendar } = i18n();
  const tab = searchParams.tab ?? "cases";
  const cases = HR.hrCases().slice().reverse();
  const events = HR.hrEvents().slice().reverse();
  const profiles = HR.provisioningProfiles();
  const canSimulate = hasRole(user, "manager", "admin");
  const canEditProfiles = can(user, "hr.manage");
  const edit = searchParams.edit ? profiles.find((p) => p.id === searchParams.edit) : undefined;
  const name = (x: { nameAr: string; nameEn: string }) => (lang === "ar" ? x.nameAr : x.nameEn);
  const evtTone: Record<string, string> = { processed: "approved", duplicate: "pending", failed: "rejected" };

  async function simulate(fd: FormData) {
    "use server";
    await run("/hr?tab=events", (u) => {
      const type = str(fd, "type") as "hire" | "termination";
      const r = HR.simulateHrEvent(u, {
        eventId: str(fd, "eventId"), type, employeeNo: str(fd, "employeeNo"), nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), email: str(fd, "email"),
        departmentId: str(fd, "departmentId"), branchId: str(fd, "branchId"), jobTitle: str(fd, "jobTitle"), managerId: str(fd, "managerId") || undefined,
        startDate: type === "hire" ? str(fd, "date") : undefined, lastDay: type === "termination" ? str(fd, "date") : undefined, reason: str(fd, "reason") || undefined,
      });
      return `/hr/${r.case.id}`;
    }, lang === "ar" ? "تمت معالجة الحدث" : "HR event processed");
  }
  async function saveProfile(fd: FormData) {
    "use server";
    await run("/hr?tab=profiles", (u) => HR.saveProfile(u, {
      id: str(fd, "id") || undefined, order: num(fd, "order"), departmentId: str(fd, "departmentId"), jobPattern: str(fd, "jobPattern"),
      profile: str(fd, "profile") as any, licenseBundle: str(fd, "licenseBundle").split(","), deviceType: str(fd, "deviceType"), active: str(fd, "active") === "on",
    }), lang === "ar" ? "تم حفظ الملف" : "Profile saved");
  }

  return (
    <div>
      <PageHeader code="11" title={t("دورة حياة الموظف", "Employee lifecycle")}
        subtitle={t("الموارد البشرية مصدر أحداث التعيين وإنهاء الخدمة فقط؛ التنفيذ لدى تقنية المعلومات", "HR is only the source of hire/termination events; IT executes the requests")} />
      <Tabs active={tab} tabs={[
        { key: "cases", href: "/hr?tab=cases", label: t("طلبات التجهيز وإنهاء الخدمة", "Onboarding / offboarding cases"), count: cases.filter((c) => c.status === "open").length },
        { key: "events", href: "/hr?tab=events", label: t("أحداث الموارد البشرية", "HR events"), count: events.length },
        { key: "profiles", href: "/hr?tab=profiles", label: t("ملفات التجهيز", "Provisioning profiles"), count: profiles.length },
      ]} />

      {tab === "cases" && (
        <Card title={<>{t("الحالات", "Cases")}<Req ids="BR-11-01 · BR-11-04" /></>}>
          {cases.length ? (
            <table className="table">
              <thead><tr><th>{t("الحالة", "Case")}</th><th>{t("النوع", "Type")}</th><th>{t("الموظف", "Employee")}</th><th>{t("الطلب", "Request")}</th><th>{t("الملف", "Profile")}</th><th>{t("الحالة", "Status")}</th><th>{t("إشعار الموارد البشرية", "HR notified")}</th></tr></thead>
              <tbody>{cases.map((c) => (
                <tr key={c.id}>
                  <td><Link className="link" href={`/hr/${c.id}`}>{c.id}</Link></td>
                  <td>{c.type === "onboarding" ? t("تجهيز", "Onboarding") : t("إنهاء خدمة", "Offboarding")}</td>
                  <td>{userName(c.userId, lang)}</td>
                  <td><Link className="link" href={`/tickets/${c.ticketId}`}>{c.ticketId}</Link></td>
                  <td>{c.profile ?? "—"}</td>
                  <td><Badge tone={c.status === "completed" ? "Done" : "Pending"}>{c.status === "completed" ? t("مكتمل", "Completed") : t("معلق", "Pending")}</Badge>{c.exception && <span className="ms-1 text-xs text-amber-600">{t("باستثناء", "with exception")}</span>}</td>
                  <td>{fmtDate(c.hrNotifiedAt, lang, calendar)}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <Empty>{t("لا توجد حالات", "No cases")}</Empty>}
        </Card>
      )}

      {tab === "events" && (
        <div className="space-y-4">
          <Card title={<>{t("سجل أحداث الموارد البشرية", "HR event log")}<Req ids="BR-11-01" /></>}>
            {events.length ? (
              <table className="table">
                <thead><tr><th>ID</th><th>{t("معرف الحدث", "Event id")}</th><th>{t("النوع", "Type")}</th><th>{t("الرقم الوظيفي", "Employee no.")}</th><th>{t("المعالجة", "Processing")}</th><th>{t("الطلب", "Request")}</th><th>{t("الاستلام", "Received")}</th></tr></thead>
                <tbody>{events.map((e) => (
                  <tr key={e.id}>
                    <td>{e.id}</td><td className="font-mono text-xs">{e.eventId}</td><td>{e.type}</td><td>{e.employeeNo}</td>
                    <td><Badge tone={evtTone[e.status]}>{e.status}</Badge>{e.error && <div className="text-xs text-red-600">{e.error}</div>}</td>
                    <td>{e.caseId ? <Link className="link" href={`/hr/${e.caseId}`}>{e.ticketId}</Link> : "—"}</td>
                    <td>{fmtDate(e.receivedAt, lang, calendar)} · {userName(e.receivedById, lang)}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty>{t("لا توجد أحداث", "No events")}</Empty>}
          </Card>
          {canSimulate && (
            <Card title={t("محاكاة حدث من نظام الموارد البشرية", "Simulate an HR system event")}>
              <Notice>{t("الحدث المكرر (نفس المعرف أو نفس الموظف والوظيفة والإدارة) لا ينشئ طلبًا جديدًا.", "A duplicate event (same id, or same employee + job + department) never creates a second request.")}</Notice>
              <form action={simulate} className="grid gap-3 sm:grid-cols-3">
                <Field label={t("معرف الحدث", "Event id")}><input name="eventId" className="input" defaultValue={`HR-${Date.parse(nowIso())}`} required /></Field>
                <Field label={t("النوع", "Type")}><select name="type" className="input"><option value="hire">{t("تعيين", "Hire")}</option><option value="termination">{t("إنهاء خدمة", "Termination")}</option></select></Field>
                <Field label={t("الرقم الوظيفي", "Employee no.")}><input name="employeeNo" className="input" required /></Field>
                <Field label={t("الاسم (عربي)", "Name (Arabic)")}><input name="nameAr" className="input" /></Field>
                <Field label={t("الاسم (إنجليزي)", "Name (English)")}><input name="nameEn" className="input" /></Field>
                <Field label={t("البريد", "Email")}><input name="email" type="email" className="input" /></Field>
                <Field label={t("الإدارة", "Department")}><select name="departmentId" className="input">{departments().map((d) => <option key={d.id} value={d.id}>{name(d)}</option>)}</select></Field>
                <Field label={t("الفرع", "Branch")}><select name="branchId" className="input">{branches().map((b) => <option key={b.id} value={b.id}>{name(b)}</option>)}</select></Field>
                <Field label={t("المسمى الوظيفي", "Job title")}><input name="jobTitle" className="input" /></Field>
                <Field label={t("المدير المباشر", "Line manager")}><select name="managerId" className="input"><option value="">—</option>{users().filter((x) => x.status === "active").map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</select></Field>
                <Field label={t("تاريخ المباشرة / آخر يوم", "Start date / last day")}><input name="date" type="date" className="input" required /></Field>
                <Field label={t("السبب (لإنهاء الخدمة)", "Reason (termination)")}><input name="reason" className="input" /></Field>
                <button className="btn-primary sm:col-span-3">{t("إرسال الحدث", "Send event")}</button>
              </form>
            </Card>
          )}
        </div>
      )}

      {tab === "profiles" && (
        <div className="space-y-4">
          <Card title={<>{t("ربط الوظيفة/الإدارة بملف التجهيز", "Job / department → provisioning profile")}<Req ids="BR-11-01 · BR-11-02" /></>}>
            <table className="table">
              <thead><tr><th>{t("الترتيب", "Order")}</th><th>{t("الإدارة", "Department")}</th><th>{t("نمط الوظيفة", "Job pattern")}</th><th>{t("الملف", "Profile")}</th><th>{t("حزمة التراخيص", "License bundle")}</th><th>{t("الجهاز", "Device")}</th><th>{t("الحالة", "Status")}</th><th /></tr></thead>
              <tbody>{profiles.map((p) => (
                <tr key={p.id}>
                  <td>{p.order}</td><td>{p.departmentId ? name(getDept(p.departmentId)!) : t("أي إدارة", "Any")}</td><td className="font-mono text-xs">{p.jobPattern || "*"}</td>
                  <td>{p.profile}</td><td>{p.licenseBundle.join(", ")}</td><td>{p.deviceType}</td>
                  <td><Badge tone={p.active ? "active" : "inactive"}>{p.active ? t("نشط", "Active") : t("معطل", "Inactive")}</Badge></td>
                  <td>{canEditProfiles && <Link className="btn-secondary btn-sm" href={`/hr?tab=profiles&edit=${p.id}`}>{t("تعديل", "Edit")}</Link>}</td>
                </tr>
              ))}</tbody>
            </table>
          </Card>
          {canEditProfiles && (
            <Card title={edit ? `${t("تعديل", "Edit")} ${edit.id}` : t("ربط جديد", "New mapping")}>
              <form action={saveProfile} className="grid gap-3 sm:grid-cols-3" key={edit?.id ?? "new"}>
                <input type="hidden" name="id" value={edit?.id ?? ""} />
                <Field label={t("الترتيب (الأقل أولاً)", "Order (lowest first)")}><input name="order" type="number" className="input" defaultValue={edit?.order ?? 100} /></Field>
                <Field label={t("الإدارة", "Department")}><select name="departmentId" className="input" defaultValue={edit?.departmentId ?? ""}><option value="">{t("أي إدارة", "Any")}</option>{departments().map((d) => <option key={d.id} value={d.id}>{name(d)}</option>)}</select></Field>
                <Field label={t("نمط الوظيفة (تعبير نمطي)", "Job pattern (regex)")}><input name="jobPattern" className="input" defaultValue={edit?.jobPattern} /></Field>
                <Field label={t("الملف", "Profile")}><select name="profile" className="input" defaultValue={edit?.profile ?? "Standard"}>{["Standard", "Developer", "Finance", "Executive"].map((x) => <option key={x}>{x}</option>)}</select></Field>
                <Field label={t("حزمة التراخيص (مفصولة بفواصل)", "License bundle (comma separated)")}><input name="licenseBundle" className="input" defaultValue={edit?.licenseBundle.join(", ")} /></Field>
                <Field label={t("نوع الجهاز", "Device type")}><input name="deviceType" className="input" defaultValue={edit?.deviceType ?? "laptop"} required /></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={edit?.active ?? true} /> {t("نشط", "Active")}</label>
                <button className="btn-primary sm:col-span-3">{t("حفظ", "Save")}</button>
              </form>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

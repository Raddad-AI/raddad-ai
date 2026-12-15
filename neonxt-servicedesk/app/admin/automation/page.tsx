import { syncDb } from "@/lib/remote";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { automationRules, saveAutomationRule, testRule, setRuleEnabled } from "@/lib/modules/automation";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Req, Notice } from "@/components/ui";

export default async function AutomationAdmin({ searchParams }: { searchParams: { edit?: string } }) {
  await syncDb();
  requireUser("automation.manage");
  const { t, lang, calendar } = i18n();
  const rules = [...automationRules()].sort((a, b) => a.order - b.order);
  const editing = rules.find((r) => r.id === searchParams.edit);
  const src = editing ?? { nameAr: "", nameEn: "", order: (rules.at(-1)?.order ?? 0) + 10, trigger: "created", conditionMode: "and", conditions: [{ field: "category", op: "eq", value: "Network" }], actions: [{ type: "set_team", value: "TEAM-INF" }], stopProcessing: false };
  async function doSave(fd: FormData) {
    "use server";
    await run("/admin/automation", (u) => saveAutomationRule(u, {
      id: str(fd, "id") || undefined, nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), order: num(fd, "order") ?? 100,
      trigger: str(fd, "trigger") as any, conditionMode: str(fd, "conditionMode") as any,
      conditions: JSON.parse(str(fd, "conditions") || "[]"), actions: JSON.parse(str(fd, "actions") || "[]"), stopProcessing: fd.get("stopProcessing") === "on",
    }), lang === "ar" ? "تم الحفظ — القاعدة معطلة حتى يتم اختبارها" : "Saved — rule is disabled until tested");
  }
  async function doTest(fd: FormData) {
    "use server";
    await run("/admin/automation", (u) => testRule(u, str(fd, "ruleId"), str(fd, "ticketId")), lang === "ar" ? "تم الاختبار (دون تغيير بيانات)" : "Tested (dry run, no data changed)");
  }
  async function doEnable(fd: FormData) {
    "use server";
    await run("/admin/automation", (u) => setRuleEnabled(u, str(fd, "ruleId"), str(fd, "enabled") === "1"));
  }
  return (
    <div>
      <PageHeader code="05" title={t("قواعد الأتمتة", "Automation rules")} subtitle={t("تُنفذ بالترتيب مع شروط AND/OR وإيقاف المعالجة؛ لا تُفعّل القاعدة إلا بعد اختبارها بعد آخر تعديل.", "Ordered execution with AND/OR conditions and stop-processing; a rule can only be enabled after testing since its last edit.")} />
      <Card title={<>{t("القواعد", "Rules")}<Req ids="BR-05-04" /></>}>
        <table className="table">
          <thead><tr><th>#</th><th>{t("القاعدة", "Rule")}</th><th>{t("المشغّل", "Trigger")}</th><th>{t("الشروط", "Conditions")}</th><th>{t("الإجراءات", "Actions")}</th><th>{t("آخر اختبار", "Last test")}</th><th>{t("الحالة", "State")}</th></tr></thead>
          <tbody>{rules.map((r) => (
            <tr key={r.id}>
              <td>{r.order}</td>
              <td><a className="link" href={`?edit=${r.id}`}>{lang === "ar" ? r.nameAr : r.nameEn}</a><div className="font-mono text-xs text-slate-500">{r.id} · {t("مرات التنفيذ", "runs")}: {r.runs}{r.stopProcessing ? " · stop" : ""}</div></td>
              <td>{r.trigger}</td>
              <td className="font-mono text-xs" dir="ltr">{r.conditions.map((c) => `${c.field} ${c.op} ${JSON.stringify(c.value ?? "")}`).join(r.conditionMode === "and" ? " AND " : " OR ")}</td>
              <td className="font-mono text-xs" dir="ltr">{r.actions.map((a) => `${a.type}${"value" in a ? "=" + a.value : ""}`).join(", ")}</td>
              <td className="text-xs">{r.lastTest ? <>{r.lastTest.ticketId}: {r.lastTest.matched ? "✔" : "✘"} <div className="text-slate-500">{r.testedAt && fmtDate(r.testedAt, lang, calendar)}</div></> : "—"}
                <form action={doTest} className="mt-1 flex gap-1"><input type="hidden" name="ruleId" value={r.id} /><input name="ticketId" required placeholder="REQ-…" className="input w-28 py-0.5 text-xs" dir="ltr" /><button className="btn-secondary btn-sm">{t("اختبار", "Test")}</button></form>
              </td>
              <td><Badge tone={r.enabled ? "ok" : "slate"}>{r.enabled ? "on" : "off"}</Badge>
                <form action={doEnable}><input type="hidden" name="ruleId" value={r.id} /><input type="hidden" name="enabled" value={r.enabled ? "0" : "1"} /><button className="link text-xs">{r.enabled ? t("تعطيل", "Disable") : t("تفعيل", "Enable")}</button></form></td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      {editing?.lastTest && <div className="mt-3"><Notice>{editing.lastTest.detail.map((d, i) => <div key={i} dir="ltr" className="font-mono text-xs">{d}</div>)}</Notice></div>}
      <div className="mt-4 max-w-3xl">
        <Card title={editing ? `${t("تعديل", "Edit")} ${editing.id}` : t("قاعدة جديدة", "New rule")}>
          <form action={doSave} className="grid gap-2">
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <div className="grid gap-2 sm:grid-cols-2"><input name="nameAr" required className="input" defaultValue={src.nameAr} placeholder="الاسم" /><input name="nameEn" required className="input" defaultValue={src.nameEn} placeholder="Name" dir="ltr" /></div>
            <div className="flex flex-wrap gap-2">
              <input name="order" type="number" className="input w-24" defaultValue={src.order} />
              <select name="trigger" defaultValue={src.trigger} className="input w-40"><option value="created">created</option><option value="updated">updated</option><option value="timer">timer</option></select>
              <select name="conditionMode" defaultValue={src.conditionMode} className="input w-28"><option value="and">AND</option><option value="or">OR</option></select>
              <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="stopProcessing" defaultChecked={src.stopProcessing} />{t("إيقاف المعالجة بعدها", "Stop processing")}</label>
            </div>
            <label className="label">{t("الشروط (JSON) — الحقول: kind, category, priority, templateKey, branchId, status, teamId, form.*", "Conditions (JSON) — fields: kind, category, priority, templateKey, branchId, status, teamId, form.*")}<textarea name="conditions" rows={5} dir="ltr" className="input font-mono text-xs" defaultValue={JSON.stringify(src.conditions, null, 1)} /></label>
            <label className="label">{t("الإجراءات (JSON) — set_team | set_priority | add_tag | notify_team | notify_user", "Actions (JSON) — set_team | set_priority | add_tag | notify_team | notify_user")}<textarea name="actions" rows={4} dir="ltr" className="input font-mono text-xs" defaultValue={JSON.stringify(src.actions, null, 1)} /></label>
            <button className="btn-primary">{t("حفظ", "Save")}</button>
          </form>
        </Card>
      </div>
    </div>
  );
}

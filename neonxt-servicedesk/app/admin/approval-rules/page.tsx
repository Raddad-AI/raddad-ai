import { syncDb } from "@/lib/remote";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { approvalRules, saveRule, delegations } from "@/lib/modules/approvals";
import { userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Req } from "@/components/ui";

/** Approval matrix (BR-04-01): ordered, versioned rules with stages (all/any/count), deadlines and escalation. */
export default async function ApprovalRulesAdmin({ searchParams }: { searchParams: { edit?: string } }) {
  await syncDb();
  requireUser("approval.rules.manage");
  const { t, lang, calendar } = i18n();
  const rules = [...approvalRules()].sort((a, b) => a.order - b.order);
  const editing = rules.find((r) => r.id === searchParams.edit);
  const blank = { nameAr: "", nameEn: "", order: (rules.at(-1)?.order ?? 0) + 10, active: true, templateKeys: [], conditions: [], stages: [{ nameAr: "المدير المباشر", nameEn: "Line manager", mode: "all", approvers: [{ type: "line_manager" }], deadlineHours: 24, escalateToGroup: "it_manager" }] };
  const src = editing ?? blank;
  async function doSave(fd: FormData) {
    "use server";
    await run("/admin/approval-rules", (u) => {
      const j = (k: string) => JSON.parse(str(fd, k) || "[]");
      saveRule(u, {
        id: str(fd, "id") || undefined, nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), order: num(fd, "order") ?? 100,
        active: fd.get("active") === "on", templateKeys: str(fd, "templateKeys").split(",").map((s) => s.trim()).filter(Boolean),
        conditions: j("conditions"), stages: j("stages"),
      } as any);
    }, lang === "ar" ? "تم حفظ القاعدة (إصدار جديد)" : "Rule saved (new version)");
  }
  return (
    <div>
      <PageHeader code="04" title={t("مصفوفة الموافقات", "Approval matrix")} subtitle={t("تُقيّم القواعد حسب الترتيب؛ أول قاعدة مطابقة تُطبّق وتُحفظ نسخة منها في الطلب. لا موافقة تلقائية عند انتهاء المهلة — يتم التصعيد فقط.", "Rules evaluate in order; the first match applies and is snapshotted on the ticket. Deadlines escalate — never auto-approve.")} />
      <Card title={<>{t("القواعد", "Rules")}<Req ids="BR-04-01" /></>}>
        <table className="table">
          <thead><tr><th>#</th><th>{t("القاعدة", "Rule")}</th><th>{t("الخدمات", "Services")}</th><th>{t("الشروط", "Conditions")}</th><th>{t("المراحل", "Stages")}</th><th>v</th><th></th></tr></thead>
          <tbody>{rules.map((r) => (
            <tr key={r.id}>
              <td>{r.order}</td>
              <td>{lang === "ar" ? r.nameAr : r.nameEn} {!r.active && <Badge tone="slate">off</Badge>}<div className="font-mono text-xs text-slate-500">{r.id}</div></td>
              <td className="text-xs">{r.templateKeys.join(", ") || t("الكل", "Any")}</td>
              <td className="font-mono text-xs" dir="ltr">{r.conditions.map((c) => `${c.field} ${c.op} ${JSON.stringify(c.value ?? "")}`).join(" & ") || "—"}</td>
              <td className="text-xs">{r.stages.map((s, i) => <div key={i}>{i + 1}. {lang === "ar" ? s.nameAr : s.nameEn} <span className="text-slate-500">({s.mode}{s.mode === "count" ? `:${s.count}` : ""}, {s.deadlineHours}h)</span></div>)}</td>
              <td>{r.version}</td>
              <td><a className="link" href={`?edit=${r.id}`}>{t("تعديل", "Edit")}</a></td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title={editing ? `${t("تعديل", "Edit")} ${editing.id}` : t("قاعدة جديدة", "New rule")} >
          <form action={doSave} className="grid gap-2 lg:col-span-2">
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <input name="nameAr" required className="input" defaultValue={src.nameAr} placeholder="الاسم" />
            <input name="nameEn" required className="input" defaultValue={src.nameEn} placeholder="Name" dir="ltr" />
            <div className="flex gap-2"><input name="order" type="number" className="input w-24" defaultValue={src.order} /><label className="flex items-center gap-1 text-sm"><input type="checkbox" name="active" defaultChecked={src.active} />{t("فعّالة", "Active")}</label></div>
            <input name="templateKeys" className="input" dir="ltr" defaultValue={src.templateKeys.join(", ")} placeholder="access-vpn-new, hw-laptop (empty = any)" />
            <label className="label">{t("الشروط (JSON)", "Conditions (JSON)")}<textarea name="conditions" rows={4} dir="ltr" className="input font-mono text-xs" defaultValue={JSON.stringify(src.conditions, null, 1)} /></label>
            <label className="label">{t("المراحل (JSON) — approvers: line_manager | group | user | team_manager", "Stages (JSON) — approvers: line_manager | group | user | team_manager")}<textarea name="stages" rows={10} dir="ltr" className="input font-mono text-xs" defaultValue={JSON.stringify(src.stages, null, 1)} /></label>
            <button className="btn-primary">{t("حفظ", "Save")}</button>
          </form>
        </Card>
        <Card title={t("سجل إصدارات القاعدة", "Rule version history")}>
          {editing ? <ul className="space-y-1 text-xs">{editing.history.map((h) => <li key={h.version}>v{h.version} · {userName(h.byId, lang)} · {fmtDate(h.at, lang, calendar)}</li>)}</ul> : <div className="text-xs text-slate-500">{t("اختر قاعدة", "Pick a rule")}</div>}
        </Card>
        <Card title={<>{t("التفويضات النشطة", "Delegations")}<Req ids="BR-04-02" /></>}>
          <ul className="space-y-1 text-xs">{delegations().map((d) => <li key={d.id}>{userName(d.fromUserId, lang)} → {userName(d.toUserId, lang)} · {d.start.slice(0, 10)}–{d.end.slice(0, 10)} · {d.reason}</li>)}</ul>
        </Card>
      </div>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { slaPolicies, updatePriorityMatrix, updateSlaPolicy } from "@/lib/modules/sla";
import { getSettings } from "@/lib/settings";
import { fmtMinutes } from "@/lib/i18n";
import { PageHeader, Card, Req } from "@/components/ui";
import type { Level, Priority } from "@/lib/types";

const LEVELS: Level[] = ["High", "Medium", "Low"];
const PRIOS: Priority[] = ["Critical", "High", "Normal", "Low"];

export default async function SlaAdmin() {
  await syncDb();
  requireUser("sla.manage");
  const { t, lang } = i18n();
  const m = getSettings().priorityMatrix;
  const bh = getSettings().businessHours;
  async function saveMatrix(fd: FormData) {
    "use server";
    const mx: any = {};
    for (const i of LEVELS) { mx[i] = {}; for (const u of LEVELS) mx[i][u] = str(fd, `${i}_${u}`); }
    await run("/admin/sla", (u) => updatePriorityMatrix(u, mx), lang === "ar" ? "تم تحديث المصفوفة" : "Matrix updated");
  }
  async function savePolicy(fd: FormData) {
    "use server";
    const targets: any = {};
    for (const p of PRIOS) targets[p] = { responseMin: num(fd, `${p}_r`) ?? 0, resolutionMin: num(fd, `${p}_s`) ?? 0 };
    await run("/admin/sla", (u) => updateSlaPolicy(u, str(fd, "id"), { targets, businessHours: fd.get("businessHours") === "on" }), lang === "ar" ? "تم حفظ السياسة" : "Policy saved");
  }
  return (
    <div>
      <PageHeader code="05" title={t("الأولوية واتفاقيات مستوى الخدمة", "Priority & SLA")} subtitle={t("الأولوية = الأثر × الإلحاح؛ ساعتا الاستجابة والحل مستقلتان وتُحسبان بساعات العمل. التغييرات تُطبق على الطلبات الجديدة.", "Priority = Impact × Urgency; response and resolution clocks are independent and use business hours. Changes apply to new tickets.")} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={<>{t("مصفوفة الأولوية", "Priority matrix")}<Req ids="BR-05-01" /></>}>
          <form action={saveMatrix}>
            <table className="table"><thead><tr><th>{t("الأثر \\ الإلحاح", "Impact \\ Urgency")}</th>{LEVELS.map((u) => <th key={u}>{u}</th>)}</tr></thead>
              <tbody>{LEVELS.map((i) => <tr key={i}><th>{i}</th>{LEVELS.map((u) => <td key={u}><select name={`${i}_${u}`} defaultValue={m[i][u]} className="input py-1 text-xs">{PRIOS.map((p) => <option key={p}>{p}</option>)}</select></td>)}</tr>)}</tbody></table>
            <button className="btn-primary btn-sm mt-2">{t("حفظ", "Save")}</button>
          </form>
          <div className="mt-4 text-xs text-slate-600">{t("ساعات العمل", "Business hours")}: {JSON.stringify(bh)}</div>
        </Card>
        <div className="space-y-4 lg:col-span-2">
          {slaPolicies().map((p) => (
            <Card key={p.id} title={<>{lang === "ar" ? p.nameAr : p.nameEn} <span className="font-mono text-xs text-slate-500">{p.id}</span><Req ids="BR-05-02 · BR-05-03" /></>}>
              <form action={savePolicy}>
                <input type="hidden" name="id" value={p.id} />
                <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" name="businessHours" defaultChecked={p.businessHours} />{t("ساعات العمل فقط (غير ذلك 24×7)", "Business hours only (otherwise 24×7)")}</label>
                <table className="table"><thead><tr><th>{t("الأولوية", "Priority")}</th><th>{t("الاستجابة (دقيقة)", "Response (min)")}</th><th>{t("الحل/الاستعادة (دقيقة)", "Resolution/restore (min)")}</th></tr></thead>
                  <tbody>{PRIOS.map((pr) => <tr key={pr}><td>{pr}</td>
                    <td><input name={`${pr}_r`} type="number" min={1} defaultValue={p.targets[pr].responseMin} className="input w-28 py-1" /> <span className="text-xs text-slate-500">{fmtMinutes(p.targets[pr].responseMin, lang)}</span></td>
                    <td><input name={`${pr}_s`} type="number" min={1} defaultValue={p.targets[pr].resolutionMin} className="input w-28 py-1" /> <span className="text-xs text-slate-500">{fmtMinutes(p.targets[pr].resolutionMin, lang)}</span></td></tr>)}</tbody></table>
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500"><span>{t("إيقاف مؤقت عند", "Paused on")}: {p.pauseStatuses.join(", ")}</span><button className="btn-secondary btn-sm">{t("حفظ", "Save")}</button></div>
              </form>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str } from "@/lib/session";
import { changeTypes, createChangeType, draftOf, typeVersion } from "@/lib/modules/changes";
import { templates } from "@/lib/modules/catalog";
import { teams } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Badge, Req } from "@/components/ui";

export default async function ChangeRules() {
  await syncDb();
  const user = requireUser("change.rules.manage");
  const { t, lang, calendar } = i18n();
  const list = [...changeTypes()].sort((a, b) => a.templateKey.localeCompare(b.templateKey) || (typeVersion(a.id)?.body.order ?? 0) - (typeVersion(b.id)?.body.order ?? 0));
  async function create(fd: FormData) {
    "use server";
    await run("/changes/rules", (u) => `/changes/rules/${createChangeType(u, { key: str(fd, "key"), nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), templateKey: str(fd, "templateKey") || undefined, teamId: str(fd, "teamId") || undefined }).id}`, lang === "ar" ? "تم إنشاء نوع التغيير كمسودة" : "Change type created as draft");
  }
  return (
    <div>
      <PageHeader code="08" title={t("أنواع وقواعد التغيير", "Change types & rules")} subtitle={t("يُنشئها مدير تقنية المعلومات من الإعدادات دون برمجة", "Configured by the IT manager from settings – no coding")} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={<>{t("الأنواع", "Types")}<Req ids="BR-08-01 · BR-08-03" /></>}>
          <table className="table"><thead><tr><th>{t("المفتاح", "Key")}</th><th>{t("الاسم", "Name")}</th><th>{t("نوع الطلب", "Request type")}</th><th>{t("الأولوية", "Priority")}</th><th>{t("التصنيف", "Class.")}</th><th>{t("الحالة", "Status")}</th><th>{t("الإصدار", "Version")}</th><th>{t("مسودة", "Draft")}</th></tr></thead>
            <tbody>{list.map((x) => { const v = typeVersion(x.id) ?? draftOf(x.id); const d = draftOf(x.id); return (
              <tr key={x.id}><td className="font-mono"><Link className="link" href={`/changes/rules/${x.id}`}>{x.key}</Link></td><td>{lang === "ar" ? v?.body.nameAr : v?.body.nameEn}</td>
                <td className="text-xs">{x.templateKey}{!x.ownsTemplate && <span className="text-slate-400"> ({t("مشترك", "shared")})</span>}</td><td>{v?.body.order}</td><td><Badge>{v?.body.classification}</Badge></td>
                <td><Badge tone={x.status === "published" ? "published" : x.status === "disabled" ? "inactive" : "draft"}>{x.status}</Badge></td><td>{x.currentVersion ? `v${x.currentVersion}` : "—"}</td>
                <td className="text-xs">{d ? `v${d.version} · ${fmtDate(d.updatedAt, lang, calendar, false)}` : "—"}</td></tr>); })}</tbody></table>
        </Card>
        <Card title={t("نوع تغيير جديد", "New change type")}>
          <form action={create} className="space-y-2">
            <input name="key" className="input" placeholder="wifi-ssid" required pattern="[a-z0-9-]+" />
            <input name="nameAr" className="input" placeholder={t("الاسم بالعربية", "Arabic name")} required />
            <input name="nameEn" className="input" placeholder={t("الاسم بالإنجليزية", "English name")} required />
            <select name="teamId" className="input">{teams().map((x) => <option key={x.id} value={x.id}>{lang === "ar" ? x.nameAr : x.nameEn}</option>)}</select>
            <select name="templateKey" className="input"><option value="">{t("نموذج جديد خاص بالنوع", "New dedicated form")}</option>{templates().filter((x) => x.kind === "change").map((x) => <option key={x.id} value={x.key}>{t("مسار إضافي على", "Extra path on")} {x.key}</option>)}</select>
            <button className="btn-primary w-full">{t("إنشاء مسودة", "Create draft")}</button>
          </form>
        </Card>
      </div>
    </div>
  );
}

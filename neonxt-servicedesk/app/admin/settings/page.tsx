import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/i18n";
import { nowIso } from "@/lib/clock";
import { decideRetention, retentionFlags, runRetention, updateSettings } from "@/lib/modules/admin";
import { PageHeader, Card, Req, Field, Notice, Badge } from "@/components/ui";

const DAYS: [string, string][] = [["الأحد", "Sun"], ["الاثنين", "Mon"], ["الثلاثاء", "Tue"], ["الأربعاء", "Wed"], ["الخميس", "Thu"], ["الجمعة", "Fri"], ["السبت", "Sat"]];
const list = (s: string) => s.split(/[\s,]+/).map((x) => x.trim().toLowerCase().replace(/^\./, "")).filter(Boolean);

export default async function SettingsPage() {
  await syncDb();
  requireUser("admin.settings");
  const { t, lang, calendar } = i18n();
  const s = getSettings();
  async function save(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/admin/settings", (u) =>
      updateSettings(u, {
        reopenWindowDays: num(fd, "reopenWindowDays"), maxReopens: num(fd, "maxReopens"), autoCloseResolvedDays: num(fd, "autoCloseResolvedDays"),
        attachmentMaxMb: num(fd, "attachmentMaxMb"), attachmentAllowedExt: list(str(fd, "attachmentAllowedExt")),
        calendar: str(fd, "calendar") as any, retentionYears: num(fd, "retentionYears"),
        businessHours: { workDays: fd.getAll("workDays").map(Number), start: str(fd, "start"), end: str(fd, "end"), tzOffsetMin: num(fd, "tzOffsetMin"), holidays: str(fd, "holidays").split(/\s+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)) },
        allowedEmailDomains: list(str(fd, "allowedEmailDomains")), supportMailbox: str(fd, "supportMailbox"),
        otp: { ttlMinutes: num(fd, "otpTtl"), maxAttempts: num(fd, "otpAttempts"), maxResends: num(fd, "otpResends"), resendCooldownSec: num(fd, "otpCooldown") },
        custodyReminderHours: num(fd, "custodyReminderHours"), integrationMaxRetries: num(fd, "integrationMaxRetries"),
      }), t("تم حفظ الإعدادات وتسجيلها في التدقيق", "Settings saved and audited"));
  }
  async function retention() {
    "use server";
    const { t } = i18n();
    await run("/admin/settings", () => { runRetention(); }, t("تم تشغيل فحص الاحتفاظ", "Retention check executed"));
  }
  async function decide(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/admin/settings", (u) => decideRetention(u, str(fd, "id"), str(fd, "status") as any), t("تم", "Done"));
  }
  const flags = retentionFlags().filter((f) => f.status === "pending_archive");
  return (
    <div>
      <PageHeader code="16" title={t("الإعدادات العامة", "System settings")} subtitle={t("كل تعديل يُسجل في التدقيق مع القيم قبل/بعد", "Every change is audited with before/after values")} />
      <form action={save} className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={<>{t("اللغة والتقويم", "Language & calendar")}<Req ids="BR-16-03" /></>}>
            <Notice>{t("الواجهة ثنائية اللغة (العربية افتراضيًا مع RTL، والإنجليزية). يختار كل مستخدم لغته من الشريط العلوي.", "The UI is bilingual (Arabic RTL default, English); each user switches language from the top bar.")}</Notice>
            <Field label={t("التقويم", "Calendar")}>
              <select name="calendar" defaultValue={s.calendar} className="input"><option value="gregory">{t("ميلادي", "Gregorian")}</option><option value="islamic-umalqura">{t("هجري (أم القرى)", "Hijri (Umm al-Qura)")}</option></select>
            </Field>
            <p className="mt-2 text-xs text-slate-500">{t("معاينة", "Preview")}: {fmtDate(nowIso(), lang, calendar)}</p>
          </Card>
          <Card title={t("دورة حياة التذكرة", "Ticket lifecycle")}>
            <div className="grid grid-cols-3 gap-3">
              <Field label={t("نافذة إعادة الفتح (أيام)", "Reopen window (days)")}><input type="number" min={0} name="reopenWindowDays" defaultValue={s.reopenWindowDays} className="input" /></Field>
              <Field label={t("أقصى مرات إعادة الفتح", "Max reopens")}><input type="number" min={0} name="maxReopens" defaultValue={s.maxReopens} className="input" /></Field>
              <Field label={t("إغلاق تلقائي بعد (أيام)", "Auto-close after (days)")}><input type="number" min={1} name="autoCloseResolvedDays" defaultValue={s.autoCloseResolvedDays} className="input" /></Field>
            </div>
          </Card>
          <Card title={t("المرفقات", "Attachments")}>
            <div className="grid grid-cols-3 gap-3">
              <Field label={t("الحجم الأقصى (MB)", "Max size (MB)")}><input type="number" min={1} name="attachmentMaxMb" defaultValue={s.attachmentMaxMb} className="input" /></Field>
              <div className="col-span-2"><Field label={t("الامتدادات المسموحة", "Allowed extensions")} hint={t("لا يمكن السماح بالملفات التنفيذية", "Executables can never be allowed")}><input name="attachmentAllowedExt" defaultValue={s.attachmentAllowedExt.join(", ")} className="input" /></Field></div>
            </div>
          </Card>
          <Card title={t("الاحتفاظ واستمرارية الأعمال", "Retention & business continuity")}>
            <Field label={t("مدة الاحتفاظ (سنوات)", "Retention (years)")} hint={t("السجلات المنتهية تُعلَّم للأرشفة ولا تُحذف تلقائيًا", "Expired records are flagged for archiving, never silently deleted")}><input type="number" min={1} name="retentionYears" defaultValue={s.retentionYears} className="input" /></Field>
            <p className="mt-2 text-xs text-slate-500">
              {t("بوابة الإطلاق", "Release gate")}: <Badge tone={s.releaseGate.securityTestPassed ? "approved" : "pending"}>{t("الأمن", "security")}</Badge> <Badge tone={s.releaseGate.recoveryTestPassed ? "approved" : "pending"}>{t("الاستعادة", "recovery")}</Badge> ·{" "}
              <Link className="link" href="/admin/release">{t("اختبارات الاستعادة", "Recovery drills")}</Link> · <Link className="link" href="/admin/data">{t("النسخ الاحتياطية", "Snapshots")}</Link>
            </p>
          </Card>
          <Card title={t("ساعات العمل والعطل", "Business hours & holidays")}>
            <div className="mb-2 flex flex-wrap gap-3">{DAYS.map((d, i) => <label key={i} className="flex items-center gap-1 text-sm"><input type="checkbox" name="workDays" value={i} defaultChecked={s.businessHours.workDays.includes(i)} /> {t(d[0], d[1])}</label>)}</div>
            <div className="grid grid-cols-3 gap-3">
              <Field label={t("البداية", "Start")}><input name="start" type="time" defaultValue={s.businessHours.start} className="input" /></Field>
              <Field label={t("النهاية", "End")}><input name="end" type="time" defaultValue={s.businessHours.end} className="input" /></Field>
              <Field label={t("فرق التوقيت (دقائق)", "UTC offset (min)")}><input name="tzOffsetMin" type="number" defaultValue={s.businessHours.tzOffsetMin} className="input" /></Field>
            </div>
            <Field label={t("العطل الرسمية (YYYY-MM-DD لكل سطر)", "Holidays (YYYY-MM-DD, one per line)")}><textarea name="holidays" rows={3} defaultValue={s.businessHours.holidays.join("\n")} className="input" /></Field>
          </Card>
          <Card title={t("البريد والتكامل والتنبيهات", "Email, integration & reminders")}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("صندوق الدعم", "Support mailbox")}><input name="supportMailbox" defaultValue={s.supportMailbox} className="input" /></Field>
              <Field label={t("النطاقات المسموحة", "Allowed email domains")}><input name="allowedEmailDomains" defaultValue={s.allowedEmailDomains.join(", ")} className="input" /></Field>
              <Field label={t("أقصى محاولات التكامل", "Integration max retries")}><input type="number" min={1} name="integrationMaxRetries" defaultValue={s.integrationMaxRetries} className="input" /></Field>
              <Field label={t("تذكير العهد (ساعات)", "Custody reminder (hours)")}><input type="number" min={1} name="custodyReminderHours" defaultValue={s.custodyReminderHours} className="input" /></Field>
            </div>
          </Card>
          <Card title={t("سياسة رمز التحقق OTP", "OTP policy")}>
            <div className="grid grid-cols-4 gap-3">
              <Field label={t("الصلاحية (د)", "TTL (min)")}><input type="number" min={1} name="otpTtl" defaultValue={s.otp.ttlMinutes} className="input" /></Field>
              <Field label={t("المحاولات", "Attempts")}><input type="number" min={1} name="otpAttempts" defaultValue={s.otp.maxAttempts} className="input" /></Field>
              <Field label={t("إعادة الإرسال", "Resends")}><input type="number" min={1} name="otpResends" defaultValue={s.otp.maxResends} className="input" /></Field>
              <Field label={t("الانتظار (ث)", "Cooldown (s)")}><input type="number" min={1} name="otpCooldown" defaultValue={s.otp.resendCooldownSec} className="input" /></Field>
            </div>
          </Card>
        </div>
        <button className="btn-primary">{t("حفظ الإعدادات", "Save settings")}</button>
      </form>
      <Card title={<>{t("سجلات تجاوزت مدة الاحتفاظ", "Records past retention")}<Req ids="BR-16-03" /></>} className="mt-4" actions={<form action={retention}><button className="btn-secondary btn-sm">{t("فحص الآن", "Check now")}</button></form>}>
        {flags.length === 0 ? <p className="text-sm text-slate-500">{t("لا توجد سجلات معلّمة", "No flagged records")}</p> : (
          <table className="table">
            <thead><tr><th>{t("النوع", "Type")}</th><th>{t("المعرف", "Id")}</th><th>{t("تاريخ الإغلاق", "Closed")}</th><th /></tr></thead>
            <tbody>{flags.slice(0, 100).map((f) => (
              <tr key={f.id}><td>{f.entityType}</td><td className="font-mono text-xs">{f.entityId}</td><td className="text-xs">{fmtDate(f.closedAt, lang, calendar)}</td>
                <td><form action={decide} className="flex gap-1"><input type="hidden" name="id" value={f.id} /><button name="status" value="archived" className="btn-secondary btn-sm">{t("أرشفة", "Archive")}</button><button name="status" value="kept" className="btn-secondary btn-sm">{t("إبقاء", "Keep")}</button></form></td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

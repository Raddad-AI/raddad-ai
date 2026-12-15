import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import {
  attachmentsForCustody, canViewCustody, cancelCustody, devOutbox, getCustody, handleRejection, markPaperPrinted, rejectCustody, resendOtp, returnItems,
  sendOtp, setMethod, transferCustody, updateItem, uploadSigned, verifyOtp, verifyPaper,
} from "@/lib/modules/custody";
import { CONDITIONS, al, type Condition } from "@/lib/modules/assets";
import { getBranch, getDept, userName, users } from "@/lib/directory";
import { getSettings } from "@/lib/settings";
import { fail } from "@/lib/errors";
import { fmtDate } from "@/lib/i18n";
import { nowIso } from "@/lib/clock";
import { PageHeader, Card, KV, Req, Notice, Field } from "@/components/ui";
import { SBadge, lines, tr } from "../../assets/_shared";

export default async function CustodyDetail({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser();
  const { t, lang, calendar } = i18n();
  const c = getCustody(params.id);
  if (!c) notFound();
  if (!canViewCustody(user, c)) redirect("/forbidden");
  const id = c.id;
  const back = `/custody/${id}`;
  const it = can(user, "custody.manage");
  const self = user.id === c.employeeId && can(user, "custody.confirm.own");
  const open = c.status === "Reserved" || c.status === "Pending";
  const L = (x?: { nameAr: string; nameEn: string }) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : "—");
  const s = getSettings().otp;
  const otpLive = c.otp && !c.otp.used && !c.otp.invalidatedReason && c.otp.snapshotHash === c.snapshotHash;
  const outbox = devOutbox().filter((o) => o.custodyId === id);
  const files = attachmentsForCustody(user, id);

  async function aSend() { "use server"; await run(back, (u) => { sendOtp(u, id); }, tr("تم إرسال إشعار الإقرار ورمز التحقق إلى القناة المعتمدة", "Acknowledgement and verification code sent to the trusted channel")); }
  async function aResend() { "use server"; await run(back, (u) => { resendOtp(u, id); }, tr("تمت إعادة إرسال الرمز", "Code resent")); }
  async function aVerify(fd: FormData) { "use server"; await run(back, (u) => { verifyOtp(u, id, str(fd, "code")); }, tr("تم تأكيد العهدة وإصدار الإيصال", "Custody confirmed and receipt issued")); }
  async function aMethod(fd: FormData) { "use server"; await run(back, (u) => setMethod(u, id, str(fd, "method") as any), tr("تم التحديث", "Updated")); }
  async function aReject(fd: FormData) { "use server"; await run(back, (u) => rejectCustody(u, id, str(fd, "reason")), tr("تم تسجيل الرفض", "Rejection recorded")); }
  async function aHandle(fd: FormData) { "use server"; await run(back, (u) => handleRejection(u, id, str(fd, "resolution")), tr("تمت المعالجة", "Handled")); }
  async function aItem(fd: FormData) { "use server"; await run(back, (u) => { updateItem(u, id, str(fd, "assetId"), { condition: str(fd, "condition") as Condition, accessories: lines(str(fd, "accessories")) }); }, tr("تم التعديل (أي رمز سابق أُبطل)", "Updated (any previous code was invalidated)")); }
  async function aPrint() { "use server"; await run(back, (u) => { markPaperPrinted(u, id); return `/custody/${id}/form`; }); }
  async function aUpload(fd: FormData) {
    "use server";
    await run(back, async (u) => {
      const f = fd.get("file");
      if (!(f instanceof File) || f.size === 0) fail("اختر الملف الموقع", "Choose the signed file");
      uploadSigned(u, id, { name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) });
    }, tr("تم رفع النسخة الموقعة – بانتظار مراجعة IT", "Signed copy uploaded – awaiting IT review"));
  }
  async function aVerifyPaper(fd: FormData) { "use server"; await run(back, (u) => { verifyPaper(u, id, str(fd, "decision") === "approve", str(fd, "note")); }, tr("تم تسجيل المراجعة", "Review recorded")); }
  async function aCancel(fd: FormData) { "use server"; await run(back, (u) => cancelCustody(u, id, str(fd, "reason")), tr("تم الإلغاء وتحرير الأصول", "Cancelled and assets released")); }
  async function aReturn(fd: FormData) {
    "use server";
    await run(back, (u) => {
      const ids = fd.getAll("ret").filter((x) => typeof x === "string") as string[];
      const p = returnItems(u, id, ids.map((a) => ({ assetId: a, condition: str(fd, `rc_${a}`) as Condition, accessories: lines(str(fd, `ra_${a}`)), notes: str(fd, `rn_${a}`), inspectionPassed: fd.get(`ri_${a}`) === "on" })));
      return `/custody/${id}/receipt?proof=${p.no}`;
    }, tr("تم الاستلام وإصدار إثبات الإرجاع", "Received and return proof issued"));
  }
  async function aTransfer(fd: FormData) {
    "use server";
    await run(back, (u) => `/custody/${transferCustody(u, id, fd.getAll("tr").filter((x) => typeof x === "string") as string[], str(fd, "to"), str(fd, "method") as any).id}`, tr("تم إغلاق التخصيص السابق وإنشاء تسليم جديد", "Previous allocation closed and new handover created"));
  }

  const active = c.items.filter((i) => !i.returnedAt);
  return (
    <div>
      <PageHeader code="09" title={`${t("سجل تسليم", "Handover")} ${c.id}`} subtitle={`${L(c.employeeSnapshot)} · ${c.employeeSnapshot.employeeNo}`}
        actions={<>
          <SBadge v={c.status} lang={lang} />
          {c.confirmation && <Link className="btn-secondary" href={`/custody/${id}/receipt`}>{t("إيصال الاستلام", "Receipt")}</Link>}
          {(it || c.method === "paper") && <Link className="btn-secondary" href={`/custody/${id}/form`}>{t("نموذج التسليم", "Handover form")}</Link>}
          <Link className="btn-secondary" href={it || can(user, "asset.view") ? "/custody" : "/custody/mine"}>{t("رجوع", "Back")}</Link>
        </>} />
      {open && <Notice tone="warn">{t("العهدة غير مؤكدة بعد: الحجز أو الإشعار لا يعني التأكيد.", "Custody is not confirmed yet: reservation or notification does not confirm it.")}<Req ids="BR-09-13" /></Notice>}
      {c.rejection && !c.rejection.handledAt && <Notice tone="error">{t("رفض الموظف الاستلام", "Employee rejected the handover")}: {c.rejection.reason} · {fmtDate(c.rejection.at, lang, calendar)} – {t("تبقى العهدة معلقة حتى معالجة IT", "custody stays pending until IT handles it")}<Req ids="BR-09-12" /></Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("بيانات العهدة", "Custody details")}<Req ids="BR-09-04 · BR-09-06" /></>}>
          <KV items={[
            [t("الموظف", "Employee"), `${L(c.employeeSnapshot)} (${c.employeeSnapshot.employeeNo})`], [t("الإدارة", "Department"), L(getDept(c.employeeSnapshot.departmentId))],
            [t("الفرع", "Branch"), L(getBranch(c.employeeSnapshot.branchId))], [t("الموقع", "Location"), c.location], [t("تاريخ التسليم", "Handover date"), fmtDate(c.handoverDate, lang, calendar, false)],
            [t("المسؤول", "Responsible"), userName(c.responsibleId, lang)], [t("طريقة التأكيد", "Confirmation method"), al(c.method, lang)],
            [t("التأكيد", "Confirmation"), c.confirmation ? `${fmtDate(c.confirmation.at, lang, calendar)} · ${al(c.confirmation.method, lang)} · ${userName(c.confirmation.actorId, lang)} · ${c.confirmation.receiptNo}` : "—"],
            [t("التذكرة", "Ticket"), c.ticketId ? <Link className="link" href={`/tickets/${c.ticketId}`}>{c.ticketId}</Link> : "—"],
            [t("التذكيرات", "Reminders"), `${c.reminders.count}${c.reminders.escalatedAt ? " · " + t("تم التصعيد", "escalated") : ""}`],
            [t("منقولة من/إلى", "Transferred from/to"), <>{c.previousCustodyId ? <Link className="link" href={`/custody/${c.previousCustodyId}`}>{c.previousCustodyId}</Link> : "—"} / {c.transferredToId ? <Link className="link" href={`/custody/${c.transferredToId}`}>{c.transferredToId}</Link> : "—"}</>],
          ]} />
        </Card>
        <Card title={<>{t("الأصول", "Assets")} ({c.items.length})</>}>
          <table className="table text-sm"><thead><tr><th>{t("الأصل", "Asset")}</th><th>{t("الحالة", "Condition")}</th><th>{t("الملحقات", "Accessories")}</th><th>{t("الإرجاع", "Return")}</th></tr></thead>
            <tbody>{c.items.map((i) => (
              <tr key={i.assetId}>
                <td>{can(user, "asset.view") ? <Link className="link font-mono" href={`/assets/${i.assetId}`}>{i.tag}</Link> : <span className="font-mono">{i.tag}</span>}<div className="text-xs text-slate-400">{i.description}</div></td>
                <td>{it && open ? (
                  <form action={aItem} className="flex flex-col gap-1"><input type="hidden" name="assetId" value={i.assetId} />
                    <select name="condition" defaultValue={i.condition} className="input">{CONDITIONS.map((x) => <option key={x} value={x}>{al(x, lang)}</option>)}</select>
                    <input name="accessories" defaultValue={i.accessories.join(", ")} className="input" /><button className="btn-secondary btn-sm">{t("تعديل", "Update")}</button></form>
                ) : al(i.condition, lang)}</td>
                <td>{!(it && open) && i.accessories.join("، ")}</td>
                <td className="text-xs">{i.returnedAt ? `${fmtDate(i.returnedAt, lang, calendar)} · ${al(i.returnCondition, lang)} · ${i.inspectionPassed ? t("اجتاز الفحص", "inspection passed") : t("لم يجتز", "failed inspection")}${i.returnNotes ? " · " + i.returnNotes : ""}` : "—"}</td>
              </tr>
            ))}</tbody></table>
        </Card>
      </div>

      {open && (self || it) && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {c.method === "digital" ? (
            <Card title={<>{t("التأكيد الرقمي برمز تحقق", "Digital confirmation (OTP)")}<Req ids="BR-09-10 · BR-09-11 · BR-09-12" /></>}>
              <p className="mb-2 text-xs text-slate-500">{t(`صلاحية الرمز ${s.ttlMinutes} دقيقة، ${s.maxAttempts} محاولات، ${s.maxResends} إعادة إرسال (انتظار ${s.resendCooldownSec} ث). الرمز مرتبط بالموظف والسجل وبصمة البيانات ويُبطل عند تغييرها، ولا يُخزّن نصًا.`, `Code valid ${s.ttlMinutes} min, ${s.maxAttempts} attempts, ${s.maxResends} resends (${s.resendCooldownSec}s cooldown). Bound to employee + record + data hash, invalidated if data changes, never stored in clear text.`)}</p>
              {c.otp && <KV items={[
                [t("صدر", "Issued"), fmtDate(c.otp.issuedAt, lang, calendar)], [t("ينتهي", "Expires"), `${fmtDate(c.otp.expiresAt, lang, calendar)}${c.otp.expiresAt <= nowIso() ? ` (${t("منتهي", "expired")})` : ""}`],
                [t("المحاولات", "Attempts"), `${c.otp.attempts}/${s.maxAttempts}`], [t("إعادة الإرسال", "Resends"), `${c.otp.resends}/${s.maxResends}`],
                [t("الحالة", "State"), c.otp.used ? t("مستخدم", "used") : c.otp.invalidatedReason ? `${t("مُبطل", "invalidated")}: ${c.otp.invalidatedReason}` : c.otp.snapshotHash !== c.snapshotHash ? t("البيانات تغيرت", "data changed") : t("صالح", "valid")],
              ]} />}
              <div className="mt-3 flex flex-wrap gap-2">
                {!otpLive && <form action={aSend}><button className="btn-primary">{t("إرسال الإشعار ورمز التحقق", "Send acknowledgement & code")}</button></form>}
                {c.otp && <form action={aResend}><button className="btn-secondary">{t("إعادة إرسال الرمز", "Resend code")}</button></form>}
              </div>
              {self && c.otp?.demoCode && !c.otp.used && (
                <div className="mt-3"><Notice tone="info">{t("بيئة تجريبية: لا توجد بوابة بريد أو رسائل حقيقية، لذلك يظهر رمز التحقق المرسل هنا:", "Demo environment: there is no real email/SMS gateway, so the code that was sent is shown here:")} <b className="font-mono tracking-widest">{c.otp.demoCode}</b></Notice></div>
              )}
              {self && c.otp && (
                <form action={aVerify} className="mt-3 flex gap-2">
                  <input name="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} className="input max-w-[10rem] text-center font-mono text-lg tracking-widest" placeholder="000000" autoComplete="one-time-code" />
                  <button className="btn-primary">{t("أقر بالاستلام وأؤكد", "Acknowledge & confirm")}</button>
                </form>
              )}
              {!self && <p className="mt-2 text-xs text-slate-500">{t("يُدخل الرمز الموظف المستلم فقط.", "Only the receiving employee can enter the code.")}</p>}
            </Card>
          ) : (
            <Card title={<>{t("التسليم الورقي الموقّع", "Signed paper handover")}<Req ids="BR-09-09" /></>}>
              <ol className="mb-3 list-decimal space-y-1 ps-5 text-sm">
                <li>{t("اطبع النموذج بالأصول وحالتها", "Print the form with assets & condition")}</li><li>{t("يوقع الموظف", "Employee signs")}</li>
                <li>{t("ارفع النسخة الموقعة", "Upload the signed copy")} {c.paper?.attachmentId ? "✓" : ""}</li><li>{t("يراجع IT المخوّل قبل التأكيد", "Authorized IT verifies before confirmation")}</li>
              </ol>
              {it && <div className="space-y-3">
                <form action={aPrint}><button className="btn-secondary">{t("طباعة النموذج", "Print form")}</button></form>
                <form action={aUpload} className="flex gap-2"><input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg" className="text-sm" /><button className="btn-secondary btn-sm">{t("رفع الموقّع", "Upload signed")}</button></form>
                {c.paper?.attachmentId && (
                  <form action={aVerifyPaper} className="flex flex-wrap gap-2">
                    <select name="decision" className="input max-w-[12rem]"><option value="approve">{t("مطابق – تأكيد", "Matches – confirm")}</option><option value="reject">{t("غير مطابق – رفض النسخة", "Mismatch – reject copy")}</option></select>
                    <input name="note" className="input max-w-xs" placeholder={t("ملاحظة/سبب", "Note/reason")} /><button className="btn-primary">{t("تسجيل المراجعة", "Record review")}</button>
                  </form>
                )}
              </div>}
            </Card>
          )}
          <Card title={t("إجراءات", "Actions")}>
            <div className="space-y-3">
              <form action={aMethod} className="flex gap-2">
                <select name="method" defaultValue={c.method} className="input max-w-xs"><option value="digital">{al("digital", lang)}</option><option value="paper">{al("paper", lang)}</option></select>
                <button className="btn-secondary btn-sm">{t("تغيير طريقة الاستلام", "Change receipt method")}</button>
              </form>
              {self && <form action={aReject} className="flex gap-2"><input name="reason" required className="input" placeholder={t("سبب رفض الاستلام", "Reason for rejecting")} /><button className="btn-danger btn-sm">{t("رفض", "Reject")}</button></form>}
              {it && c.rejection && !c.rejection.handledAt && <form action={aHandle} className="flex gap-2"><input name="resolution" required className="input" placeholder={t("معالجة الرفض", "Rejection handling")} /><button className="btn-secondary btn-sm">{t("تمت المعالجة", "Mark handled")}</button></form>}
              {it && <form action={aCancel} className="flex gap-2"><input name="reason" required className="input" placeholder={t("سبب الإلغاء", "Cancellation reason")} /><button className="btn-danger btn-sm">{t("إلغاء وتحرير الأصول", "Cancel & release")}</button></form>}
            </div>
          </Card>
        </div>
      )}

      {open && outbox.length > 0 && (
        <Card title={<>{t("صندوق الصادر التجريبي (بيئة التطوير فقط)", "Dev outbox (development only)")}<Req ids="BR-09-10" /></>} className="mt-4 border-dashed">
          <p className="mb-2 text-xs text-slate-500">{t("محاكاة القناة المؤسسية الموثوقة. لا يظهر في الإنتاج ولا يُخزّن الرمز في قاعدة البيانات.", "Simulates the trusted corporate channel. Hidden in production; the code is never stored in the database.")}</p>
          <ul className="font-mono text-sm">{outbox.map((o, i) => <li key={i}>{fmtDate(o.at, lang, calendar)} → {userName(o.userId, lang)}: <b>{o.code}</b></li>)}</ul>
        </Card>
      )}

      {c.status === "Confirmed" && it && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <form action={aReturn}>
            <Card title={<>{t("استلام العهدة (إرجاع)", "Receive custody (return)")}<Req ids="BR-09-16 · Flow 35" /></>}>
              <table className="table text-sm"><tbody>{active.map((i) => (
                <tr key={i.assetId}><td><label className="flex items-center gap-1"><input type="checkbox" name="ret" value={i.assetId} />{i.tag}</label></td>
                  <td><select name={`rc_${i.assetId}`} defaultValue={i.condition} className="input">{CONDITIONS.map((x) => <option key={x} value={x}>{al(x, lang)}</option>)}</select></td>
                  <td><input name={`ra_${i.assetId}`} defaultValue={i.accessories.join(", ")} className="input" /></td>
                  <td><label className="flex items-center gap-1 text-xs"><input type="checkbox" name={`ri_${i.assetId}`} defaultChecked />{t("اجتاز الفحص", "Inspection passed")}</label></td>
                  <td><input name={`rn_${i.assetId}`} className="input" placeholder={t("ملاحظات", "Notes")} /></td></tr>
              ))}</tbody></table>
              <button className="btn-primary mt-2">{t("تسجيل الاستلام وإصدار الإثبات", "Record receipt & issue proof")}</button>
            </Card>
          </form>
          <form action={aTransfer}>
            <Card title={<>{t("نقل العهدة لموظف آخر", "Transfer custody to another employee")}<Req ids="BR-09-16" /></>}>
              <div className="mb-2 flex flex-wrap gap-3 text-sm">{active.map((i) => <label key={i.assetId} className="flex items-center gap-1"><input type="checkbox" name="tr" value={i.assetId} />{i.tag}</label>)}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label={t("الموظف الجديد", "New employee")}><select name="to" required className="input"><option value="">—</option>{users().filter((u) => u.status === "active" && u.id !== c.employeeId).map((u) => <option key={u.id} value={u.id}>{L(u)} ({u.employeeNo})</option>)}</select></Field>
                <Field label={t("طريقة التأكيد", "Method")}><select name="method" className="input"><option value="digital">{al("digital", lang)}</option><option value="paper">{al("paper", lang)}</option></select></Field>
              </div>
              <button className="btn-secondary mt-2">{t("إغلاق التخصيص الحالي وإنشاء تسليم جديد", "Close current allocation & create new handover")}</button>
            </Card>
          </form>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t("المستندات والإثباتات", "Documents & proofs")}>
          <ul className="space-y-1 text-sm">
            {files.map((f) => <li key={f.id}><a className="link" href={`/api/attachments/${f.id}`}>{f.fileName}</a> <span className="text-xs text-slate-400">{fmtDate(f.uploadedAt, lang, calendar)} · {userName(f.uploadedById, lang)}{c.paper?.attachmentId === f.id ? (c.paper.verifiedAt ? ` · ${t("تمت المراجعة", "verified")}` : ` · ${t("بانتظار المراجعة", "awaiting review")}`) : ""}</span></li>)}
            {c.confirmation && <li><Link className="link" href={`/custody/${id}/receipt`}>{t("إيصال الاستلام", "Handover receipt")} {c.confirmation.receiptNo}</Link></li>}
            {c.returnProofs.map((p) => <li key={p.no}><Link className="link" href={`/custody/${id}/receipt?proof=${p.no}`}>{t("إثبات الإرجاع", "Return proof")} {p.no}</Link></li>)}
          </ul>
        </Card>
        <Card title={t("السجل", "Log")}>
          <ul className="max-h-72 space-y-1 overflow-y-auto text-xs">{[...c.log].reverse().map((l, i) => <li key={i}>{fmtDate(l.at, lang, calendar)} · <b>{l.type}</b> {l.note ?? ""} <span className="text-slate-400">({userName(l.actorId, lang)})</span></li>)}</ul>
        </Card>
      </div>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { fmtDate, fmtMoney } from "@/lib/i18n";
import { users, userName } from "@/lib/directory";
import * as L from "@/lib/modules/licenses";
import { contracts, licSettings } from "@/lib/modules/vendors";
import { PageHeader, Card, Badge, Req, Field, KV, Stat } from "@/components/ui";
import { LicTabs } from "../../_parts/LicTabs";

export default async function PlanPage({ params, searchParams }: { params: { planId: string }; searchParams: { show?: string } }) {
  await syncDb();
  const user = requireUser("license.view");
  const { t, lang, calendar } = i18n();
  const p = L.getPlan(params.planId);
  if (!p) notFound();
  const back = `/licenses/register/${p.id}`;
  const c = L.planCounts(p.id);
  const cost = L.planCost(p.id);
  const usage = L.usageSummary(p.id);
  const canCost = can(user, "license.cost.view");
  const canAssign = can(user, "license.assign");
  const canKey = L.canExplicit(user, "license.key.view");
  const as = L.assignments().filter((a) => a.planId === p.id && (searchParams.show === "all" || a.status !== "active" || a.userId)).sort((a, b) => (b.lastUpdateAt ?? "").localeCompare(a.lastUpdateAt ?? ""));
  const activeCount = L.assignments().filter((a) => a.planId === p.id && a.status === "active").length;
  const today = new Date().toISOString().slice(0, 10);

  async function saveEnt(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => L.saveEntitlement(u, { id: str(fd, "id") || undefined, planId: params.planId, contractId: str(fd, "contractId") || undefined, subscriptionNo: str(fd, "subscriptionNo"), quantity: num(fd, "quantity"),
      unitCost: num(fd, "unitCost"), currency: str(fd, "currency"), billingCycle: str(fd, "billingCycle") as any, taxPct: num(fd, "taxPct"), discountPct: num(fd, "discountPct"), startDate: str(fd, "startDate"),
      endDate: str(fd, "endDate") || undefined, usageScope: str(fd, "usageScope"), invoiceRef: str(fd, "invoiceRef") || undefined, documentRef: str(fd, "documentRef") }), t("تم الحفظ", "Saved"));
  }
  async function suspend(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.setSuspended(u, str(fd, "id"), str(fd, "s") === "1", str(fd, "reason")), t("تم", "Done")); }
  async function setKey(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.setActivationKey(u, str(fd, "id"), str(fd, "key")), t("تم تخزين المفتاح مشفرًا", "Key stored encrypted")); }
  async function verify(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.verifyAllocation(u, str(fd, "id"), { source: str(fd, "source"), success: str(fd, "ok") === "1", error: str(fd, "error") }), t("تم", "Done")); }
  async function confirm(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.confirmRevoke(u, str(fd, "id"), { source: str(fd, "source"), reusable: fd.get("reusable") === "on" }), t("تم التحقق من الإزالة", "Removal verified")); }
  async function failRev(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.failRevoke(u, str(fd, "id"), str(fd, "error")), t("تم تسجيل الفشل", "Failure logged")); }
  async function revokeReq(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => `/licenses/requests/${L.requestRevoke(u, { assignmentId: str(fd, "id"), transferTo: str(fd, "transferTo") || undefined, effectiveDate: str(fd, "effectiveDate"), reason: str(fd, "reason") }).id}`, t("تم إنشاء الطلب", "Request created"));
  }
  async function changeReq(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => `/licenses/requests/${L.requestPlanChange(u, { assignmentId: str(fd, "id"), toPlanId: str(fd, "toPlanId"), effectiveDate: str(fd, "effectiveDate"), reason: str(fd, "reason") }).id}`, t("تم إنشاء الطلب", "Request created"));
  }
  async function lowUsage(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => `/licenses/requests/${L.requestLowUsageRevoke(u, str(fd, "id")).id}`, t("تم إنشاء طلب إلغاء يتطلب موافقة", "Revoke request created (approval required)")); }
  async function direct(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => L.allocateDirect(u, { planId: params.planId, userId: str(fd, "userId") || undefined, assetTag: str(fd, "assetTag") || undefined, reason: str(fd, "reason"), providerRef: str(fd, "providerRef") }), t("تم التخصيص – بانتظار التحقق", "Allocated – pending verification"));
  }
  const otherPlans = L.plans().filter((x) => x.id !== p.id && x.status === "published");
  return (
    <div>
      <PageHeader code="13" title={L.planLabel(p.id, lang)} subtitle={`${p.unit} · ${p.billingCycle} · ${p.calcRule} · v${p.version} · ${p.status}`} />
      <LicTabs t={t} active="register" />
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label={t("سارية", "Valid")} value={c.valid} hint={`${t("مشتراة", "purchased")} ${c.purchased} · ${t("منتهية", "expired")} ${c.expired} · ${t("موقوفة", "suspended")} ${c.suspended}`} />
        <Stat label={t("مخصصة", "Assigned")} value={c.assigned} hint={`${c.pendingRevoke} ${t("قيد الإلغاء", "pending removal")}`} />
        <Stat label={t("محجوزة", "Reserved")} value={c.reserved} />
        <Stat label={t("متاحة", "Available")} value={c.available} tone={c.available ? "green" : "red"} hint={c.consumed ? `${c.consumed} ${t("مستهلكة غير قابلة لإعادة الاستخدام", "consumed (non-reusable)")}` : undefined} />
        <Stat label={t("نسبة التخصيص", "Allocation")} value={c.valid ? `${L.allocationPct(c)}%` : "—"} />
        <Stat label={t("الاستخدام الفعلي", "Actual usage")} value={usage.usagePct === null ? t("غير متاح", "Not available") : `${usage.usagePct}%`} hint={`${usage.unused} ${t("غير مستخدم", "unused")} · ${usage.unknown} ${t("بلا بيانات", "no data")}`} />
      </div>
      <Req ids="BR-13-06 · BR-13-07 · BR-13-31" />
      {canCost && (
        <Card className="mt-3" title={<>{t("التكلفة", "Cost")}<Req ids="BR-13-27" /></>}>
          <KV items={[[t("شهري", "Monthly"), fmtMoney(cost.monthly, "SAR", lang)], [t("سنوي", "Annual"), fmtMoney(cost.annual, "SAR", lang)], [t("تكلفة المقعد شهريًا", "Seat cost / month"), fmtMoney(cost.seatMonthly, "SAR", lang)], [t("فعلي (مفوتر) / تقديري", "Actual (invoiced) / estimated"), `${fmtMoney(cost.actualMonthly, "SAR", lang)} / ${fmtMoney(cost.estimatedMonthly, "SAR", lang)}`], [t("لمرة واحدة (دائم)", "One-time (perpetual)"), fmtMoney(cost.oneTime, "SAR", lang)], [t("أساس التحويل", "FX basis"), JSON.stringify(licSettings().fxRates)]]} />
        </Card>
      )}
      <Card className="mt-4" title={<>{t("الاستحقاقات", "Entitlements")}<Req ids="BR-13-04 · BR-13-08 · BR-13-28" /></>}>
        {L.entitlements().filter((e) => e.planId === p.id).map((e) => (
          <details key={e.id} className="mb-2 rounded border border-slate-200 p-2">
            <summary className="cursor-pointer text-sm"><b>{e.subscriptionNo}</b> · {e.quantity} · {fmtDate(e.endDate, lang, calendar, false)} · <Badge tone={L.isExpired(e) ? "breached" : e.suspended ? "warning" : "ok"}>{L.isExpired(e) ? "expired" : e.suspended ? "suspended" : "valid"}</Badge> {e.hasKey && <Badge tone="neutral">key</Badge>}</summary>
            {can(user, "license.manage") && (
              <form action={saveEnt} className="mt-2 grid gap-2 sm:grid-cols-4">
                <input type="hidden" name="id" value={e.id} />
                <EntFields t={t} e={e} canCost={canCost} />
                <div className="flex items-end"><button className="btn-primary btn-sm">{t("حفظ (مع سجل التغيير)", "Save (history kept)")}</button></div>
              </form>
            )}
            {can(user, "license.manage") && (
              <form action={suspend} className="mt-2 flex gap-2"><input type="hidden" name="id" value={e.id} /><input type="hidden" name="s" value={e.suspended ? "0" : "1"} /><input name="reason" className="input max-w-xs" placeholder={t("السبب", "Reason")} required /><button className="btn-secondary btn-sm">{e.suspended ? t("استئناف", "Resume") : t("إيقاف", "Suspend")}</button></form>
            )}
            {canKey && (
              <div className="mt-2 flex flex-wrap gap-2">
                <form action={setKey} className="flex gap-2"><input type="hidden" name="id" value={e.id} /><input name="key" type="password" className="input max-w-xs" placeholder={t("مفتاح التفعيل", "Activation key")} /><button className="btn-secondary btn-sm">{t("تخزين مشفر", "Store encrypted")}</button></form>
                {e.hasKey && <Link className="btn-warn btn-sm" href={`${back}/key/${e.id}`}>{t("كشف المفتاح (يُسجل)", "Reveal key (audited)")}</Link>}
              </div>
            )}
            <ul className="mt-2 text-xs text-slate-500">{e.history.map((h, i) => <li key={i}>{fmtDate(h.at, lang, calendar)} · {userName(h.byId, lang)} · {h.change} · {JSON.stringify(h.before)} → {JSON.stringify(h.after)} {h.documentRef}</li>)}</ul>
          </details>
        ))}
        {can(user, "license.manage") && (
          <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-brand-600">{t("+ استحقاق جديد (يتطلب مستندًا موثقًا)", "+ New entitlement (documented)")}</summary>
            <form action={saveEnt} className="mt-2 grid gap-2 sm:grid-cols-4"><EntFields t={t} canCost /><div className="flex items-end"><button className="btn-primary btn-sm">{t("إضافة", "Add")}</button></div></form>
          </details>
        )}
      </Card>
      {can(user, "license.allocate.direct") && p.status === "published" && (
        <Card className="mt-4" title={<>{t("تخصيص مباشر وفق السياسة", "Direct allocation by policy")}<Req ids="Flow 26" /></>}>
          <form action={direct} className="grid gap-2 sm:grid-cols-5">
            {p.unit === "per_device" ? <input name="assetTag" className="input" placeholder={t("رقم الأصل", "Asset tag")} required /> : (
              <select name="userId" className="input">{users().filter((x) => x.status === "active").map((x) => <option key={x.id} value={x.id}>{lang === "ar" ? x.nameAr : x.nameEn}</option>)}</select>
            )}
            <input name="providerRef" className="input" placeholder={t("مرجع التنفيذ", "Provider ref")} required />
            <input name="reason" className="input" placeholder={t("السبب", "Reason")} required />
            <button className="btn-primary">{t("تخصيص", "Allocate")}</button>
          </form>
        </Card>
      )}
      <Card className="mt-4" title={<>{t("التخصيصات والسجل", "Allocations & history")}<Req ids="BR-13-17 · BR-13-19 · BR-13-20 · BR-13-32" /></>}>
        <p className="mb-2 text-xs text-slate-500">{searchParams.show === "all" ? <Link className="link" href={back}>{t("إخفاء النشطة المجهولة", "Hide synthetic active rows")}</Link> : <Link className="link" href={`${back}?show=all`}>{t(`عرض كل ${activeCount} تخصيص نشط`, `Show all ${activeCount} active allocations`)}</Link>}</p>
        <div className="overflow-x-auto"><table className="table">
          <thead><tr><th>ID</th><th>{t("الموظف/الأصل", "Employee / asset")}</th><th>{t("الحالة", "Status")}</th><th>{t("الاستخدام", "Usage")}</th><th>{t("التفاصيل", "Details")}</th><th>{t("الإجراءات", "Actions")}</th></tr></thead>
          <tbody>{as.slice(0, 200).map((a) => (
            <tr key={a.id}>
              <td className="font-mono text-xs">{a.id}{a.requestId && <div><Link className="link" href={`/licenses/requests/${a.requestId}`}>{a.requestId}</Link></div>}</td>
              <td>{a.userId ? userName(a.userId, lang) : ""} {a.employeeNo ?? a.assetTag}</td>
              <td><Badge>{a.status}</Badge>{a.failures.length > 0 && <div className="text-xs text-red-600">{a.failures.at(-1)!.phase}: {a.failures.at(-1)!.error}</div>}</td>
              <td className="text-xs">{a.status === "active" ? (L.usageClass(a) === "unknown" ? t("غير متاح", "Not available") : L.usageClass(a)) : "—"}</td>
              <td className="text-xs">{a.providerRef} {a.verificationSource && `· ${a.verificationSource}`} {a.revokeReason && `· ${t("سبب الإلغاء", "revoke")}: ${a.revokeReason}`}<details><summary className="cursor-pointer text-slate-400">{t("السجل", "History")}</summary>{a.history.map((h, i) => <div key={i}>{fmtDate(h.at, lang, calendar)} {h.event} {h.note} ({userName(h.byId, lang)})</div>)}</details></td>
              <td className="min-w-[16rem]">
                {canAssign && a.status === "pending_verification" && (
                  <form action={verify} className="flex flex-wrap gap-1"><input type="hidden" name="id" value={a.id} /><input name="source" className="input w-32" placeholder={t("مصدر التحقق", "Source")} required /><input name="error" className="input w-28" placeholder={t("خطأ (عند الفشل)", "Error if failed")} />
                    <button name="ok" value="1" className="btn-primary btn-sm">{t("تم التحقق", "Verified")}</button><button name="ok" value="0" className="btn-danger btn-sm">{t("فشل", "Failed")}</button></form>
                )}
                {canAssign && a.status === "revoke_pending" && (
                  <div className="space-y-1">
                    <form action={confirm} className="flex flex-wrap gap-1"><input type="hidden" name="id" value={a.id} /><input name="source" className="input w-32" placeholder={t("مصدر التحقق", "Source")} required /><label className="text-xs"><input type="checkbox" name="reusable" defaultChecked={p.reusable} disabled={!p.reusable} /> {t("قابل لإعادة الاستخدام", "Reusable")}</label><button className="btn-primary btn-sm">{t("تأكيد الإزالة", "Confirm removal")}</button></form>
                    <form action={failRev} className="flex gap-1"><input type="hidden" name="id" value={a.id} /><input name="error" className="input w-40" placeholder={t("الخطأ", "Error")} required /><button className="btn-danger btn-sm">{t("فشل التنفيذ", "Execution failed")}</button></form>
                  </div>
                )}
                {canAssign && a.status === "active" && (
                  <details><summary className="cursor-pointer text-xs text-brand-600">{t("إلغاء / نقل / تغيير خطة", "Revoke / transfer / change plan")}</summary>
                    <form action={revokeReq} className="mt-1 space-y-1"><input type="hidden" name="id" value={a.id} />
                      <select name="transferTo" className="input"><option value="">{t("إلغاء فقط", "Revoke only")}</option>{users().filter((x) => x.status === "active").map((x) => <option key={x.id} value={x.id}>{t("نقل إلى", "Transfer to")} {lang === "ar" ? x.nameAr : x.nameEn}</option>)}</select>
                      <input type="date" name="effectiveDate" className="input" defaultValue={today} /><input name="reason" className="input" placeholder={t("السبب", "Reason")} required /><button className="btn-secondary btn-sm">{t("طلب (يتطلب موافقة)", "Request (needs approval)")}</button></form>
                    {a.userId && <form action={changeReq} className="mt-1 space-y-1"><input type="hidden" name="id" value={a.id} />
                      <select name="toPlanId" className="input">{otherPlans.map((x) => <option key={x.id} value={x.id}>{L.planLabel(x.id, lang)} ({t("فرق سنوي", "annual Δ")} {Math.round((L.annualSeatCost(x.id) ?? 0) - (L.annualSeatCost(p.id) ?? 0))} SAR)</option>)}</select>
                      <input type="date" name="effectiveDate" className="input" defaultValue={today} /><input name="reason" className="input" placeholder={t("السبب", "Reason")} required /><button className="btn-secondary btn-sm">{t("ترقية/تخفيض", "Upgrade/downgrade")}</button></form>}
                    {L.usageClass(a) === "unused" && <form action={lowUsage} className="mt-1"><input type="hidden" name="id" value={a.id} /><button className="btn-warn btn-sm">{t("طلب إلغاء لانخفاض الاستخدام", "Request low-usage revoke")}</button></form>}
                  </details>
                )}
              </td>
            </tr>))}
          </tbody>
        </table></div>
      </Card>
      <Card className="mt-4" title={<>{t("إصدارات إعداد الخطة", "Plan configuration versions")}<Req ids="BR-13-12" /></>}>
        <ul className="text-xs">{p.history.map((h) => <li key={h.version}>v{h.version} · {fmtDate(h.at, lang, calendar)} · {userName(h.byId, lang)} · {h.snapshot.listUnitCost} {h.snapshot.currency} · {h.snapshot.status}</li>)}</ul>
      </Card>
    </div>
  );

  function EntFields({ t, e, canCost }: { t: (a: string, b: string) => string; e?: L.Entitlement; canCost: boolean }) {
    return (
      <>
        <Field label={t("رقم الاشتراك", "Subscription no.")}><input name="subscriptionNo" className="input" defaultValue={e?.subscriptionNo} required /></Field>
        <Field label={t("العقد", "Contract")}><select name="contractId" className="input" defaultValue={e?.contractId ?? ""}><option value="">—</option>{contracts().map((c) => <option key={c.id} value={c.id}>{c.number}</option>)}</select></Field>
        <Field label={t("الكمية", "Quantity")}><input type="number" name="quantity" className="input" defaultValue={e?.quantity ?? 0} min={0} /></Field>
        <Field label={t("نطاق الاستخدام", "Usage scope")}><input name="usageScope" className="input" defaultValue={e?.usageScope} /></Field>
        {canCost ? <>
          <Field label={t("سعر الوحدة للدورة", "Unit cost per cycle")}><input type="number" step="0.01" name="unitCost" className="input" defaultValue={e?.unitCost ?? 0} /></Field>
          <Field label={t("العملة", "Currency")}><select name="currency" className="input" defaultValue={e?.currency ?? "SAR"}>{(licSettings().currencies ?? []).map((x: string) => <option key={x}>{x}</option>)}</select></Field>
          <Field label={t("الضريبة %", "Tax %")}><input type="number" name="taxPct" className="input" defaultValue={e?.taxPct ?? 15} /></Field>
          <Field label={t("الخصم %", "Discount %")}><input type="number" name="discountPct" className="input" defaultValue={e?.discountPct ?? 0} /></Field>
        </> : <><input type="hidden" name="unitCost" value={e?.unitCost ?? 0} /><input type="hidden" name="currency" value={e?.currency ?? "SAR"} /><input type="hidden" name="taxPct" value={e?.taxPct ?? 15} /><input type="hidden" name="discountPct" value={e?.discountPct ?? 0} /></>}
        <Field label={t("دورة الفوترة", "Billing cycle")}><select name="billingCycle" className="input" defaultValue={e?.billingCycle ?? p!.billingCycle}><option>monthly</option><option>annual</option><option>perpetual</option></select></Field>
        <Field label={t("البداية", "Start")}><input type="date" name="startDate" className="input" defaultValue={e?.startDate?.slice(0, 10)} required /></Field>
        <Field label={t("النهاية", "End")}><input type="date" name="endDate" className="input" defaultValue={e?.endDate?.slice(0, 10)} /></Field>
        <Field label={t("مرجع الفاتورة ERP", "ERP invoice ref")}><input name="invoiceRef" className="input" defaultValue={e?.invoiceRef} /></Field>
        <Field label={t("مستند الاستحقاق (لزيادة الرصيد)", "Entitlement document (to increase)")}><input name="documentRef" className="input" /></Field>
      </>
    );
  }
}

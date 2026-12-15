import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import { departments, branches } from "@/lib/directory";
import * as L from "@/lib/modules/licenses";
import { vendors, licSettings } from "@/lib/modules/vendors";
import { templates } from "@/lib/modules/catalog";
import { approvalRules } from "@/lib/modules/approvals";
import { PageHeader, Card, Badge, Req, Field, Notice } from "@/components/ui";
import { LicTabs } from "../_parts/LicTabs";

const multi = (fd: FormData, k: string) => fd.getAll(k).filter((x) => typeof x === "string" && x) as string[];

export default async function CatalogAdmin({ searchParams }: { searchParams: { plan?: string } }) {
  await syncDb();
  const user = requireUser("license.view");
  const { t, lang } = i18n();
  const manage = can(user, "license.catalog.manage");
  const back = "/licenses/catalog";
  const s = licSettings();
  const editing = L.getPlan(searchParams.plan);
  async function product(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.saveProduct(u, { vendorId: str(fd, "vendorId"), name: str(fd, "name"), nameAr: str(fd, "nameAr"), category: str(fd, "category") }), t("تم إنشاء المنتج", "Product created")); }
  async function prodToggle(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.setProductActive(u, str(fd, "id"), str(fd, "a") === "1"), t("تم", "Done")); }
  async function plan(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => { L.savePlan(u, {
      id: str(fd, "id") || undefined, productId: str(fd, "productId"), name: str(fd, "name"), nameAr: str(fd, "nameAr"), unit: str(fd, "unit") as any, billingCycle: str(fd, "billingCycle") as any,
      meteringUnit: str(fd, "meteringUnit"), listUnitCost: num(fd, "listUnitCost"), currency: str(fd, "currency"), calcRule: str(fd, "calcRule"), reorderThreshold: num(fd, "reorderThreshold"),
      allowMultiple: fd.get("allowMultiple") === "on", reusable: fd.get("reusable") === "on", conflictsWith: multi(fd, "conflictsWith"),
      eligibility: { subjectTypes: multi(fd, "subjectTypes") as any, departmentIds: multi(fd, "departmentIds"), branchIds: multi(fd, "branchIds") } }); return back; }, t("تم حفظ الخطة (مسودة/إصدار جديد)", "Plan saved (draft / new version)"));
  }
  async function publish(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.publishPlan(u, str(fd, "id")), t("تم النشر – تظهر الخطة في نماذج الطلب", "Published – the plan now appears in request forms")); }
  async function disable(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.disablePlan(u, str(fd, "id")), t("تم التعطيل للتخصيص الجديد", "Disabled for new allocation")); }
  async function del(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.deletePlan(u, str(fd, "id")), t("تم الحذف", "Deleted")); }
  async function settings(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => L.saveLicSettings(u, {
      currencies: str(fd, "currencies").split(/[\s,]+/).filter(Boolean), meteringUnits: str(fd, "meteringUnits").split(/[\s,]+/).filter(Boolean),
      renewalAlertDays: str(fd, "renewalAlertDays").split(/[\s,]+/).map(Number).filter((n) => n > 0), escalationDays: num(fd, "escalationDays"), reservationHours: num(fd, "reservationHours"),
      staleDataHours: num(fd, "staleDataHours"), measurementDays: num(fd, "measurementDays"), unusedDays: num(fd, "unusedDays"), costAllocationRule: str(fd, "costAllocationRule"),
      fxRates: JSON.parse(str(fd, "fxRates") || "{}"), units: JSON.parse(str(fd, "units")), billingCycles: JSON.parse(str(fd, "billingCycles")), modelFields: JSON.parse(str(fd, "modelFields")),
    }), t("تم حفظ الإعدادات (إصدار جديد)", "Settings saved (new version)"));
  }
  async function onboarding(fd: FormData) { "use server"; const { t } = i18n(); await run(back, (u) => L.saveOnboardingTemplate(u, { nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), departmentId: str(fd, "departmentId"), jobTitle: str(fd, "jobTitle"), planIds: multi(fd, "planIds") }), t("تم", "Done")); }
  async function reqType(fd: FormData) {
    "use server"; const { t } = i18n();
    await run(back, (u) => { L.createLicenseRequestType(u, { key: str(fd, "key"), nameAr: str(fd, "nameAr"), nameEn: str(fd, "nameEn"), action: str(fd, "action") as any, audienceRoles: multi(fd, "roles"), approverGroups: multi(fd, "groups"), lineManager: fd.get("lm") === "on" }); }, t("تم إنشاء نوع الطلب ونشره", "Request type created and published"));
  }
  const types = Object.entries(s.requestTypes ?? {}) as [string, string][];
  return (
    <div>
      <PageHeader code="13" title={t("كتالوج التراخيص والإعدادات", "License catalog & settings")} subtitle={t("مورد/منتج ← خطة واستحقاق ← نموذج وموافقات ← تحقق/معاينة ← نشر", "Vendor/product → plan & entitlement → form & approvals → validate/preview → publish")} />
      <LicTabs t={t} active="catalog" />
      {!manage && <Notice>{t("عرض فقط – إعداد الكتالوج يتطلب صلاحية منفصلة.", "Read-only – catalog setup requires a separate permission.")}</Notice>}
      <Card title={<>{t("المنتجات والخطط", "Products & plans")}<Req ids="BR-13-09 · BR-13-10 · BR-13-12 · Flow 36" /></>}>
        {L.products().map((pr) => (
          <div key={pr.id} className="mb-3 rounded border border-slate-200 p-3">
            <div className="flex items-center justify-between">
              <div className="font-semibold">{lang === "ar" ? pr.nameAr : pr.name} <span className="text-xs text-slate-400">{vendors().find((v) => v.id === pr.vendorId)?.name} · {pr.category}</span> {!pr.active && <Badge tone="inactive">{t("معطل", "Disabled")}</Badge>}</div>
              {manage && <form action={prodToggle}><input type="hidden" name="id" value={pr.id} /><input type="hidden" name="a" value={pr.active ? "0" : "1"} /><button className="btn-secondary btn-sm">{pr.active ? t("تعطيل", "Disable") : t("تفعيل", "Enable")}</button></form>}
            </div>
            <table className="table mt-2"><tbody>{L.plans().filter((p) => p.productId === pr.id).map((p) => {
              const errs = L.validatePlan(p);
              return (
                <tr key={p.id}>
                  <td><Link className="link" href={`/licenses/register/${p.id}`}>{lang === "ar" ? p.nameAr : p.name}</Link> <span className="text-xs text-slate-400">v{p.version}</span></td>
                  <td className="text-xs">{p.unit} · {p.billingCycle} · {p.listUnitCost} {p.currency} · {p.reusable ? t("قابل لإعادة الاستخدام", "reusable") : t("غير قابل لإعادة الاستخدام", "non-reusable")}{p.allowMultiple ? " · multi" : ""}</td>
                  <td className="text-xs">{t("مؤهل", "Eligible")}: {p.eligibility.subjectTypes.join("/")} {p.eligibility.departmentIds.join(",")} {p.eligibility.branchIds.join(",")}{p.conflictsWith.length ? ` · ${t("يتعارض مع", "conflicts")}: ${p.conflictsWith.join(",")}` : ""}</td>
                  <td><Badge tone={p.status === "published" ? "published" : p.status === "draft" ? "draft" : "retired"}>{p.status}</Badge>{p.status === "draft" && errs.length > 0 && <div className="text-xs text-red-600">{errs.join("; ")}</div>}</td>
                  <td className="whitespace-nowrap">{manage && <>
                    <Link className="btn-secondary btn-sm me-1" href={`${back}?plan=${p.id}#plan`}>{t("تعديل", "Edit")}</Link>
                    {p.status !== "published" && <form action={publish} className="inline"><input type="hidden" name="id" value={p.id} /><button className="btn-primary btn-sm me-1">{t("نشر", "Publish")}</button></form>}
                    {p.status === "published" && <form action={disable} className="inline"><input type="hidden" name="id" value={p.id} /><button className="btn-secondary btn-sm me-1">{t("تعطيل", "Disable")}</button></form>}
                    {p.status === "draft" && <form action={del} className="inline"><input type="hidden" name="id" value={p.id} /><button className="btn-danger btn-sm">{t("حذف", "Delete")}</button></form>}
                  </>}</td>
                </tr>
              );
            })}</tbody></table>
          </div>
        ))}
      </Card>
      {manage && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title={t("منتج جديد", "New product")}>
            <form action={product} className="grid gap-2 sm:grid-cols-2">
              <Field label={t("المورد", "Vendor")}><select name="vendorId" className="input">{vendors().filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
              <Field label={t("الفئة", "Category")}><input name="category" className="input" /></Field>
              <Field label="Name (EN)"><input name="name" className="input" required /></Field>
              <Field label="الاسم (AR)"><input name="nameAr" className="input" required /></Field>
              <div><button className="btn-primary">{t("إنشاء", "Create")}</button></div>
            </form>
          </Card>
          <Card title={<span id="plan">{editing ? `${t("تعديل الخطة", "Edit plan")} ${editing.id} (v${editing.version} → v${editing.version + 1})` : t("خطة جديدة (مسودة)", "New plan (draft)")}</span>}>
            <form action={plan} className="grid gap-2 sm:grid-cols-2">
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label={t("المنتج", "Product")}><select name="productId" className="input" defaultValue={editing?.productId}>{L.products().map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              <Field label="Name (EN)"><input name="name" className="input" defaultValue={editing?.name} required /></Field>
              <Field label="الاسم (AR)"><input name="nameAr" className="input" defaultValue={editing?.nameAr} required /></Field>
              <Field label={t("نموذج الترخيص", "License model")}><select name="unit" className="input" defaultValue={editing?.unit}>{(s.units ?? []).map((u: any) => <option key={u.key} value={u.key}>{lang === "ar" ? u.ar : u.en}</option>)}</select></Field>
              <Field label={t("دورة الفوترة", "Billing cycle")}><select name="billingCycle" className="input" defaultValue={editing?.billingCycle}>{(s.billingCycles ?? []).map((u: any) => <option key={u.key} value={u.key}>{lang === "ar" ? u.ar : u.en}</option>)}</select></Field>
              <Field label={t("وحدة القياس", "Metering unit")}><select name="meteringUnit" className="input" defaultValue={editing?.meteringUnit}>{(s.meteringUnits ?? []).map((u: string) => <option key={u}>{u}</option>)}</select></Field>
              <Field label={t("سعر القائمة للدورة", "List cost per cycle")}><input type="number" step="0.01" name="listUnitCost" className="input" defaultValue={editing?.listUnitCost ?? 0} /></Field>
              <Field label={t("العملة", "Currency")}><select name="currency" className="input" defaultValue={editing?.currency}>{(s.currencies ?? []).map((u: string) => <option key={u}>{u}</option>)}</select></Field>
              <Field label={t("قاعدة الاحتساب", "Calculation rule")}><input name="calcRule" className="input" defaultValue={editing?.calcRule} /></Field>
              <Field label={t("حد إعادة الطلب", "Reorder limit")}><input type="number" name="reorderThreshold" className="input" defaultValue={editing?.reorderThreshold ?? 0} /></Field>
              <Field label={t("مؤهل لـ", "Eligible for")}><select multiple name="subjectTypes" className="input" defaultValue={editing?.eligibility.subjectTypes ?? ["employee"]}><option value="employee">{t("موظف", "Employee")}</option><option value="device">{t("جهاز", "Device")}</option></select></Field>
              <Field label={t("الإدارات المؤهلة (فارغ = الكل)", "Eligible departments (empty = all)")}><select multiple name="departmentIds" className="input" defaultValue={editing?.eligibility.departmentIds}>{departments().map((d) => <option key={d.id} value={d.id}>{lang === "ar" ? d.nameAr : d.nameEn}</option>)}</select></Field>
              <Field label={t("المواقع المؤهلة", "Eligible locations")}><select multiple name="branchIds" className="input" defaultValue={editing?.eligibility.branchIds}>{branches().map((d) => <option key={d.id} value={d.id}>{lang === "ar" ? d.nameAr : d.nameEn}</option>)}</select></Field>
              <Field label={t("خطط متعارضة", "Conflicting plans")}><select multiple name="conflictsWith" className="input" defaultValue={editing?.conflictsWith}>{L.plans().filter((p) => p.id !== editing?.id).map((p) => <option key={p.id} value={p.id}>{L.planLabel(p.id, lang)}</option>)}</select></Field>
              <label className="text-sm"><input type="checkbox" name="allowMultiple" defaultChecked={editing?.allowMultiple} /> {t("السماح بتخصيص متعدد", "Allow multiple assignment")}</label>
              <label className="text-sm"><input type="checkbox" name="reusable" defaultChecked={editing?.reusable ?? true} /> {t("المقعد قابل لإعادة الاستخدام", "Seat is reusable")}</label>
              <div><button className="btn-primary">{t("حفظ", "Save")}</button></div>
            </form>
          </Card>
          <Card title={<>{t("الإعدادات (بدون برمجة، بإصدارات)", "Settings (no code, versioned)")}<Req ids="BR-13-11" /></>}>
            <form action={settings} className="grid gap-2 sm:grid-cols-2">
              <Field label={t("العملات", "Currencies")}><input name="currencies" className="input" defaultValue={(s.currencies ?? []).join(",")} /></Field>
              <Field label={t("أسعار التحويل JSON", "FX rates JSON")}><input name="fxRates" className="input font-mono text-xs" defaultValue={JSON.stringify(s.fxRates)} /></Field>
              <Field label={t("وحدات القياس", "Metering units")}><input name="meteringUnits" className="input" defaultValue={(s.meteringUnits ?? []).join(",")} /></Field>
              <Field label={t("فترات تنبيه التجديد", "Renewal alert days")}><input name="renewalAlertDays" className="input" defaultValue={(s.renewalAlertDays ?? []).join(",")} /></Field>
              <Field label={t("أيام التصعيد", "Escalation days")}><input type="number" name="escalationDays" className="input" defaultValue={s.escalationDays} /></Field>
              <Field label={t("مهلة الحجز (ساعات)", "Reservation deadline (hours)")}><input type="number" name="reservationHours" className="input" defaultValue={s.reservationHours} /></Field>
              <Field label={t("قِدم البيانات (ساعات)", "Stale data after (hours)")}><input type="number" name="staleDataHours" className="input" defaultValue={s.staleDataHours} /></Field>
              <Field label={t("فترة القياس (أيام)", "Measurement period (days)")}><input type="number" name="measurementDays" className="input" defaultValue={s.measurementDays} /></Field>
              <Field label={t("عدم الاستخدام بعد (أيام)", "Unused after (days)")}><input type="number" name="unusedDays" className="input" defaultValue={s.unusedDays} /></Field>
              <Field label={t("قاعدة توزيع التكلفة", "Cost allocation rule")}><select name="costAllocationRule" className="input" defaultValue={s.costAllocationRule}><option value="per_assigned_seat">per_assigned_seat</option><option value="per_valid_seat">per_valid_seat</option></select></Field>
              <Field label={t("نماذج الترخيص JSON", "License models JSON")}><textarea name="units" rows={3} className="input font-mono text-xs" defaultValue={JSON.stringify(s.units)} /></Field>
              <Field label={t("دورات الفوترة JSON", "Billing cycles JSON")}><textarea name="billingCycles" rows={3} className="input font-mono text-xs" defaultValue={JSON.stringify(s.billingCycles)} /></Field>
              <Field label={t("حقول النموذج لكل نموذج ترخيص JSON", "Form fields per license model JSON")}><textarea name="modelFields" rows={4} className="input font-mono text-xs sm:col-span-2" defaultValue={JSON.stringify(s.modelFields)} /></Field>
              <div><button className="btn-primary">{t("حفظ كإصدار جديد", "Save as new version")}</button> <span className="text-xs text-slate-400">v{s.version}</span></div>
            </form>
          </Card>
          <Card title={<>{t("أنواع طلبات التراخيص", "License request types")}<Req ids="BR-13-15 · page 35" /></>}>
            <ul className="mb-3 text-sm">{types.map(([k, a]) => {
              const tp = templates().find((x) => x.key === k);
              const rules = approvalRules().filter((r) => r.templateKeys.includes(k));
              return <li key={k}><b>{tp ? (lang === "ar" ? tp.nameAr : tp.nameEn) : k}</b> <span className="text-xs">({k} → {a}) {tp?.audienceRoles.length ? tp.audienceRoles.join("/") : t("الجميع", "everyone")} · {rules.map((r) => r.nameEn).join(", ")}</span></li>;
            })}</ul>
            <form action={reqType} className="grid gap-2 sm:grid-cols-2">
              <Field label={t("المفتاح", "Key")}><input name="key" className="input" placeholder="lic-new-..." required /></Field>
              <Field label={t("المسار", "Path")}><select name="action" className="input">{["new", "change", "revoke", "purchase", "renew", "reconcile"].map((a) => <option key={a}>{a}</option>)}</select></Field>
              <Field label="Name (EN)"><input name="nameEn" className="input" required /></Field>
              <Field label="الاسم (AR)"><input name="nameAr" className="input" required /></Field>
              <Field label={t("المصرح لهم (فارغ = الجميع)", "Authorized roles (empty = all)")}><select multiple name="roles" className="input">{["requester", "specialist", "manager", "approver", "admin"].map((r) => <option key={r}>{r}</option>)}</select></Field>
              <Field label={t("مراحل الموافقة", "Approval stages")}><select multiple name="groups" className="input">{["it_manager", "finance", "cyber_security", "executive", "service_owner"].map((r) => <option key={r}>{r}</option>)}</select></Field>
              <label className="text-sm"><input type="checkbox" name="lm" defaultChecked /> {t("المدير المباشر أولاً", "Line manager first")}</label>
              <div><button className="btn-primary">{t("إنشاء ونشر", "Create & publish")}</button></div>
            </form>
          </Card>
          <Card title={<>{t("قوالب التراخيص للتعيين (حسب الوظيفة والإدارة)", "Onboarding licensing templates (by job & department)")}<Req ids="BR-13-21" /></>}>
            <ul className="mb-3 text-sm">{L.onboardingTemplates().map((x) => <li key={x.id}><b>{lang === "ar" ? x.nameAr : x.nameEn}</b> – {x.departmentId || t("كل الإدارات", "all depts")} / {x.jobTitle || t("كل الوظائف", "all jobs")} → {x.planIds.map((p: string) => L.planLabel(p, lang)).join(", ")}</li>)}</ul>
            <form action={onboarding} className="grid gap-2 sm:grid-cols-2">
              <Field label="Name (EN)"><input name="nameEn" className="input" required /></Field>
              <Field label="الاسم (AR)"><input name="nameAr" className="input" required /></Field>
              <Field label={t("الإدارة", "Department")}><select name="departmentId" className="input"><option value="">—</option>{departments().map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}</select></Field>
              <Field label={t("المسمى الوظيفي", "Job title")}><input name="jobTitle" className="input" /></Field>
              <Field label={t("الخطط", "Plans")}><select multiple name="planIds" className="input">{L.plans().filter((p) => p.status === "published").map((p) => <option key={p.id} value={p.id}>{L.planLabel(p.id, lang)}</option>)}</select></Field>
              <div><button className="btn-primary">{t("إضافة", "Add")}</button></div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

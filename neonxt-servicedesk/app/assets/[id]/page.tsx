import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str, num } from "@/lib/session";
import { can } from "@/lib/rbac";
import {
  activeFields, assetHistory, assetVendors, completeMaintenance, getAsset, getAssetType, inspectAsset, isAvailableForHandover, maintenanceRecords,
  markLost, openMaintenance, retireAsset, updateAsset, CONDITIONS, al, type Condition,
} from "@/lib/modules/assets";
import { holdersOf } from "@/lib/modules/custody";
import { attachmentsOf, saveAttachment } from "@/lib/modules/attachments";
import { branches, getBranch, userName } from "@/lib/directory";
import { fmtDate, fmtMoney } from "@/lib/i18n";
import { PageHeader, Card, KV, Req, Empty, Field, Notice } from "@/components/ui";
import { SBadge, tr } from "../_shared";

export default async function AssetDetail({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser("asset.view");
  const { t, lang, calendar } = i18n();
  const a = getAsset(params.id);
  if (!a) notFound();
  const id = a.id;
  const ty = getAssetType(a.typeId)!;
  const L = (x: { nameAr: string; nameEn: string }) => (lang === "ar" ? x.nameAr : x.nameEn);
  const manage = can(user, "asset.manage");
  const back = `/assets/${id}`;
  const mnt = maintenanceRecords().filter((m) => m.assetId === id).sort((x, y) => (x.openedAt < y.openedAt ? 1 : -1));
  const openM = mnt.find((m) => m.status === "Open");
  const holders = holdersOf(id);
  const files = attachmentsOf("asset", id, user);

  async function save(fd: FormData) {
    "use server";
    await run(back, (u) => {
      const ty2 = getAssetType(getAsset(id)!.typeId)!;
      const custom: Record<string, any> = {};
      for (const f of activeFields(ty2)) custom[f.key] = f.type === "checkbox" ? fd.get("c_" + f.key) === "on" : str(fd, "c_" + f.key);
      updateAsset(u, id, {
        tag: str(fd, "tag"), serial: str(fd, "serial"), barcode: str(fd, "barcode"), brand: str(fd, "brand"), model: str(fd, "model"), specs: str(fd, "specs"),
        vendor: str(fd, "vendor"), cost: num(fd, "cost"), purchaseDate: str(fd, "purchaseDate"), warrantyEnd: str(fd, "warrantyEnd"),
        branchId: str(fd, "branchId"), location: str(fd, "location"), subStatus: str(fd, "subStatus"), custom,
      });
    }, tr("تم الحفظ", "Saved"));
  }
  async function openMaint(fd: FormData) {
    "use server";
    await run(back, (u) => { openMaintenance(u, id, { kind: str(fd, "kind") as any, fault: str(fd, "fault"), scheduledAt: str(fd, "scheduledAt"), vendor: str(fd, "vendor"), cost: num(fd, "cost"), parts: str(fd, "parts"), underWarranty: fd.get("underWarranty") === "on", ticketId: str(fd, "ticketId") }); }, tr("تم فتح سجل الصيانة", "Maintenance opened"));
  }
  async function closeMaint(fd: FormData) {
    "use server";
    await run(back, (u) => { completeMaintenance(u, str(fd, "mid"), { result: str(fd, "result") as any, cost: str(fd, "cost") ? num(fd, "cost") : undefined, parts: str(fd, "parts"), note: str(fd, "note") }); }, tr("تم إغلاق الصيانة", "Maintenance completed"));
  }
  async function inspect(fd: FormData) {
    "use server";
    await run(back, (u) => { inspectAsset(u, id, { passed: str(fd, "passed") === "1", condition: str(fd, "condition") as Condition, note: str(fd, "note") }); }, tr("تم تسجيل الفحص", "Inspection recorded"));
  }
  async function lost(fd: FormData) {
    "use server";
    await run(back, (u) => markLost(u, id, str(fd, "reason")), tr("تم التسجيل كمفقود", "Marked as lost"));
  }
  async function retire(fd: FormData) {
    "use server";
    await run(back, (u) => retireAsset(u, id, str(fd, "reason")), tr("تم التكهين", "Asset retired"));
  }
  async function upload(fd: FormData) {
    "use server";
    await run(back, async (u) => {
      const file = fd.get("file");
      if (file instanceof File && file.size > 0) saveAttachment(u, "asset", id, { name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) }, { visibility: "internal" });
    }, tr("تم الرفع", "Uploaded"));
  }

  return (
    <div>
      <PageHeader code="09" title={`${a.tag} · ${L(ty)}`} subtitle={`${a.brand} ${a.model} · ${a.serial}`} actions={<Link href="/assets" className="btn-secondary">{t("السجل", "Register")}</Link>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <SBadge v={a.allocation} lang={lang} /><SBadge v={a.condition} lang={lang} /><SBadge v={a.service} lang={lang} />
        {a.subStatus && <span className="text-xs text-slate-500">{(() => { const s = ty.subStatuses.find((x) => x.key === a.subStatus); return s ? L({ nameAr: s.labelAr, nameEn: s.labelEn }) : a.subStatus; })()}</span>}
        <span className="text-xs text-slate-500">{isAvailableForHandover(a) ? t("✓ متاح للتسليم", "✓ available for handover") : t("غير متاح للتسليم", "not available for handover")}<Req ids="BR-09-14 · BR-09-15" /></span>
      </div>
      {a.retirementReview && <Notice tone="warn">{t("فشل الإصلاح – الأصل بانتظار مراجعة التكهين", "Repair failed – asset is awaiting retirement review")}</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("السجل", "Record")}<Req ids="BR-09-05" /></>}>
          <KV items={[
            [t("الباركود", "Barcode"), a.barcode], [t("المورد", "Vendor"), a.vendor], [t("التكلفة", "Cost"), fmtMoney(a.cost, "SAR", lang)],
            [t("تاريخ الشراء", "Purchase date"), fmtDate(a.purchaseDate, lang, calendar, false)], [t("نهاية الضمان", "Warranty end"), fmtDate(a.warrantyEnd, lang, calendar, false)],
            [t("الفرع", "Branch"), getBranch(a.branchId) ? L(getBranch(a.branchId)!) : a.branchId], [t("الموقع", "Location"), a.location],
            [t("الحائز", "Holder"), a.holderId ? <Link className="link" href={`/custody/${a.custodyId}`}>{userName(a.holderId, lang)} ({a.custodyId})</Link> : "—"],
            [t("المواصفات", "Specs"), a.specs || "—"],
            ...ty.fields.map((f) => [`${lang === "ar" ? f.labelAr : f.labelEn}${ty.disabledFields.includes(f.key) ? " ⦸" : ""}`, String(a.custom?.[f.key] ?? "—")] as [string, string]),
            ...(a.retiredAt ? [[t("تاريخ التكهين", "Retired at"), `${fmtDate(a.retiredAt, lang, calendar)} – ${a.retireReason}`] as [string, string]] : []),
          ]} />
        </Card>
        <Card title={<>{t("الحائزون (الحالي والسابقون)", "Holders (current & previous)")}<Req ids="BR-09-04" /></>}>
          {holders.length === 0 ? <Empty>{t("لم يُسلَّم بعد", "Never handed over")}</Empty> : (
            <table className="table text-sm"><thead><tr><th>{t("العهدة", "Custody")}</th><th>{t("الموظف", "Employee")}</th><th>{t("الحالة", "Status")}</th><th>{t("التسليم", "Handover")}</th><th>{t("الإرجاع", "Returned")}</th></tr></thead>
              <tbody>{holders.map((c) => { const it = c.items.find((i) => i.assetId === id)!; return (
                <tr key={c.id}><td><Link className="link" href={`/custody/${c.id}`}>{c.id}</Link></td><td>{lang === "ar" ? c.employeeSnapshot.nameAr : c.employeeSnapshot.nameEn} ({c.employeeSnapshot.employeeNo})</td>
                  <td><SBadge v={it.returnedAt ? "Returned" : c.status} lang={lang} /></td><td>{fmtDate(c.handoverDate, lang, calendar, false)}</td><td>{fmtDate(it.returnedAt, lang, calendar)}</td></tr>); })}</tbody></table>
          )}
        </Card>
      </div>

      <Card title={<>{t("الصيانة الوقائية والتصحيحية", "Preventive & corrective maintenance")}<Req ids="BR-09-17" /></>} className="mt-4">
        {mnt.length > 0 && (
          <table className="table mb-3 text-sm"><thead><tr><th>#</th><th>{t("النوع", "Kind")}</th><th>{t("العطل", "Fault")}</th><th>{t("المورد", "Vendor")}</th><th>{t("القطع", "Parts")}</th><th>{t("التكلفة", "Cost")}</th><th>{t("ضمان", "Warranty")}</th><th>{t("التذكرة", "Ticket")}</th><th>{t("الحالة/النتيجة", "Status/result")}</th></tr></thead>
            <tbody>{mnt.map((m) => <tr key={m.id}><td>{m.id}<div className="text-xs text-slate-400">{fmtDate(m.openedAt, lang, calendar)}</div></td><td>{al(m.kind, lang)}</td><td>{m.fault}</td><td>{m.vendor ?? "—"}</td><td>{m.parts ?? "—"}</td><td>{fmtMoney(m.cost, "SAR", lang)}</td><td>{m.underWarranty ? "✓" : "—"}</td>
              <td>{m.ticketId ? <Link className="link" href={`/tickets/${m.ticketId}`}>{m.ticketId}</Link> : "—"}</td><td><SBadge v={m.status} lang={lang} /> {m.result ?? ""}</td></tr>)}</tbody></table>
        )}
        {manage && a.service !== "Retired" && (openM ? (
          <form action={closeMaint} className="grid gap-2 sm:grid-cols-5">
            <input type="hidden" name="mid" value={openM.id} />
            <select name="result" className="input"><option value="passed">{t("نجح الإصلاح", "Repair passed")}</option><option value="failed">{t("فشل الإصلاح", "Repair failed")}</option></select>
            <input name="cost" type="number" step="0.01" className="input" placeholder={t("التكلفة النهائية", "Final cost")} />
            <input name="parts" className="input" placeholder={t("القطع", "Parts")} />
            <input name="note" className="input" placeholder={t("النتيجة", "Result note")} />
            <button className="btn-primary">{t("إغلاق الصيانة", "Complete maintenance")}</button>
          </form>
        ) : (a.service !== "Lost" && (
          <form action={openMaint} className="grid gap-2 sm:grid-cols-4">
            <select name="kind" className="input"><option value="corrective">{al("corrective", lang)}</option><option value="preventive">{al("preventive", lang)}</option></select>
            <input name="fault" required className="input sm:col-span-3" placeholder={t("وصف العطل / العمل", "Fault / work description")} />
            <input name="scheduledAt" type="date" className="input" title={t("الموعد", "Schedule")} />
            <select name="vendor" className="input"><option value="">{t("المورد", "Vendor")}</option>{assetVendors().map((v) => <option key={v.id}>{v.name}</option>)}</select>
            <input name="cost" type="number" step="0.01" className="input" placeholder={t("التكلفة التقديرية", "Estimated cost")} />
            <input name="parts" className="input" placeholder={t("القطع", "Parts")} />
            <input name="ticketId" className="input" placeholder={t("رقم التذكرة المرتبطة", "Linked ticket id")} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="underWarranty" defaultChecked={!!a.warrantyEnd && a.warrantyEnd >= new Date().toISOString().slice(0, 10)} />{t("ضمن الضمان", "Under warranty")}</label>
            <button className="btn-primary">{t("فتح صيانة", "Open maintenance")}</button>
          </form>
        )))}
      </Card>

      {manage && a.service !== "Retired" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Card title={<>{t("فحص", "Inspection")}<Req ids="Flow 35" /></>}>
            <form action={inspect} className="space-y-2">
              <select name="passed" className="input"><option value="1">{t("اجتاز الفحص", "Passed")}</option><option value="0">{t("لم يجتز", "Failed")}</option></select>
              <select name="condition" defaultValue={a.condition} className="input">{CONDITIONS.map((c) => <option key={c} value={c}>{al(c, lang)}</option>)}</select>
              <input name="note" className="input" placeholder={t("ملاحظات", "Notes")} />
              <button className="btn-secondary">{t("تسجيل الفحص", "Record inspection")}</button>
            </form>
          </Card>
          <Card title={t("فقدان", "Lost")}>
            <form action={lost} className="space-y-2"><input name="reason" required className="input" placeholder={t("السبب", "Reason")} /><button className="btn-danger">{t("تسجيل كمفقود", "Mark lost")}</button></form>
          </Card>
          <Card title={<>{t("تكهين", "Retire")}<Req ids="BR-09-01" /></>}>
            <form action={retire} className="space-y-2"><input name="reason" required className="input" placeholder={t("سبب نهاية العمر", "End-of-life reason")} /><button className="btn-danger">{t("تكهين (يحفظ السجل)", "Retire (history kept)")}</button></form>
          </Card>
        </div>
      )}

      {manage && a.service !== "Retired" && (
        <form action={save} className="mt-4">
          <Card title={t("تعديل البيانات", "Edit record")}>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label={t("رقم الأصل", "Asset no.")}><input name="tag" defaultValue={a.tag} className="input" /></Field>
              <Field label={t("التسلسلي", "Serial")}><input name="serial" defaultValue={a.serial} className="input" /></Field>
              <Field label={t("الباركود", "Barcode")}><input name="barcode" defaultValue={a.barcode} className="input" /></Field>
              <Field label={t("الماركة", "Brand")}><input name="brand" defaultValue={a.brand} className="input" /></Field>
              <Field label={t("الطراز", "Model")}><input name="model" defaultValue={a.model} className="input" /></Field>
              <Field label={t("المورد", "Vendor")}><input name="vendor" defaultValue={a.vendor} className="input" list="vendors" /></Field>
              <Field label={t("التكلفة", "Cost")}><input name="cost" type="number" step="0.01" defaultValue={a.cost} className="input" /></Field>
              <Field label={t("تاريخ الشراء", "Purchase date")}><input name="purchaseDate" type="date" defaultValue={a.purchaseDate} className="input" /></Field>
              <Field label={t("نهاية الضمان", "Warranty end")}><input name="warrantyEnd" type="date" defaultValue={a.warrantyEnd} className="input" /></Field>
              <Field label={t("الفرع", "Branch")}><select name="branchId" defaultValue={a.branchId} className="input">{branches().map((b) => <option key={b.id} value={b.id}>{L(b)}</option>)}</select></Field>
              <Field label={t("الموقع", "Location")}><input name="location" defaultValue={a.location} className="input" /></Field>
              <Field label={t("حالة فرعية", "Sub-status")}><select name="subStatus" defaultValue={a.subStatus ?? ""} className="input"><option value="">—</option>{ty.subStatuses.filter((s) => s.active).map((s) => <option key={s.key} value={s.key}>{lang === "ar" ? s.labelAr : s.labelEn}</option>)}</select></Field>
              {activeFields(ty).map((f) => (
                <Field key={f.key} label={lang === "ar" ? f.labelAr : f.labelEn}>
                  {f.type === "select" ? <select name={"c_" + f.key} defaultValue={a.custom?.[f.key] ?? ""} className="input"><option value="">—</option>{(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{lang === "ar" ? o.labelAr : o.labelEn}</option>)}</select>
                    : f.type === "checkbox" ? <input type="checkbox" name={"c_" + f.key} defaultChecked={!!a.custom?.[f.key]} />
                    : <input name={"c_" + f.key} defaultValue={a.custom?.[f.key] ?? ""} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} className="input" />}
                </Field>
              ))}
              <label className="block sm:col-span-4"><span className="label">{t("المواصفات", "Specs")}</span><textarea name="specs" defaultValue={a.specs} className="input" /></label>
            </div>
            <datalist id="vendors">{assetVendors().map((v) => <option key={v.id} value={v.name} />)}</datalist>
            <button className="btn-primary mt-3">{t("حفظ", "Save")}</button>
          </Card>
        </form>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={<>{t("السجل الكامل (يشمل الجرد)", "Full history (incl. stocktake)")}<Req ids="BR-09-22 · BR-09-18" /></>}>
          <ul className="max-h-96 space-y-1 overflow-y-auto text-sm">
            {assetHistory(id).map((e) => (
              <li key={e.id} className="border-b border-slate-100 py-1">
                <span className="text-xs text-slate-400">{fmtDate(e.at, lang, calendar)}</span> · <b>{e.type}</b> {e.from && e.to && !e.from.startsWith("{") ? `${al(e.from, lang)} → ${al(e.to, lang)}` : ""} {e.ref && (e.ref.startsWith("CUS") ? <Link className="link" href={`/custody/${e.ref}`}>{e.ref}</Link> : e.ref.startsWith("STK") ? <Link className="link" href={`/assets/stocktake/${e.ref}`}>{e.ref}</Link> : e.ref)} {e.note && <span className="text-slate-500">– {e.note}</span>} <span className="text-xs text-slate-400">({userName(e.actorId, lang)})</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title={t("المستندات (فواتير، ضمان…)", "Documents (invoices, warranty…)")}>
          <ul className="mb-2 text-sm">{files.map((f) => <li key={f.id}><a className="link" href={`/api/attachments/${f.id}`}>{f.fileName}</a> <span className="text-xs text-slate-400">{fmtDate(f.uploadedAt, lang, calendar)}</span></li>)}</ul>
          {manage && <form action={upload} className="flex gap-2"><input type="file" name="file" className="text-sm" /><button className="btn-secondary btn-sm">{t("رفع", "Upload")}</button></form>}
        </Card>
      </div>
    </div>
  );
}

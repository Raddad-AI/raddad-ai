import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can, hasRole } from "@/lib/rbac";
import { approveStocktake, getAsset, recordScan, stocktakes, type Stocktake } from "@/lib/modules/assets";
import { getBranch, userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Req, Stat, Notice } from "@/components/ui";
import { SBadge, tr } from "../../_shared";

const DEFAULT_ACTION: Record<string, Stocktake["settlements"][number]["action"]> = { missing: "mark_lost", location_mismatch: "relocate", status_mismatch: "recover" };

export default async function StocktakeDetail({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser("asset.view");
  const { t, lang, calendar } = i18n();
  const s = stocktakes().find((x) => x.id === params.id);
  if (!s) notFound();
  const id = s.id;
  const back = `/assets/stocktake/${id}`;
  const disc = s.lines.filter((l) => l.result !== "found");
  const count = (r: string) => s.lines.filter((l) => l.result === r).length;
  async function scan(fd: FormData) {
    "use server";
    await run(back, (u) => recordScan(u, id, str(fd, "scan")), tr("تمت مطابقة المسح", "Scan reconciled"));
  }
  async function approve(fd: FormData) {
    "use server";
    await run(back, (u) => {
      const st = stocktakes().find((x) => x.id === id)!;
      const settlements = st.lines.filter((l) => l.result !== "found").map((l, i) => ({ assetId: l.assetId, tag: l.tag, action: (str(fd, `a_${i}`) || "none") as any, reason: str(fd, `r_${i}`) }));
      approveStocktake(u, id, settlements);
    }, tr("تم اعتماد التسويات", "Settlements approved"));
  }
  const manage = can(user, "asset.manage");
  return (
    <div>
      <PageHeader code="09" title={`${t("جرد", "Stocktake")} ${s.id}`} subtitle={`${lang === "ar" ? getBranch(s.branchId)?.nameAr : getBranch(s.branchId)?.nameEn}${s.location ? " / " + s.location : ""} · ${fmtDate(s.startedAt, lang, calendar)}`}
        actions={<><SBadge v={s.status} lang={lang} /><Link href="/assets/stocktake" className="btn-secondary">{t("رجوع", "Back")}</Link></>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6">
        {["found", "missing", "unexpected", "location_mismatch", "holder_mismatch", "status_mismatch"].map((r) => <Stat key={r} label={<SBadge v={r} lang={lang} /> as any} value={count(r)} tone={r === "found" ? "green" : "amber"} />)}
      </div>
      {s.status === "Open" && manage && (
        <form action={scan} className="mb-4">
          <Card title={<>{t("المسح (باركود/QR)", "Scan (barcode/QR)")}<Req ids="BR-09-18" /></>}>
            <p className="mb-2 text-xs text-slate-500">{t("امسح أو اكتب رقم الأصل/الباركود/التسلسلي سطرًا لكل أصل. اختياريًا: «الرقم,الرقم_الوظيفي_للحائز» لمطابقة الحائز.", "Scan or type tag/barcode/serial, one per line. Optional: \"TAG,HOLDER_EMPLOYEE_NO\" to match the holder.")}</p>
            <textarea name="scan" autoFocus className="input min-h-[160px] font-mono text-sm" defaultValue={s.scanned.join("\n")} />
            <button className="btn-primary mt-2">{t("مطابقة", "Reconcile")}</button>
          </Card>
        </form>
      )}
      <form action={approve}>
        <Card title={<>{t("الفروقات والتسويات", "Discrepancies & settlements")}<Req ids="BR-09-18" /></>}>
          {s.status === "Approved" && <Notice tone="ok">{t("اعتمد بواسطة", "Approved by")} {userName(s.approvedById, lang)} · {fmtDate(s.approvedAt, lang, calendar)}</Notice>}
          <table className="table text-sm"><thead><tr><th>{t("الأصل", "Asset")}</th><th>{t("النتيجة", "Result")}</th><th>{t("التفاصيل", "Detail")}</th><th>{t("التسوية", "Settlement")}</th><th>{t("السبب الموثق", "Documented reason")}</th></tr></thead>
            <tbody>{disc.map((l, i) => {
              const st = s.settlements.find((x) => x.tag === l.tag);
              return (
                <tr key={l.tag + i}><td>{l.assetId ? <Link className="link" href={`/assets/${l.assetId}`}>{l.tag}</Link> : l.tag}{l.assetId && <div className="text-xs text-slate-400">{getAsset(l.assetId)?.model}</div>}</td><td><SBadge v={l.result} lang={lang} /></td><td className="text-xs">{l.detail ?? ""}</td>
                  <td>{s.status === "Open" ? (
                    <select name={`a_${i}`} defaultValue={DEFAULT_ACTION[l.result] ?? "none"} className="input" disabled={!l.assetId}>
                      <option value="none">{t("لا إجراء", "No action")}</option><option value="mark_lost">{t("تسجيل مفقود", "Mark lost")}</option><option value="relocate">{t("نقل للموقع", "Relocate here")}</option>
                      <option value="recover">{t("استرداد (فحص)", "Recover (inspect)")}</option><option value="exclude">{t("استبعاد بسبب موثق", "Exclude with reason")}</option>
                    </select>) : st?.action ?? "—"}</td>
                  <td>{s.status === "Open" ? <input name={`r_${i}`} className="input" /> : st?.reason ?? ""}</td></tr>
              );
            })}</tbody></table>
          {s.status === "Open" && manage && hasRole(user, "manager", "admin") && !!s.computedAt && <button className="btn-primary mt-3">{t("اعتماد التسويات", "Approve settlements")}</button>}
          {s.status === "Open" && !hasRole(user, "manager", "admin") && <p className="mt-2 text-xs text-slate-500">{t("الاعتماد للمدير فقط", "Approval requires a manager")}</p>}
        </Card>
      </form>
    </div>
  );
}

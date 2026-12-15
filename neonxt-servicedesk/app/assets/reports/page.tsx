import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n } from "@/lib/session";
import { breakdown, filterAssets, getAssetType, maintenanceReport, al, ALLOCATIONS, CONDITIONS, SERVICES } from "@/lib/modules/assets";
import { custodies } from "@/lib/modules/custody";
import { branches, departments, getBranch, getDept } from "@/lib/directory";
import { fmtMoney } from "@/lib/i18n";
import { PageHeader, Card, Req } from "@/components/ui";

function Table({ title, rows, req }: { title: string; rows: { label: string; count: number; href?: string; extra?: string }[]; req: string }) {
  return (
    <Card title={<>{title}<Req ids={req} /></>}>
      <table className="table text-sm"><tbody>{rows.map((r) => <tr key={r.label}><td>{r.href ? <Link className="link" href={r.href}>{r.label}</Link> : r.label}</td><td className="text-end font-bold">{r.count}</td>{r.extra !== undefined && <td className="text-end text-slate-500">{r.extra}</td>}</tr>)}</tbody></table>
    </Card>
  );
}

export default async function AssetReports() {
  await syncDb();
  const user = requireUser("asset.view");
  const { t, lang } = i18n();
  const all = filterAssets(user, {});
  const L = (x?: { nameAr: string; nameEn: string }) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : "—");
  const by = (k: "allocation" | "service" | "condition", keys: string[]) => { const b = breakdown(all, k); return keys.map((x) => ({ label: al(x, lang), count: b[x] ?? 0, href: `/assets?${k}=${x}` })); };
  const typeB = breakdown(all, "typeId");
  const cus = custodies().filter((c) => c.status !== "Cancelled");
  const group = (key: (c: (typeof cus)[number]) => string, label: (k: string) => string, href: (k: string) => string) => {
    const m: Record<string, { open: number; confirmed: number; pending: number; returned: number }> = {};
    for (const c of cus) { const k = key(c); const r = (m[k] ??= { open: 0, confirmed: 0, pending: 0, returned: 0 }); if (c.status === "Confirmed") r.confirmed++; else if (c.status === "Returned") r.returned++; else r.pending++; }
    return Object.entries(m).map(([k, v]) => ({ label: label(k), count: v.confirmed + v.pending, href: href(k), extra: `${t("مؤكدة", "confirmed")} ${v.confirmed} · ${t("معلقة", "pending")} ${v.pending} · ${t("مُعادة", "returned")} ${v.returned}` }));
  };
  const mr = maintenanceReport(user);
  const costByType: Record<string, number> = {};
  for (const m of mr.rows) { const tid = all.find((a) => a.id === m.assetId)?.typeId ?? "?"; costByType[tid] = (costByType[tid] ?? 0) + m.cost; }
  const proof = { digital: cus.filter((c) => c.confirmation?.method === "digital").length, paper: cus.filter((c) => c.confirmation?.method === "paper").length };
  return (
    <div>
      <PageHeader code="09" title={t("تقارير الأصول والعهد", "Asset & custody reports")} actions={<>
        <Link href="/assets/print" className="btn-secondary">{t("تقرير السجل الشامل (PDF)", "Comprehensive register (PDF)")}</Link>
        <Link href="/custody" className="btn-secondary">{t("تقرير العهد التفصيلي", "Detailed custody report")}</Link></>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Table title={t("حسب حالة التخصيص", "By allocation status")} rows={by("allocation", ALLOCATIONS)} req="BR-09-20" />
        <Table title={t("حسب حالة الخدمة", "By service status")} rows={by("service", SERVICES)} req="BR-09-20" />
        <Table title={t("حسب الحالة المادية", "By physical condition")} rows={by("condition", CONDITIONS)} req="BR-09-20" />
        <Table title={t("حسب النوع", "By type")} rows={Object.entries(typeB).map(([k, v]) => ({ label: L(getAssetType(k)), count: v, href: `/assets?type=${k}` }))} req="BR-09-19" />
        <Table title={t("حسب الفرع", "By branch")} rows={branches().map((b) => ({ label: L(b), count: all.filter((a) => a.branchId === b.id).length, href: `/assets?branch=${b.id}` }))} req="BR-09-19" />
        <Table title={t("تكاليف الصيانة حسب النوع", "Maintenance cost by type")} rows={Object.entries(costByType).map(([k, v]) => ({ label: L(getAssetType(k)), count: mr.rows.filter((m) => all.find((a) => a.id === m.assetId)?.typeId === k).length, extra: fmtMoney(v, "SAR", lang) }))} req="BR-09-20" />
        <Table title={t("العهد حسب الإدارة", "Custody by department")} rows={group((c) => c.employeeSnapshot.departmentId, (k) => L(getDept(k)), (k) => `/custody?department=${k}`)} req="BR-09-19" />
        <Table title={t("العهد حسب الفرع", "Custody by branch")} rows={group((c) => c.employeeSnapshot.branchId, (k) => L(getBranch(k)), (k) => `/custody?branch=${k}`)} req="BR-09-19" />
        <Table title={t("العهد حسب الموقع", "Custody by location")} rows={group((c) => c.location, (k) => k, (k) => `/custody?location=${encodeURIComponent(k)}`)} req="BR-09-19" />
        <Table title={t("العهد حسب الموظف", "Custody by employee")} rows={group((c) => c.employeeId, (k) => { const c = cus.find((x) => x.employeeId === k)!; return `${lang === "ar" ? c.employeeSnapshot.nameAr : c.employeeSnapshot.nameEn} (${c.employeeSnapshot.employeeNo})`; }, (k) => `/custody?employee=${k}`)} req="BR-09-19" />
        <Table title={t("طريقة الإثبات", "Proof method")} rows={[{ label: al("digital", lang), count: proof.digital, href: "/custody?method=digital" }, { label: al("paper", lang), count: proof.paper, href: "/custody?method=paper" }]} req="BR-09-19" />
        <Table title={t("مؤكدة مقابل معلقة", "Confirmed vs pending")} rows={["Confirmed", "Pending", "Reserved", "Returned"].map((s) => ({ label: al(s, lang), count: cus.filter((c) => c.status === s).length, href: `/custody?status=${s}` }))} req="BR-09-19" />
      </div>
      <p className="mt-3 text-xs text-slate-400">{departments().length} {t("إدارة", "departments")} · {t("إجمالي تكاليف الصيانة", "Total maintenance cost")}: {fmtMoney(mr.total, "SAR", lang)}</p>
    </div>
  );
}

import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import { assets, startStocktake, stocktakes } from "@/lib/modules/assets";
import { branches, getBranch, userName } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import { PageHeader, Card, Req, Empty } from "@/components/ui";
import { SBadge, tr } from "../_shared";

export default async function StocktakeList() {
  await syncDb();
  const user = requireUser("asset.view");
  const { t, lang, calendar } = i18n();
  const locs = Array.from(new Set(assets().map((a) => a.location).filter(Boolean))).sort();
  async function start(fd: FormData) {
    "use server";
    await run("/assets/stocktake", (u) => `/assets/stocktake/${startStocktake(u, str(fd, "branchId"), str(fd, "location")).id}`, tr("تم بدء الجرد", "Stocktake started"));
  }
  const list = [...stocktakes()].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  return (
    <div>
      <PageHeader code="09" title={t("الجرد بالباركود / QR", "Stocktake (barcode / QR)")} actions={<Link href="/assets" className="btn-secondary">{t("السجل", "Register")}</Link>} />
      {can(user, "asset.manage") && (
        <form action={start} className="mb-4">
          <Card title={<>{t("بدء جرد لموقع", "Start a stocktake for a location")}<Req ids="BR-09-18" /></>}>
            <div className="flex flex-wrap gap-2">
              <select name="branchId" className="input max-w-xs">{branches().map((b) => <option key={b.id} value={b.id}>{lang === "ar" ? b.nameAr : b.nameEn}</option>)}</select>
              <input name="location" list="locs" className="input max-w-xs" placeholder={t("الموقع (اختياري = كل الفرع)", "Location (optional = whole branch)")} />
              <datalist id="locs">{locs.map((l) => <option key={l} value={l} />)}</datalist>
              <button className="btn-primary">{t("بدء", "Start")}</button>
            </div>
          </Card>
        </form>
      )}
      <Card title={t("عمليات الجرد", "Stocktakes")}>
        {list.length === 0 ? <Empty>{t("لا يوجد", "None")}</Empty> : (
          <table className="table text-sm"><thead><tr><th>#</th><th>{t("الفرع/الموقع", "Branch/location")}</th><th>{t("البدء", "Started")}</th><th>{t("الفروقات", "Discrepancies")}</th><th>{t("الحالة", "Status")}</th></tr></thead>
            <tbody>{list.map((s) => (
              <tr key={s.id}><td><Link className="link" href={`/assets/stocktake/${s.id}`}>{s.id}</Link></td><td>{lang === "ar" ? getBranch(s.branchId)?.nameAr : getBranch(s.branchId)?.nameEn} {s.location ? `/ ${s.location}` : ""}</td>
                <td>{fmtDate(s.startedAt, lang, calendar)} · {userName(s.startedById, lang)}</td><td>{s.lines.filter((l) => l.result !== "found").length}</td><td><SBadge v={s.status} lang={lang} /></td></tr>
            ))}</tbody></table>
        )}
      </Card>
    </div>
  );
}

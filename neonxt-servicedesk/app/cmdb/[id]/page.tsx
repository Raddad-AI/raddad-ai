import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, i18n, run, str } from "@/lib/session";
import { can } from "@/lib/rbac";
import * as M from "@/lib/modules/cmdb";
import { userName } from "@/lib/directory";
import { label } from "@/lib/i18n";
import { PageHeader, Card, Badge, KV, Req, Empty, Notice } from "@/components/ui";
import { MapTree } from "../_tree";

export default async function CiDetail({ params }: { params: { id: string } }) {
  await syncDb();
  const user = requireUser("cmdb.view");
  const { t, lang } = i18n();
  const ci = M.getCi(params.id);
  if (!ci) notFound();
  const back = `/cmdb/${ci.id}`;
  const manage = can(user, "cmdb.manage");
  const impact = M.impactOf([ci.id]);
  const rels = M.relations().filter((r) => r.fromId === ci.id || r.toId === ci.id);
  const related = M.ticketsForCi(ci.id);
  const ok = lang === "ar" ? "تم" : "Done";
  async function addRel(fd: FormData) { "use server"; await run(back, (u) => { const dir = str(fd, "dir"); const other = str(fd, "other"); dir === "out" ? M.addRelation(u, params.id, other, str(fd, "type") as M.RelType, fd.get("confirmed") === "on") : M.addRelation(u, other, params.id, str(fd, "type") as M.RelType, fd.get("confirmed") === "on"); }, ok); }
  async function confirm(fd: FormData) { "use server"; await run(back, (u) => M.confirmRelation(u, str(fd, "relId")), ok); }
  async function remove(fd: FormData) { "use server"; await run(back, (u) => M.removeRelation(u, str(fd, "relId")), ok); }
  async function retire() { "use server"; await run(back, (u) => M.retireCi(u, params.id), ok); }
  return (
    <div>
      <PageHeader code="10" title={ci.name} subtitle={`${ci.id} · ${ci.externalId ?? "—"} · ${M.ciTypeLabel(ci.type, lang)}`} actions={manage && ci.status === "active" ? <form action={retire}><button className="btn-secondary btn-sm">{t("إيقاف العنصر", "Retire CI")}</button></form> : undefined} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={<>{t("الخدمات التي قد تتأثر", "Potentially affected services")}<Req ids="BR-10-02 · Flow 19" /></>}>
            {impact.incomplete && <Notice tone="warn">{t("الخريطة غير مكتملة: بعض العلاقات غير مؤكدة وتظهر كـ «غير معروف».", "Map incomplete: some relationships are unconfirmed and are shown as “Unknown”.")}</Notice>}
            {!impact.all.length ? <Empty>{t("لا توجد عناصر تعتمد على هذا العنصر", "Nothing depends on this CI")}</Empty> : (
              <ul className="space-y-1 text-sm">{impact.all.map((i) => <li key={i.ci.id}><Link className="link" href={`/cmdb/${i.ci.id}`}>{i.ci.name}</Link> <span className="text-xs text-slate-400">({M.ciTypeLabel(i.ci.type, lang)})</span>
                {i.ci.type === "business_service" && <Badge tone="High">{t("خدمة", "service")}</Badge>} {i.unknown ? <Badge tone="Pending">{t("غير معروف", "Unknown")}</Badge> : <Badge tone="approved">{t("مؤكد", "Confirmed")}</Badge>}</li>)}</ul>)}
          </Card>
          <Card title={<>{t("خريطة الاعتماديات", "Dependency map")}<Req ids="BR-10-01" /></>}>
            <div className="text-xs font-semibold text-slate-500">{t("يعتمد على", "Depends on")}</div>
            <MapTree nodes={M.dependencyTree(ci.id)} lang={lang} />
            <div className="mt-3 text-xs font-semibold text-slate-500">{t("يعتمد عليه", "Used by")}</div>
            <MapTree nodes={M.dependentsTree(ci.id)} lang={lang} arrow="←" />
          </Card>
          <Card title={t("العلاقات", "Relationships")}>
            <table className="table"><thead><tr><th>{t("من", "From")}</th><th>{t("النوع", "Type")}</th><th>{t("إلى", "To")}</th><th>{t("الحالة", "State")}</th><th></th></tr></thead>
              <tbody>{rels.map((r) => <tr key={r.id}><td>{M.getCi(r.fromId)?.name}</td><td className="text-xs">{r.type}</td><td>{M.getCi(r.toId)?.name}</td><td>{r.confirmed ? <Badge tone="approved">{t("مؤكدة", "Confirmed")}</Badge> : <Badge tone="Pending">{t("غير معروف", "Unknown")}</Badge>}</td>
                <td>{manage && <div className="flex gap-1">{!r.confirmed && <form action={confirm}><input type="hidden" name="relId" value={r.id} /><button className="btn-secondary btn-sm">{t("تأكيد", "Confirm")}</button></form>}<form action={remove}><input type="hidden" name="relId" value={r.id} /><button className="text-xs text-red-600">✕</button></form></div>}</td></tr>)}</tbody></table>
            {manage && (
              <form action={addRel} className="mt-3 grid gap-1 sm:grid-cols-5">
                <select name="dir" className="input"><option value="out">{t("يعتمد على →", "depends on →")}</option><option value="in">{t("← يُستخدم من", "← used by")}</option></select>
                <select name="type" className="input">{M.REL_TYPES.map((x) => <option key={x}>{x}</option>)}</select>
                <select name="other" className="input sm:col-span-2" required><option value="">CI…</option>{M.cis().filter((c) => c.id !== ci.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="confirmed" defaultChecked />{t("مؤكدة", "Confirmed")}</label>
                <button className="btn-secondary btn-sm sm:col-span-5">{t("إضافة علاقة", "Add relationship")}</button>
              </form>)}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title={t("البيانات", "Details")}><KV items={[[t("البيئة", "Environment"), ci.environment], [t("الأهمية", "Criticality"), ci.criticality], [t("الحالة", "Status"), ci.status], [t("المالك", "Owner"), userName(ci.ownerId, lang)], ...Object.entries(ci.attributes).map(([k, v]) => [k, v] as [string, string])]} /></Card>
          <Card title={t("الحوادث والتغييرات المرتبطة", "Related incidents & changes")}>
            {!related.length ? <Empty>—</Empty> : <ul className="space-y-1 text-sm">{related.map((x) => <li key={x.id}><Link className="link" href={x.kind === "change" ? `/changes/${x.id}` : `/incidents/${x.id}`}>{x.id}</Link> · {x.subject} <Badge>{label(x.status, lang)}</Badge></li>)}</ul>}
          </Card>
        </div>
      </div>
    </div>
  );
}

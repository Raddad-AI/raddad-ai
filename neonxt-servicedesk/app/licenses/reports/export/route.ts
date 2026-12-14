import { currentUser } from "@/lib/session";
import { can } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/modules/tickets";
import { REPORTS, buildReport, type ReportKey } from "../data";

export function GET(req: Request) {
  const user = currentUser();
  if (!user || !can(user, "license.view") || !can(user, "export")) return new Response("Forbidden", { status: 403 });
  const url = new URL(req.url);
  const r = (REPORTS as readonly string[]).includes(url.searchParams.get("r") ?? "") ? (url.searchParams.get("r") as ReportKey) : "seats";
  const rep = buildReport(user, r, (url.searchParams.get("by") as any) ?? "department");
  audit(user.id, "license.report.export", "report", r, { detail: `${rep.rows.length} rows` });
  return new Response(toCsv([rep.head, ...rep.rows]), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename=licenses-${r}.csv` } });
}

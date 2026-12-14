import { currentUser } from "@/lib/session";
import { can } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/modules/tickets";
import { datasets } from "@/lib/registry";
import "@/lib/boot";

export function GET() {
  const user = currentUser();
  if (!user || !can(user, "export")) return new Response("Forbidden", { status: 403 });
  const ds = datasets().find((d) => d.key === "itsm.incidents")!;
  const rows = ds.rows(user);
  audit(user.id, "incident.export", "ticket", "*", { detail: `${rows.length} rows` });
  return new Response(toCsv([ds.columns.map((c) => c.labelEn), ...rows.map((r) => ds.columns.map((c) => r[c.key]))]), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=incidents.csv" },
  });
}

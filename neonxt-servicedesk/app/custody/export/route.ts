import "@/lib/boot";
import { currentUser } from "@/lib/session";
import { can } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/modules/tickets";
import { custodyRow, filterCustody } from "@/lib/modules/custody";

/** BR-09-19/22 custody report export (CSV). */
export function GET(req: Request) {
  const user = currentUser();
  if (!user || !(can(user, "custody.manage") || can(user, "asset.view")) || !can(user, "export")) return new Response("Forbidden", { status: 403 });
  const rows = filterCustody(user, Object.fromEntries(new URL(req.url).searchParams.entries())).map(custodyRow);
  const cols = ["id", "employee", "employeeNo", "department", "branch", "location", "assets", "status", "method", "proof", "handoverDate", "confirmedAt", "returnedAt", "responsible", "rejected"] as const;
  audit(user.id, "custody.export", "custody", "*", { detail: `${rows.length} rows` });
  return new Response("﻿" + toCsv([cols as unknown as string[], ...rows.map((r) => cols.map((c) => (r as any)[c]))]), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=custody.csv" },
  });
}

import "@/lib/boot";
import { currentUser } from "@/lib/session";
import { exportCsv, queues, visibleTickets } from "@/lib/modules/tickets";
import { can } from "@/lib/rbac";
import type { NextRequest } from "next/server";

/** Exports exactly the scoped & filtered list shown on /tickets (internal notes never exported). */
export function GET(req: NextRequest) {
  const user = currentUser();
  if (!user || !can(user, "export")) return new Response("Forbidden", { status: 403 });
  const p = req.nextUrl.searchParams;
  const qs = queues(user);
  const view = p.get("view") ?? "all";
  let list = view === "team" ? qs.teamQueue : view === "mine" ? qs.myWork : view === "unassigned" ? qs.unassigned : visibleTickets(user);
  if (p.get("status")) list = list.filter((x) => x.status === p.get("status"));
  if (p.get("priority")) list = list.filter((x) => x.priority === p.get("priority"));
  if (p.get("kind")) list = list.filter((x) => x.kind === p.get("kind"));
  return new Response(exportCsv(user, list), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=tickets.csv" } });
}

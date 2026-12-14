import "@/lib/boot";
import { currentUser } from "@/lib/session";
import { workloadReport } from "@/lib/modules/itasks";
import { toCsv } from "@/lib/modules/tickets";
import { getUser } from "@/lib/directory";
import { can } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import type { NextRequest } from "next/server";

/** BR-12-03 workload CSV: one row per unique worklog entry in the viewer's scope and filters. */
export function GET(req: NextRequest) {
  const user = currentUser();
  if (!user || !can(user, "export")) return new Response("Forbidden", { status: 403 });
  const p = req.nextUrl.searchParams;
  const rep = workloadReport(user, {
    from: p.get("from") ?? undefined, to: p.get("to") ?? undefined, teamId: p.get("teamId") ?? undefined,
    userId: p.get("userId") ?? undefined, recordType: p.get("recordType") ?? undefined,
  });
  const rows = rep.entries.map((w) => [w.id, getUser(w.userId)?.nameEn ?? w.userId, getUser(w.userId)?.teamIds[0] ?? "", w.recordType, w.taskId ?? "", w.ticketId ?? "", w.startedAt, w.minutes, w.note]);
  audit(user.id, "worklog.export", "worklog", "*", { detail: `${rows.length} rows` });
  return new Response(toCsv([["id", "specialist", "team", "recordType", "taskId", "ticketId", "startedAt", "minutes", "note"], ...rows, ["", "", "", "", "", "", "TOTAL", rep.total, ""]]), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=workload.csv" },
  });
}

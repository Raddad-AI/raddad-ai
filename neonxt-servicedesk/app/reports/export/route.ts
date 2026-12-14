import { currentUser } from "@/lib/session";
import { defFromParams, exportReport } from "@/lib/modules/reports";
import { DomainError } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** BR-15-02: exports exactly the same scoped & filtered rows as /reports/builder with the same query. */
export function GET(req: Request) {
  const user = currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  try {
    const def = defFromParams(Object.fromEntries(new URL(req.url).searchParams));
    const { csv } = exportReport(user, def);
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename=report-${def.dataset}.csv` } });
  } catch (e) {
    if (e instanceof DomainError) return new Response(e.messageEn, { status: 403 });
    throw e;
  }
}

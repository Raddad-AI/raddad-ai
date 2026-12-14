import { currentUser } from "@/lib/session";
import { exportAudit } from "@/lib/modules/admin";
import { DomainError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const user = currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const sp = new URL(req.url).searchParams;
  const f = Object.fromEntries(["actor", "action", "entityType", "entityId", "result", "from", "to"].map((k) => [k, sp.get(k) || undefined]));
  try {
    return new Response(exportAudit(user, f), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=audit.csv" } });
  } catch (e) {
    if (e instanceof DomainError) return new Response(e.messageEn, { status: 403 });
    throw e;
  }
}

/** Liveness + shared-store status (no data is returned). */
import "@/lib/boot";
import { syncDb, remoteStatus } from "@/lib/remote";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  await syncDb();
  const d = db();
  return Response.json({ ok: true, store: remoteStatus(), tickets: (d.collections.tickets ?? []).length, seededAt: d.meta.seededAt ?? null });
}

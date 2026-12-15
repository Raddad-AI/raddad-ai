/** BR-14-03 generic integration endpoint: POST /api/integrations/{hr|monitoring|license-sync} with header x-api-key and JSON {eventId, ...}. */
import "@/lib/boot";
import { receiveEvent } from "@/lib/modules/integrations";

import { syncDb, flushDb } from "@/lib/remote";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: { target: string } }) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  await syncDb();
  const r = receiveEvent(req.headers.get("x-api-key"), params.target, body);
  await flushDb();
  return Response.json(r.body, { status: r.status });
}

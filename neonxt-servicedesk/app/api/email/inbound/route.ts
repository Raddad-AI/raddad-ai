/** BR-14-01 mail gateway webhook: POST JSON {messageId, from, subject, body, headers?, attachments?:[{name, contentBase64}]} with header x-api-key (scope email.inbound). */
import "@/lib/boot";
import { receiveEmailApi } from "@/lib/modules/integrations";

import { syncDb, flushDb } from "@/lib/remote";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  await syncDb();
  const r = receiveEmailApi(req.headers.get("x-api-key"), body);
  await flushDb();
  return Response.json(r.body, { status: r.status });
}

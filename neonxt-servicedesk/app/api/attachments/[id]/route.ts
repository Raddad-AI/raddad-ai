import "@/lib/boot";
import { currentUser } from "@/lib/session";
import { readAttachment } from "@/lib/modules/attachments";
import { DomainError } from "@/lib/errors";
import { syncDb, ensureAttachmentFile } from "@/lib/remote";

/** Authorized, audited download (BR-16-02). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  await syncDb();
  await ensureAttachmentFile(params.id);
  const user = currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  try {
    const { a, bytes } = readAttachment(user, params.id);
    return new Response(bytes, { headers: { "content-type": a.mime, "content-disposition": `attachment; filename="${encodeURIComponent(a.fileName)}"` } });
  } catch (e) {
    if (e instanceof DomainError) return new Response(e.messageEn, { status: 403 });
    throw e;
  }
}

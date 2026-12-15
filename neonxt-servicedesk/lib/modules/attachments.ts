/**
 * Attachment protection (BR-16-02, flow 31): size/type validation, malware scan (EICAR signature +
 * executable magic bytes in the MVP – plug a real AV engine here), per-record download authorization
 * and an audit entry for every upload and download.
 */
import fs from "fs";
import path from "path";
import { col, find, nextId, persist, DATA_DIR } from "../db";
import { nowIso } from "../clock";
import { audit } from "../audit";
import { fail } from "../errors";
import { getSettings } from "../settings";
import type { Attachment, User } from "../types";

const DIR = () => path.join(DATA_DIR, "uploads");
const g = globalThis as any;
g.__sdAttachmentViewers ??= {} as Record<string, (u: User, id: string) => boolean>;

/** Each module registers who may see attachments of its records. */
export function registerAttachmentViewer(entityType: string, fn: (u: User, entityId: string) => boolean) {
  g.__sdAttachmentViewers[entityType] = fn;
}

const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

export function scan(buf: Buffer): { clean: boolean; reason?: string } {
  const head = buf.subarray(0, 4096).toString("latin1");
  if (head.includes(EICAR)) return { clean: false, reason: "EICAR test signature" };
  if (buf[0] === 0x4d && buf[1] === 0x5a) return { clean: false, reason: "Windows executable (MZ header)" };
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return { clean: false, reason: "ELF executable" };
  return { clean: true };
}

export function saveAttachment(
  actor: User,
  entityType: string,
  entityId: string,
  file: { name: string; type: string; bytes: Buffer },
  opts: { visibility?: "public" | "internal"; recordStatus?: string } = {},
): Attachment {
  const s = getSettings();
  const viewer = g.__sdAttachmentViewers[entityType];
  if (viewer && !viewer(actor, entityId)) {
    audit(actor.id, "attachment.upload", entityType, entityId, { result: "denied" });
    fail("ليس لديك صلاحية على هذا السجل", "Not authorized for this record");
  }
  if (!file.bytes.length) fail("الملف فارغ", "File is empty");
  if (file.bytes.length > s.attachmentMaxMb * 1024 * 1024) fail(`حجم الملف يتجاوز ${s.attachmentMaxMb} ميجابايت`, `File exceeds ${s.attachmentMaxMb} MB`);
  const ext = path.extname(file.name).toLowerCase().replace(".", "");
  if (!s.attachmentAllowedExt.includes(ext)) fail(`نوع الملف .${ext} غير مسموح`, `File type .${ext} is not allowed`);
  const res = scan(file.bytes);
  const id = nextId("ATT", 6);
  const a: Attachment = {
    id, entityType, entityId, fileName: path.basename(file.name).slice(0, 200), mime: file.type || "application/octet-stream",
    size: file.bytes.length, storedPath: "", uploadedById: actor.id, uploadedAt: nowIso(),
    scanStatus: res.clean ? "clean" : "infected", visibility: opts.visibility ?? "public", recordStatusAtUpload: opts.recordStatus,
  };
  if (res.clean) {
    if (process.env.SD_DB_MEMORY !== "1") {
      fs.mkdirSync(DIR(), { recursive: true });
      a.storedPath = path.join(DIR(), id);
      fs.writeFileSync(a.storedPath, file.bytes);
      (g.__sdPendingFiles ??= {})[id] = file.bytes; // mirrored to the shared store by flushDb()
    } else {
      (g.__sdMemFiles ??= {})[id] = file.bytes;
      a.storedPath = `mem:${id}`;
    }
  }
  col<Attachment>("attachments").push(a);
  persist();
  audit(actor.id, res.clean ? "attachment.upload" : "attachment.blocked", entityType, entityId, { after: { id, fileName: a.fileName, size: a.size }, detail: res.reason, result: res.clean ? "ok" : "denied" });
  if (!res.clean) fail(`تم حظر الملف: ${res.reason}`, `File blocked by malware scan: ${res.reason}`);
  return a;
}

export function attachmentsOf(entityType: string, entityId: string, user?: User) {
  return col<Attachment>("attachments").filter(
    (a) => a.entityType === entityType && a.entityId === entityId && a.scanStatus === "clean" && (a.visibility === "public" || (user && user.roles.some((r) => r !== "requester" && r !== "approver"))),
  );
}

/** Authorized download – checks record access and file state, logs every attempt. */
export function readAttachment(actor: User, id: string): { a: Attachment; bytes: Buffer } {
  const a = find<Attachment>("attachments", id);
  if (!a) fail("المرفق غير موجود", "Attachment not found");
  const viewer = g.__sdAttachmentViewers[a.entityType];
  const internalBlocked = a.visibility === "internal" && actor.roles.every((r) => r === "requester" || r === "approver");
  if (a.scanStatus !== "clean" || !viewer || !viewer(actor, a.entityId) || internalBlocked) {
    audit(actor.id, "attachment.download", a.entityType, a.entityId, { result: "denied", detail: a.id });
    fail("ليس لديك صلاحية لتنزيل هذا المرفق", "You are not authorized to download this attachment");
  }
  const bytes = a.storedPath.startsWith("mem:") ? (g.__sdMemFiles ?? {})[a.id] : fs.readFileSync(a.storedPath);
  audit(actor.id, "attachment.download", a.entityType, a.entityId, { detail: a.id });
  return { a, bytes };
}

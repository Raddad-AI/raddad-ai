/**
 * Shared persistence for serverless hosting (Netlify).
 *
 * Each serverless instance has its own memory and /tmp, so without a shared store a record created on one
 * instance is invisible (404) on another, and everything is lost on a cold start. On Netlify the whole
 * document is mirrored to Netlify Blobs:
 *  - syncDb()  – at the start of every page render / server action / API call: pull the latest version
 *                (cheap ETag check; the body is only transferred when it changed).
 *  - flushDb() – after every server action / API write: push the document if it changed.
 * Locally and in tests this is a no-op and data/db.json is used as before.
 */
import fs from "fs";
import path from "path";
import { db, find, replaceDb, type DbShape } from "./db";

const g = globalThis as any;
const KEY = "db";

function enabled(): boolean {
  if (process.env.SD_DB_MEMORY === "1" || process.env.SD_REMOTE_STORE === "off") return false;
  return !!(process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT || g.netlifyBlobsContext || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

async function store() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "neonxt-itsm", consistency: "strong" });
}

export const remoteStatus = () => ({ enabled: enabled(), etag: g.__sdEtag ?? null, lastError: g.__sdRemoteErr ?? null, lastSync: g.__sdLastSync ?? null });

async function push(onlyIfCurrent: boolean): Promise<boolean> {
  const s = await store();
  const res = onlyIfCurrent && g.__sdEtag
    ? await s.setJSON(KEY, db(), { onlyIfMatch: g.__sdEtag })
    : await s.setJSON(KEY, db());
  if (!res.modified) return false;
  g.__sdEtag = res.etag;
  g.__sdDirty = false;
  return true;
}

export async function syncDb(): Promise<void> {
  if (!enabled()) return;
  try {
    // Changes made while rendering a page (e.g. read receipts, scheduled jobs) are pushed only if nobody
    // else wrote in the meantime; otherwise the newer shared copy wins.
    if (g.__sdDirty && g.__sdDb && g.__sdEtag) await push(true).catch(() => false);
    const s = await store();
    const r = await s.getWithMetadata(KEY, { type: "json", etag: g.__sdDb ? g.__sdEtag : undefined });
    if (!r) {
      db(); // first run anywhere: seed locally, then publish
      await push(false);
    } else if (r.data) {
      replaceDb(r.data as DbShape);
      g.__sdEtag = r.etag;
    }
    g.__sdLastSync = new Date().toISOString();
    g.__sdRemoteErr = null;
  } catch (e: any) {
    g.__sdRemoteErr = String(e?.message ?? e);
    console.error("[store] sync failed:", e);
  }
}

export async function flushDb(): Promise<void> {
  if (!enabled()) return;
  try {
    const files: Record<string, Buffer> = g.__sdPendingFiles ?? {};
    if (Object.keys(files).length) {
      const s = await store();
      for (const [id, bytes] of Object.entries(files)) {
        await s.set(`file/${id}`, new Blob([new Uint8Array(bytes)]));
        delete files[id];
      }
    }
    if (g.__sdDirty) await push(false);
  } catch (e: any) {
    g.__sdRemoteErr = String(e?.message ?? e);
    console.error("[store] flush failed:", e);
  }
}

/** Make sure an uploaded file is on this instance's disk (it may have been uploaded on another one). */
export async function ensureAttachmentFile(id: string): Promise<void> {
  if (!enabled()) return;
  const a = find<any>("attachments", id);
  if (!a?.storedPath || a.storedPath.startsWith("mem:") || fs.existsSync(a.storedPath)) return;
  try {
    const s = await store();
    const buf = await s.get(`file/${id}`, { type: "arrayBuffer" });
    if (!buf) return;
    fs.mkdirSync(path.dirname(a.storedPath), { recursive: true });
    fs.writeFileSync(a.storedPath, Buffer.from(buf));
  } catch (e) {
    console.error("[store] attachment fetch failed:", e);
  }
}

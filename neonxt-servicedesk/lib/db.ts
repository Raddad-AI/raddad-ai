/**
 * Lightweight JSON document store (MVP persistence).
 * - All collections live in memory and are flushed to data/db.json after each mutation.
 * - Set SD_DB_MEMORY=1 (tests) to keep everything in memory.
 * - Swap for PostgreSQL later: every module only uses the helpers below.
 */
import fs from "fs";
import path from "path";
import { nowIso } from "./clock";
import { seedAll } from "./seed";

export type Row = { id: string; [k: string]: any };
export interface DbShape {
  collections: Record<string, Row[]>;
  counters: Record<string, number>;
  meta: { seededAt?: string; schema: number };
}

/** Data directory: SD_DATA_DIR, else /tmp on Vercel (read-only bundle), else ./data. */
export const DATA_DIR = process.env.SD_DATA_DIR || (process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME ? "/tmp/neonxt-data" : path.join(process.cwd(), "data"));
const FILE = path.join(DATA_DIR, "db.json");
const g = globalThis as any;
const memoryOnly = () => process.env.SD_DB_MEMORY === "1";

function fresh(): DbShape {
  return { collections: {}, counters: {}, meta: { schema: 1 } };
}

function load(): DbShape {
  if (!memoryOnly() && fs.existsSync(FILE)) {
    try {
      return JSON.parse(fs.readFileSync(FILE, "utf8"));
    } catch {
      /* corrupted -> reseed */
    }
  }
  const d = fresh();
  g.__sdDb = d;
  seedAll(helpers);
  d.meta.seededAt = nowIso();
  persist();
  return d;
}

export function db(): DbShape {
  if (!g.__sdDb) g.__sdDb = load();
  return g.__sdDb as DbShape;
}

export function persist() {
  g.__sdDirty = true; // picked up by flushDb() (shared store on serverless hosts)
  if (memoryOnly()) return;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(g.__sdDb));
  fs.renameSync(tmp, FILE);
}

/** Replace the in-memory document with one loaded from the shared store. */
export function replaceDb(d: DbShape) {
  g.__sdDb = d;
  g.__sdDirty = false;
  if (memoryOnly()) return;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(d));
  } catch {
    /* local cache only */
  }
}

/** Reset to seed data (admin action & tests). */
export function resetDb() {
  g.__sdDb = fresh();
  seedAll(helpers);
  (g.__sdDb as DbShape).meta.seededAt = nowIso();
  persist();
}

export function exportSnapshot(): string {
  return JSON.stringify(db());
}
export function importSnapshot(json: string) {
  const parsed = JSON.parse(json) as DbShape;
  if (!parsed.collections || !parsed.counters) throw new Error("Invalid snapshot");
  g.__sdDb = parsed;
  persist();
}

export function col<T extends Row = Row>(name: string): T[] {
  const d = db();
  if (!d.collections[name]) d.collections[name] = [];
  return d.collections[name] as T[];
}

export function nextId(prefix: string, pad = 5): string {
  const d = db();
  d.counters[prefix] = (d.counters[prefix] ?? 0) + 1;
  return `${prefix}-${String(d.counters[prefix]).padStart(pad, "0")}`;
}

export function find<T extends Row = Row>(name: string, id: string | undefined | null): T | undefined {
  if (!id) return undefined;
  return col<T>(name).find((r) => r.id === id);
}

export function insert<T extends Row>(name: string, row: Omit<T, "id"> & { id?: string }, prefix?: string): T {
  const r = { ...row, id: row.id ?? nextId(prefix ?? name.slice(0, 3).toUpperCase()) } as T;
  col<T>(name).push(r);
  persist();
  return r;
}

export function update<T extends Row>(name: string, id: string, patch: Partial<T>): T {
  const r = find<T>(name, id);
  if (!r) throw new Error(`${name}/${id} not found`);
  Object.assign(r, patch);
  persist();
  return r;
}

export function remove(name: string, id: string) {
  const arr = col(name);
  const i = arr.findIndex((r) => r.id === id);
  if (i >= 0) arr.splice(i, 1);
  persist();
}

/** Helpers passed to seed functions (seed files must NOT import this module). */
export const helpers = { col, insert, nextId, find };
export type DbHelpers = typeof helpers;

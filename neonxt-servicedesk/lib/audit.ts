import { col, nextId, persist } from "./db";
import { nowIso } from "./clock";
import type { AuditEntry } from "./types";

/** Immutable audit trail with before/after snapshots (BR-16-02). */
export function audit(
  actorId: string,
  action: string,
  entityType: string,
  entityId: string,
  opts: { before?: any; after?: any; result?: AuditEntry["result"]; detail?: string } = {},
) {
  const entry: AuditEntry = {
    id: nextId("AUD", 7),
    at: nowIso(),
    actorId,
    action,
    entityType,
    entityId,
    result: opts.result ?? "ok",
    before: opts.before === undefined ? undefined : JSON.parse(JSON.stringify(opts.before)),
    after: opts.after === undefined ? undefined : JSON.parse(JSON.stringify(opts.after)),
    detail: opts.detail,
  };
  col<AuditEntry>("audit").push(entry);
  persist();
  return entry;
}

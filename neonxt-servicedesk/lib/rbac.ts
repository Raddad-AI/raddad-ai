/**
 * Role-based access control (BR-16-01): permission = action + department/team scope + record state.
 * Permissions support wildcards: "asset.*".
 */
import type { Role, User } from "./types";
import { ForbiddenError } from "./errors";
import { audit } from "./audit";

export const PERMISSIONS: Record<Role, string[]> = {
  requester: [
    "portal.use", "ticket.create", "ticket.view.own", "ticket.comment.public", "ticket.confirm", "ticket.reopen",
    "ticket.cancel.own", "kb.read", "custody.confirm.own", "license.request",
  ],
  specialist: [
    "portal.use", "ticket.create", "ticket.view.team", "ticket.work", "ticket.comment.public", "ticket.comment.internal",
    "ticket.escalate", "ticket.resolve", "task.work", "worklog.create", "kb.read", "kb.write", "incident.manage",
    "problem.manage", "change.request", "change.execute", "cmdb.view", "cmdb.manage", "asset.view", "asset.manage",
    "inventory.manage", "custody.manage", "license.view", "license.assign", "vendor.view", "vendor.ticket",
    "itask.manage", "reports.view.own", "export", "attachment.upload",
  ],
  manager: [
    "portal.use", "ticket.create", "ticket.view.all", "ticket.work", "ticket.assign", "ticket.comment.public",
    "ticket.comment.internal", "ticket.resolve", "ticket.reject", "ticket.cancel", "ticket.priority.override",
    "task.work", "task.assign", "worklog.create", "kb.*", "incident.*", "problem.*", "change.*", "catalog.manage",
    "approval.rules.manage", "sla.manage", "automation.manage", "cmdb.*", "asset.*", "inventory.*", "custody.*",
    "license.*", "vendor.*", "contract.*", "itask.*", "hr.view", "reports.*", "export", "audit.view",
    "attachment.upload", "approval.decide",
  ],
  approver: ["portal.use", "ticket.create", "ticket.view.own", "ticket.comment.public", "approval.decide", "kb.read", "license.request"],
  admin: ["*"],
  auditor: ["ticket.view.all", "audit.view", "reports.*", "export", "kb.read", "asset.view", "license.view", "cmdb.view", "vendor.view", "hr.view"],
};

/** Actions the auditor must never perform even if a wildcard matched (read-only role). */
const MUTATING_PREFIXES = ["create", "work", "assign", "manage", "decide", "resolve", "reject", "cancel", "write", "execute", "upload"];

function match(perm: string, action: string) {
  if (perm === "*") return true;
  if (perm.endsWith(".*")) return action.startsWith(perm.slice(0, -1));
  return perm === action;
}

export function can(user: User | undefined | null, action: string): boolean {
  if (!user || user.status !== "active") return false;
  const ok = user.roles.some((r) => PERMISSIONS[r]?.some((p) => match(p, action)));
  if (!ok) return false;
  if (user.roles.length === 1 && user.roles[0] === "auditor") {
    const verb = action.split(".").pop() ?? "";
    if (MUTATING_PREFIXES.some((m) => verb.startsWith(m)) && !action.startsWith("export") && !action.startsWith("reports")) return false;
  }
  return true;
}

export function hasRole(user: User | undefined | null, ...roles: Role[]) {
  return !!user && user.roles.some((r) => roles.includes(r));
}

export function isStaff(user: User | undefined | null) {
  return hasRole(user, "specialist", "manager", "admin");
}

/** Throws ForbiddenError and writes a "denied" audit entry (BR-16-01, flow 30). */
export function assertCan(user: User | undefined | null, action: string, entityType = "system", entityId = "-") {
  if (!can(user, action)) {
    audit(user?.id ?? "anonymous", action, entityType, entityId, { result: "denied" });
    throw new ForbiddenError();
  }
}

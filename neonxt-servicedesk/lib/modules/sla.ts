/**
 * SLA & priority (Module 05): Impact × Urgency matrix, independent response & resolution/restore
 * clocks in business time, pause rules, 75% / 100% notifications, no reset on reassignment.
 */
import { col, find, persist } from "../db";
import { nowIso } from "../clock";
import { getSettings } from "../settings";
import { notify } from "../notify";
import { getTeam } from "../directory";
import type { Level, Priority, SlaState, Ticket, User } from "../types";
import { assertCan } from "../rbac";
import { audit } from "../audit";
import { fail } from "../errors";
import { TERMINAL_STATUSES } from "../types";

export interface SlaPolicy {
  id: string;
  nameAr: string;
  nameEn: string;
  businessHours: boolean;
  pauseStatuses: string[];
  targets: Record<Priority, { responseMin: number; resolutionMin: number }>;
}
export const slaPolicies = () => col<SlaPolicy>("slaPolicies");

export function computePriority(impact: Level, urgency: Level): Priority {
  return getSettings().priorityMatrix[impact][urgency];
}

function parseHM(s: string) {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}

/** Business minutes between two instants using the configured calendar (Sun–Thu 08:00–17:00 KSA by default). */
export function businessMinutes(fromIso: string, toIso: string, businessHours = true): number {
  const a = new Date(fromIso).getTime();
  const b = new Date(toIso).getTime();
  if (b <= a) return 0;
  if (!businessHours) return (b - a) / 60000;
  const s = getSettings().businessHours;
  const off = s.tzOffsetMin * 60000;
  const start = parseHM(s.start);
  const end = parseHM(s.end);
  let total = 0;
  // walk local days
  const la = a + off;
  const lb = b + off;
  let day = Math.floor(la / 86400000);
  const lastDay = Math.floor(lb / 86400000);
  for (; day <= lastDay; day++) {
    const d = new Date(day * 86400000);
    const iso = d.toISOString().slice(0, 10);
    if (!s.workDays.includes(d.getUTCDay()) || s.holidays.includes(iso)) continue;
    const ws = day * 86400000 + start * 60000;
    const we = day * 86400000 + end * 60000;
    const lo = Math.max(ws, la);
    const hi = Math.min(we, lb);
    if (hi > lo) total += (hi - lo) / 60000;
  }
  return total;
}

export function initSla(policyId: string, priority: Priority): SlaState | undefined {
  const p = find<SlaPolicy>("slaPolicies", policyId);
  if (!p) return undefined;
  const t = p.targets[priority];
  return {
    policyId, responseTargetMin: t.responseMin, resolutionTargetMin: t.resolutionMin,
    responseElapsedMin: 0, resolutionElapsedMin: 0, lastTickAt: nowIso(),
    warned75: false, breached: false, responseBreached: false,
  };
}

/** Re-target when priority changes (elapsed time is kept – never reset). */
export function retarget(t: Ticket) {
  if (!t.sla) return;
  const p = find<SlaPolicy>("slaPolicies", t.sla.policyId);
  if (!p) return;
  tick(t);
  t.sla.responseTargetMin = p.targets[t.priority].responseMin;
  t.sla.resolutionTargetMin = p.targets[t.priority].resolutionMin;
}

/** Accumulate elapsed business minutes since the last tick and raise threshold notifications. */
export function tick(t: Ticket, opts: { notifyThresholds?: boolean } = { notifyThresholds: true }) {
  const s = t.sla;
  if (!s) return;
  const p = find<SlaPolicy>("slaPolicies", s.policyId);
  const now = nowIso();
  const mins = businessMinutes(s.lastTickAt, now, p?.businessHours ?? true);
  s.lastTickAt = now;
  if (TERMINAL_STATUSES.includes(t.status)) return;
  if (!s.respondedAt) s.responseElapsedMin += mins;
  if (!s.stoppedAt && !s.pausedSince) s.resolutionElapsedMin += mins;
  if (opts.notifyThresholds) checkThresholds(t);
}

function checkThresholds(t: Ticket) {
  const s = t.sla!;
  const owner = t.assigneeId;
  const manager = getTeam(t.teamId)?.managerId;
  const owners = owner ? [owner] : [manager];
  if (!s.respondedAt && !s.responseBreached && s.responseElapsedMin >= s.responseTargetMin) {
    s.responseBreached = true;
    notify([...owners, manager], "sla.response.breach", `SLA response breached: ${t.id}`, `Ticket ${t.id} exceeded its first response target.`, { ticketId: t.id });
  }
  if (s.stoppedAt) return;
  const pct = s.resolutionTargetMin ? (s.resolutionElapsedMin / s.resolutionTargetMin) * 100 : 0;
  if (pct >= 75 && !s.warned75) {
    s.warned75 = true;
    notify(owners, "sla.warning.75", `SLA 75% warning: ${t.id}`, `Ticket ${t.id} reached 75% of its resolution target.`, { ticketId: t.id });
  }
  if (pct >= 100 && !s.breached) {
    s.breached = true;
    notify([...owners, manager], "sla.breach.100", `SLA breached: ${t.id}`, `Ticket ${t.id} exceeded its resolution target.`, { ticketId: t.id });
  }
}

export function pause(t: Ticket) {
  if (!t.sla) return;
  const p = find<SlaPolicy>("slaPolicies", t.sla.policyId);
  if (!p?.pauseStatuses.includes("Pending")) return; // pause not allowed by policy
  tick(t);
  t.sla.pausedSince = nowIso();
}
export function resume(t: Ticket) {
  if (!t.sla?.pausedSince) return;
  tick(t);
  t.sla.pausedSince = undefined;
}
export function stopResponse(t: Ticket) {
  if (!t.sla || t.sla.respondedAt) return;
  tick(t);
  t.sla.respondedAt = nowIso();
}
export function stopResolution(t: Ticket) {
  if (!t.sla || t.sla.stoppedAt) return;
  tick(t);
  t.sla.stoppedAt = nowIso();
}
export function restartResolution(t: Ticket) {
  if (!t.sla) return;
  tick(t);
  t.sla.stoppedAt = undefined;
  t.sla.lastTickAt = nowIso();
}

export function slaView(t: Ticket) {
  const s = t.sla;
  if (!s) return null;
  const pct = s.resolutionTargetMin ? Math.round((s.resolutionElapsedMin / s.resolutionTargetMin) * 100) : 0;
  const rpct = s.responseTargetMin ? Math.round((s.responseElapsedMin / s.responseTargetMin) * 100) : 0;
  return {
    pct, rpct,
    remaining: s.resolutionTargetMin - s.resolutionElapsedMin,
    responseRemaining: s.responseTargetMin - s.responseElapsedMin,
    state: s.breached ? "breached" : pct >= 75 ? "warning" : "ok",
    paused: !!s.pausedSince, stopped: !!s.stoppedAt, responded: !!s.respondedAt,
  };
}

export function tickAll() {
  for (const t of col<Ticket>("tickets")) if (t.sla && !TERMINAL_STATUSES.includes(t.status)) tick(t);
  persist();
}

/** Admin: change the Impact × Urgency matrix (BR-05-01). Audited; applies to new calculations only. */
export function updatePriorityMatrix(actor: User, matrix: Record<Level, Record<Level, Priority>>) {
  assertCan(actor, "sla.manage", "settings", "priorityMatrix");
  const s = getSettings();
  const before = JSON.parse(JSON.stringify(s.priorityMatrix));
  s.priorityMatrix = matrix;
  persist();
  audit(actor.id, "sla.matrix.update", "settings", "priorityMatrix", { before, after: matrix });
}

/** Admin: change SLA policy targets (BR-05-02). Running tickets keep their computed due dates. */
export function updateSlaPolicy(actor: User, id: string, patch: Partial<Pick<SlaPolicy, "targets" | "businessHours" | "pauseStatuses">>) {
  assertCan(actor, "sla.manage", "slaPolicy", id);
  const p = slaPolicies().find((x) => x.id === id) ?? fail("السياسة غير موجودة", "Policy not found");
  for (const pr of Object.values(patch.targets ?? {})) {
    if (!(pr.responseMin > 0) || !(pr.resolutionMin > 0) || pr.responseMin > pr.resolutionMin) fail("أهداف غير صالحة: الاستجابة يجب أن تكون أقل من الحل", "Invalid targets: response must be ≤ resolution");
  }
  const before = JSON.parse(JSON.stringify(p));
  Object.assign(p, patch);
  persist();
  audit(actor.id, "sla.policy.update", "slaPolicy", id, { before, after: p });
}

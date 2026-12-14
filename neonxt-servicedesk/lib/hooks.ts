/**
 * Tiny event/guard bus so modules can extend the ticket lifecycle without circular imports.
 * - guards may throw DomainError to block an action (e.g. PIR required before closing a major incident).
 * - events are fire-and-forget reactions (e.g. HR parent request completes when all tasks are done).
 */
type Fn = (payload: any) => void;
const g = globalThis as any;
g.__sdGuards ??= {} as Record<string, Record<string, Fn>>;
g.__sdEvents ??= {} as Record<string, Record<string, Fn>>;
g.__sdJobs ??= {} as Record<string, () => void>;

/** Register (idempotent by name, safe under hot reload). */
export function addGuard(point: string, name: string, fn: Fn) {
  (g.__sdGuards[point] ??= {})[name] = fn;
}
export function on(event: string, name: string, fn: Fn) {
  (g.__sdEvents[event] ??= {})[name] = fn;
}
export function runGuards(point: string, payload: any) {
  for (const fn of Object.values(g.__sdGuards[point] ?? {})) (fn as Fn)(payload);
}
export function emit(event: string, payload: any) {
  for (const fn of Object.values(g.__sdEvents[event] ?? {})) {
    try {
      (fn as Fn)(payload);
    } catch (e) {
      console.error(`[hook ${event}]`, e);
    }
  }
}
/** Scheduled jobs (SLA timers, renewals, reminders, recurring tasks...). */
export function registerJob(name: string, fn: () => void) {
  g.__sdJobs[name] = fn;
}
export function listJobs(): Record<string, () => void> {
  return g.__sdJobs;
}

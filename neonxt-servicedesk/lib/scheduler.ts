/** Runs every registered job (SLA, approvals, auto-close, renewals, reminders, recurring tasks...). */
import { listJobs } from "./hooks";
import { audit } from "./audit";
import "./boot";

export function runAllJobs(actorId = "system") {
  const ran: { name: string; ok: boolean; error?: string }[] = [];
  for (const [name, fn] of Object.entries(listJobs())) {
    try {
      fn();
      ran.push({ name, ok: true });
    } catch (e: any) {
      ran.push({ name, ok: false, error: e?.message });
      console.error(`[job ${name}]`, e);
    }
  }
  if (actorId !== "system") audit(actorId, "scheduler.run", "system", "jobs", { detail: ran.map((r) => `${r.name}:${r.ok ? "ok" : r.error}`).join(", ") });
  return ran;
}

const g = globalThis as any;
export function startScheduler() {
  if (g.__sdSchedulerStarted || process.env.SD_DB_MEMORY === "1") return;
  g.__sdSchedulerStarted = true;
  setInterval(() => runAllJobs(), 60_000).unref?.();
}

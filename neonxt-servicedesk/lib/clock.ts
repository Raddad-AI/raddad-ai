// Central clock so tests can simulate time (SLA, OTP expiry, renewals...).
let offsetMs = 0;
let frozen: number | null = null;
export function nowMs(): number {
  return frozen ?? Date.now() + offsetMs;
}
export function now(): Date {
  return new Date(nowMs());
}
export function nowIso(): string {
  return now().toISOString();
}
export function setNow(iso: string | null) {
  frozen = iso ? new Date(iso).getTime() : null;
}
export function advanceMinutes(min: number) {
  if (frozen !== null) frozen += min * 60000;
  else offsetMs += min * 60000;
}
export function addMinutes(iso: string, min: number) {
  return new Date(new Date(iso).getTime() + min * 60000).toISOString();
}
export function addDays(iso: string, days: number) {
  return addMinutes(iso, days * 1440);
}
export function minutesBetween(a: string, b: string) {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
}

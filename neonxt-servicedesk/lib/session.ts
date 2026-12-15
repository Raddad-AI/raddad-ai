/** Request-scoped helpers for server components & server actions (uses next/headers). */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getUser } from "./directory";
import { makeT, type Lang } from "./i18n";
import { getSettings } from "./settings";
import { DomainError } from "./errors";
import type { User } from "./types";
import { assertCan } from "./rbac";
import { syncDb, flushDb } from "./remote";

export function getLang(): Lang {
  return cookies().get("sd_lang")?.value === "en" ? "en" : "ar";
}

export function i18n() {
  const lang = getLang();
  const settings = getSettings();
  return { lang, t: makeT(lang), dir: lang === "ar" ? "rtl" : "ltr", calendar: settings?.calendar ?? "gregory" };
}

export function currentUser(): User | undefined {
  const id = cookies().get("sd_user")?.value;
  const u = getUser(id);
  return u && u.status === "active" ? u : undefined;
}

export function requireUser(action?: string): User {
  const u = currentUser();
  if (!u) redirect("/login");
  if (action) {
    try {
      assertCan(u, action);
    } catch {
      redirect("/forbidden");
    }
  }
  return u;
}

export function flash(kind: "ok" | "err", message: string) {
  cookies().set("sd_flash", encodeURIComponent(JSON.stringify({ kind, message, n: Date.now() })), { path: "/", maxAge: 30 });
}

/**
 * Wrap a server-action body: domain errors become an error flash and we return to `back`.
 * On success optional message + redirect target.
 */
export async function run(back: string, fn: (user: User) => unknown | Promise<unknown>, success?: string) {
  await syncDb();
  try {
    await runInner(back, fn, success);
  } finally {
    await flushDb();
  }
}

async function runInner(back: string, fn: (user: User) => unknown | Promise<unknown>, success?: string) {
  const user = currentUser();
  if (!user) redirect("/login");
  const lang = getLang();
  let target: string | undefined;
  try {
    const r = await fn(user);
    if (typeof r === "string" && r.startsWith("/")) target = r;
    if (success) flash("ok", success);
  } catch (e: any) {
    if (e instanceof DomainError) flash("err", lang === "ar" ? e.messageAr : e.messageEn);
    else if (e?.digest?.startsWith?.("NEXT_REDIRECT")) throw e;
    else {
      console.error(e);
      flash("err", (lang === "ar" ? "خطأ غير متوقع: " : "Unexpected error: ") + (e?.message ?? e));
    }
    redirect(back);
  }
  redirect(target ?? back);
}

export function str(fd: FormData, k: string): string {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
}
export function num(fd: FormData, k: string): number {
  const v = Number(str(fd, k));
  return isNaN(v) ? 0 : v;
}

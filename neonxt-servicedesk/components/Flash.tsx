"use client";
import { useEffect, useState } from "react";

type Msg = { kind: "ok" | "err"; message: string };

function parse(raw: string): Msg | null {
  let v = raw;
  for (let i = 0; i < 3; i++) {
    try {
      return JSON.parse(v);
    } catch {
      try {
        v = decodeURIComponent(v);
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * One-shot flash message set by server actions (cookie `sd_flash`).
 * The server passes the cookie on every render (`raw`) so the message also appears after an action's
 * soft redirect, not only on a full page load.
 */
export function Flash({ raw }: { raw?: string }) {
  const [msg, setMsg] = useState<Msg | null>(null);
  useEffect(() => {
    const fromCookie = document.cookie.split("; ").find((c) => c.startsWith("sd_flash="))?.slice(9);
    const value = raw || fromCookie;
    if (!value) return;
    const m = parse(value);
    if (m?.message) setMsg(m);
    document.cookie = "sd_flash=; Max-Age=0; path=/";
  }, [raw]);
  if (!msg) return null;
  const ok = msg.kind === "ok";
  return (
    <div role="status" className={`no-print mb-5 flex items-start gap-2.5 rounded-md border bg-white px-3.5 py-2.5 text-[13.5px] shadow-pop ${ok ? "border-emerald-200" : "border-red-200"}`}>
      <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${ok ? "bg-emerald-500" : "bg-red-500"}`} />
      <span className={`flex-1 ${ok ? "text-slate-800" : "text-red-800"}`}>{msg.message}</span>
      <button onClick={() => setMsg(null)} aria-label="close" className="-me-1 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}

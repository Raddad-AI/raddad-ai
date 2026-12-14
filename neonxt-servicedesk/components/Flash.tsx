"use client";
import { useEffect, useState } from "react";

/** Reads the one-shot flash cookie set by server actions and clears it. */
export function Flash() {
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; message: string } | null>(null);
  useEffect(() => {
    const m = document.cookie.split("; ").find((c) => c.startsWith("sd_flash="));
    if (m) {
      try {
        setMsg(JSON.parse(decodeURIComponent(decodeURIComponent(m.slice(9)))));
      } catch {}
      document.cookie = "sd_flash=; Max-Age=0; path=/";
    }
  }, []);
  if (!msg) return null;
  return (
    <div className={`no-print mb-4 flex items-start justify-between gap-3 rounded-md border-s-4 px-4 py-3 text-sm ${msg.kind === "ok" ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-red-500 bg-red-50 text-red-800"}`}>
      <span>{msg.message}</span>
      <button onClick={() => setMsg(null)} className="text-lg leading-none opacity-60 hover:opacity-100">×</button>
    </div>
  );
}

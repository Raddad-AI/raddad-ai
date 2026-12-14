/** Shared server-safe UI primitives. Keep every page consistent by using these. */
import Link from "next/link";
import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, code, actions }: { title: string; subtitle?: string; code?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2">
          {code && <span className="rounded bg-accent-400 px-2 py-0.5 text-xs font-bold text-brand-900">{code}</span>}
          <h1 className="text-2xl font-bold text-brand-700">{title}</h1>
        </div>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, actions, className = "" }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-bold text-brand-700">{title}</h2>
          {actions}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, href, tone = "brand", hint }: { label: string; value: ReactNode; href?: string; tone?: "brand" | "red" | "amber" | "green" | "slate"; hint?: string }) {
  const tones: Record<string, string> = { brand: "text-brand-700", red: "text-red-600", amber: "text-amber-600", green: "text-emerald-600", slate: "text-slate-700" };
  const inner = (
    <div className="card h-full p-4 transition hover:border-brand-500">
      <div className="text-xs font-semibold text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${tones[tone]}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-400">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

const BADGE: Record<string, string> = {
  New: "bg-indigo-100 text-indigo-700", Assigned: "bg-sky-100 text-sky-700", InProgress: "bg-blue-100 text-blue-700",
  Pending: "bg-amber-100 text-amber-700", Resolved: "bg-emerald-100 text-emerald-700", Closed: "bg-slate-200 text-slate-700",
  Rejected: "bg-red-100 text-red-700", Cancelled: "bg-slate-200 text-slate-500",
  Critical: "bg-red-100 text-red-700", High: "bg-orange-100 text-orange-700", Normal: "bg-teal-100 text-teal-700", Low: "bg-slate-100 text-slate-600",
  Medium: "bg-amber-100 text-amber-700",
  approved: "bg-emerald-100 text-emerald-700", rejected: "bg-red-100 text-red-700", pending: "bg-amber-100 text-amber-700", no_rule: "bg-red-100 text-red-700",
  Open: "bg-sky-100 text-sky-700", Blocked: "bg-slate-200 text-slate-600", Done: "bg-emerald-100 text-emerald-700",
  ok: "bg-emerald-100 text-emerald-700", warning: "bg-amber-100 text-amber-700", breached: "bg-red-100 text-red-700",
  active: "bg-emerald-100 text-emerald-700", inactive: "bg-slate-200 text-slate-600", draft: "bg-amber-100 text-amber-700", published: "bg-emerald-100 text-emerald-700", retired: "bg-slate-200 text-slate-500",
};
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  const cls = (tone && BADGE[tone]) ?? (typeof children === "string" && BADGE[children]) ?? "bg-slate-100 text-slate-700";
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{children}</div>;
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {items.map(([k, v], i) => (
        <div key={i} className="flex justify-between gap-3 border-b border-slate-100 py-1">
          <dt className="text-slate-500">{k}</dt>
          <dd className="text-end font-medium">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Tabs({ tabs, active }: { tabs: { href: string; label: string; key: string; count?: number }[]; active: string }) {
  return (
    <div className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} className={`-mb-px rounded-t-md px-3 py-2 text-sm ${t.key === active ? "border border-b-white border-slate-200 bg-white font-semibold text-brand-700" : "text-slate-500 hover:text-brand-600"}`}>
          {t.label}
          {t.count !== undefined && <span className="ms-1 rounded-full bg-slate-100 px-1.5 text-xs">{t.count}</span>}
        </Link>
      ))}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const c = { info: "border-brand-500 bg-brand-50 text-brand-900", warn: "border-amber-500 bg-amber-50 text-amber-900", error: "border-red-500 bg-red-50 text-red-800", ok: "border-emerald-500 bg-emerald-50 text-emerald-800" }[tone];
  return <div className={`mb-4 rounded-md border-s-4 px-4 py-3 text-sm ${c}`}>{children}</div>;
}

/** Shows the BRD requirement ids a screen implements – handy for acceptance walkthroughs. */
export function Req({ ids }: { ids: string }) {
  return <span className="ms-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">{ids}</span>;
}

/**
 * Neonxt UI primitives (server-safe). Every screen composes these so spacing, type and colour stay consistent.
 * Design rules: neutral surfaces, one brand ink, colour only carries meaning (status/severity), no decoration.
 */
import Link from "next/link";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

/* ---------------------------------------------------------------- Page header */
export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: string; code?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[12px] font-medium text-slate-500">{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold leading-8 tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-[13.5px] leading-6 text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/* ---------------------------------------------------------------- Card */
export function Card({ title, children, actions, className = "", flush = false }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="flex min-h-[48px] items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-2.5">
          <h2 className="flex items-center text-[14px] font-semibold text-slate-900">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  );
}

/* ---------------------------------------------------------------- KPI tile */
const STAT_DOT: Record<string, string> = { brand: "bg-brand-500", red: "bg-red-500", amber: "bg-amber-500", green: "bg-emerald-500", slate: "bg-slate-400" };
export function Stat({ label, value, href, tone = "brand", hint }: { label: string; value: ReactNode; href?: string; tone?: "brand" | "red" | "amber" | "green" | "slate"; hint?: string }) {
  const alarming = tone === "red" && value !== 0 && value !== "0";
  const inner = (
    <div className={`card group h-full px-4 py-3.5 transition-colors ${href ? "hover:border-slate-300 hover:bg-slate-50/60" : ""}`}>
      <div className="flex items-center gap-2 text-[12.5px] text-slate-500">
        <span className={`h-1.5 w-1.5 rounded-full ${STAT_DOT[tone]}`} />
        <span className="truncate">{label}</span>
        {href && <Icon name="chevron" size={14} className="ms-auto text-slate-300 transition-colors group-hover:text-slate-500 rtl:rotate-180" />}
      </div>
      <div className={`mt-1.5 text-[26px] font-semibold leading-8 tracking-tight ${alarming ? "text-red-700" : "text-slate-900"}`}>{value}</div>
      {hint && <div className="mt-0.5 text-[12px] text-slate-400">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block">{inner}</Link> : inner;
}

/* ---------------------------------------------------------------- Status badge */
type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "brand";
const TONE: Record<Tone, string> = {
  success: "bg-emerald-50 text-emerald-800 ring-emerald-600/15",
  warning: "bg-amber-50 text-amber-800 ring-amber-600/20",
  danger: "bg-red-50 text-red-700 ring-red-600/15",
  info: "bg-sky-50 text-sky-800 ring-sky-600/15",
  brand: "bg-brand-50 text-brand-800 ring-brand-600/15",
  neutral: "bg-slate-100 text-slate-600 ring-slate-500/15",
};
const DOT: Record<Tone, string> = { success: "bg-emerald-500", warning: "bg-amber-500", danger: "bg-red-500", info: "bg-sky-500", brand: "bg-brand-500", neutral: "bg-slate-400" };

/** Known values → semantic tone. Anything else falls back to keyword matching, then neutral. */
const KNOWN: Record<string, Tone> = {
  New: "brand", Assigned: "info", InProgress: "info", Pending: "warning", Resolved: "success", Closed: "neutral", Rejected: "danger", Cancelled: "neutral",
  Critical: "danger", High: "warning", Medium: "warning", Normal: "info", Low: "neutral",
  approved: "success", rejected: "danger", pending: "warning", no_rule: "danger", not_required: "neutral",
  Open: "info", Blocked: "neutral", Done: "success", ok: "success", warning: "warning", breached: "danger",
  active: "success", inactive: "neutral", draft: "warning", published: "success", retired: "neutral",
  slate: "neutral", red: "danger", amber: "warning", green: "success", brand: "brand",
};
function toneOf(v: string): Tone {
  if (KNOWN[v]) return KNOWN[v];
  const s = v.toLowerCase();
  if (/(fail|reject|breach|lost|critical|overdue|expired|error|denied|missing|terminat|blocked_|stolen)/.test(s)) return "danger";
  if (/(pend|wait|warn|draft|review|maint|repair|hold|reserved|due|investig|suspend)/.test(s)) return "warning";
  if (/(done|ok|approv|activ|resolv|publish|availab|ready|verif|complet|process|confirm|success|sent|valid|in_?stock|returned)/.test(s)) return "success";
  if (/(new|open|assign|progress|execut|test|schedul|allocat|issued|planned|running)/.test(s)) return "info";
  return "neutral";
}
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  const key = tone ?? (typeof children === "string" ? children : "");
  const t = toneOf(String(key));
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[12px] font-medium leading-5 ring-1 ring-inset ${TONE[t]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOT[t]}`} />
      {children}
    </span>
  );
}

/* ---------------------------------------------------------------- Empty state */
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-200 px-6 py-10 text-center">
      <Icon name="inbox" size={22} className="mb-2 text-slate-300" />
      <div className="text-[13px] text-slate-500">{children}</div>
    </div>
  );
}

/* ---------------------------------------------------------------- Key / value list */
export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-8 text-[13.5px] sm:grid-cols-2">
      {items.map(([k, v], i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 border-b border-slate-100 py-2">
          <dt className="shrink-0 text-slate-500">{k}</dt>
          <dd className="min-w-0 text-end font-medium text-slate-900">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ---------------------------------------------------------------- Tabs (underline) */
export function Tabs({ tabs, active }: { tabs: { href: string; label: string; key: string; count?: number }[]; active: string }) {
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <Link key={t.key} href={t.href} className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px] transition-colors ${on ? "border-brand-700 font-medium text-slate-900" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"}`}>
            {t.label}
            {t.count !== undefined && <span className={`rounded px-1.5 text-[11px] leading-5 ${on ? "bg-brand-50 text-brand-800" : "bg-slate-100 text-slate-500"}`}>{t.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/* ---------------------------------------------------------------- Field */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-slate-400">{hint}</span>}
    </label>
  );
}

/* ---------------------------------------------------------------- Inline notice */
const NOTICE = {
  info: { box: "border-slate-200 bg-slate-50 text-slate-700", icon: "info", ic: "text-brand-600" },
  warn: { box: "border-amber-200 bg-amber-50/70 text-amber-900", icon: "alert", ic: "text-amber-600" },
  error: { box: "border-red-200 bg-red-50/70 text-red-800", icon: "alert", ic: "text-red-600" },
  ok: { box: "border-emerald-200 bg-emerald-50/70 text-emerald-800", icon: "check", ic: "text-emerald-600" },
} as const;
export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const n = NOTICE[tone];
  return (
    <div className={`mb-4 flex gap-2.5 rounded-md border px-3.5 py-3 text-[13.5px] leading-6 ${n.box}`}>
      <Icon name={n.icon} size={17} className={`mt-0.5 ${n.ic}`} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * BRD requirement reference. Hidden in normal use; visible in "acceptance mode"
 * (cookie sd_req=1, toggled from /api/req) for walkthroughs against the BRD.
 */
export function Req({ ids }: { ids: string }) {
  if (cookies().get("sd_req")?.value !== "1") return null;
  return <span className="ms-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-normal text-slate-500">{ids}</span>;
}

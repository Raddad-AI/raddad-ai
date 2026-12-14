/** Shared server helpers for module 09 pages. */
import { Badge } from "@/components/ui";
import { al, type AssetFilter } from "@/lib/modules/assets";
import type { Lang } from "@/lib/i18n";

const TONE: Record<string, string> = {
  Available: "active", Ready: "active", New: "Open", Good: "active", Assigned: "Assigned", Confirmed: "approved", Reserved: "pending", Pending: "pending",
  Returned: "Closed", Fair: "Medium", Damaged: "rejected", Maintenance: "Medium", Inspection: "pending", Lost: "rejected", Retired: "retired",
  Cancelled: "Cancelled", Open: "Open", Completed: "Done", Approved: "approved", Received: "approved",
  found: "active", missing: "rejected", unexpected: "High", location_mismatch: "Medium", holder_mismatch: "Medium", status_mismatch: "Medium",
};
export function SBadge({ v, lang }: { v?: string; lang: Lang }) {
  return <Badge tone={TONE[v ?? ""] ?? "inactive"}>{al(v, lang)}</Badge>;
}
export const FILTER_KEYS: (keyof AssetFilter)[] = ["q", "type", "employee", "department", "branch", "from", "to", "allocation", "service", "condition", "vendor", "view"];
export function pickFilter(sp: Record<string, string | undefined>): AssetFilter {
  const f: AssetFilter = {};
  for (const k of FILTER_KEYS) if (sp[k]) (f as any)[k] = sp[k];
  return f;
}
export function qs(f: Record<string, string | undefined>, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}
export function lines(s: string) {
  return s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
}
import { i18n } from "@/lib/session";
/** Translation for use inside server actions (avoids capturing non-serializable closures). */
export const tr = (ar: string, en: string) => i18n().t(ar, en);
export const curLang = () => i18n().lang;

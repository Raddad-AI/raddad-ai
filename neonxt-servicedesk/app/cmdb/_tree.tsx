import Link from "next/link";
import type { MapNode } from "@/lib/modules/cmdb";
import { ciTypeLabel } from "@/lib/modules/cmdb";

/** Server-rendered dependency map (nested list); unconfirmed links are marked "Unknown". */
export function MapTree({ nodes, lang, arrow = "→" }: { nodes: MapNode[]; lang: "ar" | "en"; arrow?: string }) {
  if (!nodes.length) return null;
  return (
    <ul className="ms-4 border-s border-slate-200 ps-3">
      {nodes.map((n) => (
        <li key={(n.rel?.id ?? "") + n.ci.id} className="py-0.5 text-sm">
          <span className="text-slate-400">{arrow} {n.rel?.type} </span>
          <Link className="link" href={`/cmdb/${n.ci.id}`}>{n.ci.name}</Link>
          <span className="ms-1 text-xs text-slate-400">({ciTypeLabel(n.ci.type, lang)})</span>
          {n.unknown && <span className="ms-1 rounded bg-amber-100 px-1.5 text-[10px] font-bold text-amber-800">{lang === "ar" ? "غير معروف – علاقة غير مؤكدة" : "Unknown – unconfirmed"}</span>}
          <MapTree nodes={n.children} lang={lang} arrow={arrow} />
        </li>
      ))}
    </ul>
  );
}

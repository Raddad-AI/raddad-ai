"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function SideNav({ sections }: { sections: { title: string; items: { href: string; label: string; module: string }[] }[] }) {
  const path = usePathname();
  return (
    <nav className="space-y-5">
      {sections.map((s) => (
        <div key={s.title}>
          <div className="mb-1 px-3 text-[11px] font-bold uppercase tracking-wider text-brand-100/70">{s.title}</div>
          {s.items.map((i) => {
            const active = i.href === "/" ? path === "/" : path.startsWith(i.href);
            return (
              <Link key={i.href} href={i.href} className={`flex items-center justify-between rounded-md px-3 py-1.5 text-sm ${active ? "bg-white/15 font-semibold text-white" : "text-brand-50 hover:bg-white/10"}`}>
                <span>{i.label}</span>
                <span className="font-mono text-[10px] opacity-50">{i.module}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

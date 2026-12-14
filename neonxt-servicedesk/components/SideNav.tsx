"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export interface NavSectionView { title: string; items: { href: string; label: string; icon: ReactNode; badge?: number }[] }

export function SideNav({ sections }: { sections: NavSectionView[] }) {
  const path = usePathname();
  return (
    <nav className="space-y-6">
      {sections.map((s) => (
        <div key={s.title}>
          <div className="mb-1.5 px-2.5 text-[11.5px] font-medium text-slate-400">{s.title}</div>
          <ul className="space-y-0.5">
            {s.items.map((i) => {
              const active = i.href === "/" ? path === "/" : path === i.href || path.startsWith(i.href + "/");
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    className={`group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors ${active ? "bg-brand-50 font-medium text-brand-900" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}
                  >
                    {active && <span className="absolute inset-y-1.5 start-0 w-[3px] rounded-full bg-accent-500" />}
                    <span className={active ? "text-brand-700" : "text-slate-400 group-hover:text-slate-600"}>{i.icon}</span>
                    <span className="truncate">{i.label}</span>
                    {!!i.badge && <span className="ms-auto rounded bg-amber-100 px-1.5 text-[11px] font-medium leading-5 text-amber-800">{i.badge}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

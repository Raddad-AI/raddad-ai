import "./globals.css";
import type { ReactNode } from "react";
import "@/lib/boot";
import { currentUser, i18n } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Flash } from "@/components/Flash";
import { startScheduler } from "@/lib/scheduler";

export const dynamic = "force-dynamic";
export const metadata = { title: "Neonxt ServiceDesk" };

export default function RootLayout({ children }: { children: ReactNode }) {
  startScheduler();
  const { lang, dir } = i18n();
  const user = currentUser();
  return (
    <html lang={lang} dir={dir}>
      <body>
        {user ? (
          <Shell user={user} lang={lang}>{children}</Shell>
        ) : (
          <main className="mx-auto max-w-5xl p-6"><Flash />{children}</main>
        )}
      </body>
    </html>
  );
}

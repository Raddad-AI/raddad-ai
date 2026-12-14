import "./globals.css";
import type { ReactNode } from "react";
import "@/lib/boot";
import { currentUser, i18n } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { startScheduler } from "@/lib/scheduler";
import { IBM_Plex_Sans_Arabic } from "next/font/google";

const plex = IBM_Plex_Sans_Arabic({ subsets: ["arabic", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans", display: "swap" });

export const dynamic = "force-dynamic";
export const metadata = { title: "Neonxt ServiceDesk" };

export default function RootLayout({ children }: { children: ReactNode }) {
  startScheduler();
  const { lang, dir } = i18n();
  const user = currentUser();
  return (
    <html lang={lang} dir={dir} className={plex.variable}>
      <body>
        {user ? (
          <Shell user={user} lang={lang}>{children}</Shell>
        ) : (
          <>{children}</>
        )}
      </body>
    </html>
  );
}

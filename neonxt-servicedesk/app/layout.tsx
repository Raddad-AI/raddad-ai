import { syncDb } from "@/lib/remote";
import "./globals.css";
import type { ReactNode } from "react";
import "@/lib/boot";
import { currentUser, i18n } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { startScheduler } from "@/lib/scheduler";
import { Readex_Pro } from "next/font/google";

// BCare brand typeface (Readex Pro, as used on bcare.com.sa).
const plex = Readex_Pro({ subsets: ["arabic", "latin"], weight: ["300", "400", "500", "600", "700"], variable: "--font-sans", display: "swap" });

export const dynamic = "force-dynamic";
export const metadata = { title: "NEONXT ITSM · BCare", icons: { icon: "/brand/bcare-icon.svg" } };

export default async function RootLayout({ children }: { children: ReactNode }) {
  await syncDb();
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

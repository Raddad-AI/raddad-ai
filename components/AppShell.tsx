'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Bot, CreditCard, Home, MessageCircle, Plug, Settings, Users, BarChart3, BookOpen } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { dictionary, isArabic, type Lang } from '@/lib/i18n';
import { LanguageToggle } from './LanguageToggle';
import { UserMenu } from './UserMenu';
import { supabaseBrowser } from '@/lib/supabase-browser';

const icons = [Home, MessageCircle, Users, BookOpen, Plug, BarChart3, CreditCard, Settings];
const hrefs = ['/dashboard','/conversations','/leads','/bot-knowledge','/whatsapp','/reports','/billing','/settings'];

export function AppShell({ children, lang = 'ar', active = 'dashboard' }: { children: React.ReactNode; lang?: Lang; active?: string }) {
  const d = dictionary[lang];
  const labels = [d.dashboard, d.conversations, d.leads, d.botKnowledge, d.whatsapp, d.reports, d.billing, d.settings];
  const keys = ['dashboard','conversations','leads','bot-knowledge','whatsapp','reports','billing','settings'];
  const rtl = isArabic(lang);
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function checkUser() {
      const { data } = await supabaseBrowser.auth.getUser();
      if (!mounted) return;
      if (!data.user) {
        router.replace(`/auth/login?lang=${lang}&next=${encodeURIComponent(pathname)}`);
        return;
      }
      setUser(data.user);
      setChecking(false);
    }

    checkUser();

    const { data: listener } = supabaseBrowser.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        router.replace(`/auth/login?lang=${lang}`);
        return;
      }
      setUser(session.user);
      setChecking(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [lang, pathname, router]);

  if (checking) {
    return (
      <div className={rtl ? 'rtl min-h-screen bg-slate-50 p-8' : 'ltr min-h-screen bg-slate-50 p-8'}>
        <div className="mx-auto mt-24 max-w-xl rounded-[2rem] border border-slate-200 bg-white p-10 text-center shadow-sm">
          <div className="mx-auto mb-5 h-12 w-12 animate-pulse rounded-2xl bg-brand-100" />
          <h1 className="text-2xl font-bold text-slate-950">{rtl ? 'جاري التحقق من تسجيل الدخول...' : 'Checking your session...'}</h1>
          <p className="mt-3 text-slate-500">{rtl ? 'يرجى الانتظار لحظة.' : 'Please wait a moment.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={rtl ? 'rtl min-h-screen' : 'ltr min-h-screen'}>
      <aside className={`fixed top-0 h-full w-72 bg-slate-950 p-6 text-white ${rtl ? 'right-0' : 'left-0'}`}>
        <div className="mb-10">
          <div className="text-2xl font-bold">{d.product}</div>
          <div className="mt-1 text-sm text-slate-300">{d.tagline}</div>
        </div>
        <nav className="space-y-2">
          {labels.map((label, i) => {
            const Icon = icons[i];
            const selected = active === keys[i];
            return (
              <Link key={label} href={`${hrefs[i]}?lang=${lang}`} className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold ${selected ? 'bg-brand-600' : 'text-slate-300 hover:bg-slate-800'}`}>
                <Icon size={18} />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>
      <main className={`${rtl ? 'mr-72' : 'ml-72'} min-h-screen p-8`}>
        <div className="mb-6 flex items-center justify-between gap-4">
          <LanguageToggle lang={lang} path="/dashboard" />
        </div>
        <div className="mb-6"><UserMenu lang={lang} user={user} /></div>
        {children}
      </main>
    </div>
  );
}

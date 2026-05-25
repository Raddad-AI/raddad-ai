'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import type { Lang } from '@/lib/i18n';
import { supabaseBrowser } from '@/lib/supabase-browser';

function LogoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lang: Lang = searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  const [done, setDone] = useState(false);

  useEffect(() => {
    async function logout() {
      await supabaseBrowser.auth.signOut();
      setDone(true);
      setTimeout(() => router.replace(`/?lang=${lang}`), 800);
    }
    logout();
  }, [lang, router]);

  return (
    <main className={rtl ? 'rtl min-h-screen p-8' : 'ltr min-h-screen p-8'}>
      <div className="mx-auto mt-24 max-w-xl rounded-[2rem] border border-slate-200 bg-white p-10 text-center shadow-sm">
        <h1 className="text-3xl font-bold text-slate-950">{done ? (rtl ? 'تم تسجيل الخروج' : 'You are logged out') : (rtl ? 'جاري تسجيل الخروج...' : 'Signing out...')}</h1>
        <p className="mt-4 leading-8 text-slate-500">{rtl ? 'سيتم تحويلك إلى الصفحة الرئيسية خلال لحظات.' : 'You will be redirected to the home page shortly.'}</p>
        <Link href={`/?lang=${lang}`} className="mt-8 inline-block rounded-2xl bg-brand-600 px-6 py-3 font-bold text-white">{rtl ? 'العودة للصفحة الرئيسية' : 'Back to home'}</Link>
      </div>
    </main>
  );
}

export default function Logout() {
  return (
    <Suspense fallback={<main className="min-h-screen p-8">Loading...</main>}>
      <LogoutContent />
    </Suspense>
  );
}

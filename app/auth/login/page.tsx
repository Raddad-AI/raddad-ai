'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
import type { Lang } from '@/lib/i18n';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { getAuthErrorMessage } from '@/lib/auth';

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lang: Lang = searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);

    const { error } = await supabaseBrowser.auth.signInWithPassword({ email, password });
    setLoading(false);

    if (error) {
      setError(getAuthErrorMessage(error.message, lang));
      return;
    }

    router.replace(`/dashboard?lang=${lang}`);
    router.refresh();
  }

  return (
    <main className={rtl ? 'rtl min-h-screen p-8' : 'ltr min-h-screen p-8'}>
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm md:grid-cols-2">
        <div className="bg-slate-950 p-12 text-white">
          <h1 className="text-4xl font-bold leading-tight">{rtl ? 'ابدأ إدارة واتساب عملك باحتراف' : 'Manage business WhatsApp professionally'}</h1>
          <p className="mt-6 leading-8 text-slate-300">{rtl ? 'لوحة واحدة للردود الآلية، العملاء المحتملين، المتابعة، والتقارير اليومية.' : 'One dashboard for auto replies, leads, follow-ups, and daily reports.'}</p>
        </div>
        <form onSubmit={handleSubmit} className="p-12">
          <h2 className="text-3xl font-bold">{rtl ? 'تسجيل الدخول' : 'Sign in'}</h2>
          <p className="mt-2 text-slate-500">{rtl ? 'مرحباً بعودتك، أدخل بيانات الدخول.' : 'Welcome back. Enter your details.'}</p>

          {error ? <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</div> : null}

          <label className="mt-8 block text-sm font-semibold text-slate-600">{rtl ? 'البريد الإلكتروني' : 'Email'}</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder="name@company.com" type="email" required />
          <label className="mt-5 block text-sm font-semibold text-slate-600">{rtl ? 'كلمة المرور' : 'Password'}</label>
          <input value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" type="password" placeholder="••••••••" minLength={6} required />
          <button disabled={loading} type="submit" className="mt-8 block w-full rounded-2xl bg-brand-600 px-5 py-3 text-center font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
            {loading ? (rtl ? 'جاري الدخول...' : 'Signing in...') : (rtl ? 'دخول' : 'Sign in')}
          </button>
          <Link href={`/auth/signup?lang=${lang}`} className="mt-5 block text-sm font-bold text-brand-700">{rtl ? 'ليس لديك حساب؟ إنشاء حساب جديد' : 'New here? Create an account'}</Link>
        </form>
      </div>
    </main>
  );
}

export default function Login() {
  return (
    <Suspense fallback={<main className="min-h-screen p-8">Loading...</main>}>
      <LoginContent />
    </Suspense>
  );
}

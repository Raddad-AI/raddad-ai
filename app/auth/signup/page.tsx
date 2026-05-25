'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
import type { Lang } from '@/lib/i18n';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { getAuthErrorMessage } from '@/lib/auth';

function SignupContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lang: Lang = searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  const [companyName, setCompanyName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);

    const { data, error } = await supabaseBrowser.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/login?lang=${lang}`,
        data: {
          full_name: fullName,
          company_name: companyName,
          language: lang,
        },
      },
    });

    if (error) {
      setLoading(false);
      setError(getAuthErrorMessage(error.message, lang));
      return;
    }

    // Create the first business record when a session exists immediately.
    // If Supabase email confirmation is enabled, the user must confirm email first.
    if (data.session) {
      await supabaseBrowser.from('businesses').insert({
        owner_id: data.user?.id,
        name: companyName,
        language: lang,
      });
      setLoading(false);
      router.replace(`/onboarding?lang=${lang}`);
      router.refresh();
      return;
    }

    setLoading(false);
    setNotice(rtl ? 'تم إنشاء الحساب. افتح بريدك الإلكتروني واضغط رابط التأكيد، ثم سجّل الدخول.' : 'Account created. Please confirm your email, then sign in.');
  }

  return (
    <main className={rtl ? 'rtl min-h-screen p-8' : 'ltr min-h-screen p-8'}>
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm md:grid-cols-2">
        <div className="bg-slate-950 p-12 text-white">
          <h1 className="text-4xl font-bold leading-tight">{rtl ? 'جهّز مساعد واتساب خلال دقائق' : 'Set up your WhatsApp assistant in minutes'}</h1>
          <p className="mt-6 leading-8 text-slate-300">{rtl ? 'أضف معلومات نشاطك، الخدمات، الأسعار، ونبرة الرد.' : 'Add your business info, services, prices, and tone of voice.'}</p>
        </div>
        <form onSubmit={handleSubmit} className="p-12">
          <h2 className="text-3xl font-bold">{rtl ? 'إنشاء حساب جديد' : 'Create account'}</h2>
          {error ? <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</div> : null}
          {notice ? <div className="mt-6 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm font-semibold text-brand-800">{notice}</div> : null}

          <label className="mt-8 block text-sm font-semibold text-slate-600">{rtl ? 'اسمك' : 'Your name'}</label>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'أيمن عبدالرحيم' : 'Ayman Abdulrahim'} required />
          <label className="mt-5 block text-sm font-semibold text-slate-600">{rtl ? 'اسم الشركة' : 'Company name'}</label>
          <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'عيادة النخبة الطبية' : 'Elite Clinic'} required />
          <label className="mt-5 block text-sm font-semibold text-slate-600">{rtl ? 'البريد الإلكتروني' : 'Email'}</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder="name@company.com" type="email" required />
          <label className="mt-5 block text-sm font-semibold text-slate-600">{rtl ? 'كلمة المرور' : 'Password'}</label>
          <input value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" type="password" placeholder="••••••••" minLength={6} required />
          <button disabled={loading} type="submit" className="mt-8 block w-full rounded-2xl bg-brand-600 px-5 py-3 text-center font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
            {loading ? (rtl ? 'جاري إنشاء الحساب...' : 'Creating account...') : (rtl ? 'إنشاء الحساب' : 'Create account')}
          </button>
          <Link href={`/auth/login?lang=${lang}`} className="mt-5 block text-sm font-bold text-brand-700">{rtl ? 'لديك حساب بالفعل؟ تسجيل الدخول' : 'Already have an account? Sign in'}</Link>
        </form>
      </div>
    </main>
  );
}

export default function Signup() {
  return (
    <Suspense fallback={<main className="min-h-screen p-8">Loading...</main>}>
      <SignupContent />
    </Suspense>
  );
}

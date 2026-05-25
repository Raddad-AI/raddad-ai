'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import type { Lang } from '@/lib/i18n';
import { supabaseBrowser } from '@/lib/supabase-browser';

type BusinessForm = {
  name: string;
  business_type: string;
  description: string;
  working_hours: string;
  booking_url: string;
  language: Lang;
  services: string;
  faqs: string;
  reply_rules: string;
  tone: string;
};

const emptyForm = (lang: Lang): BusinessForm => ({
  name: '',
  business_type: '',
  description: '',
  working_hours: '',
  booking_url: '',
  language: lang,
  services: '',
  faqs: '',
  reply_rules: '',
  tone: lang === 'ar' ? 'ودي ومهني' : 'Friendly and professional',
});

export default function Onboarding() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lang: Lang = searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  const [user, setUser] = useState<User | null>(null);
  const [form, setForm] = useState<BusinessForm>(() => emptyForm(lang));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let mounted = true;

    async function loadData() {
      setLoading(true);
      setError('');

      const { data: authData } = await supabaseBrowser.auth.getUser();
      const currentUser = authData.user;

      if (!currentUser) {
        router.replace(`/auth/login?lang=${lang}&next=/onboarding`);
        return;
      }

      if (!mounted) return;
      setUser(currentUser);

      const { data: business, error: businessError } = await supabaseBrowser
        .from('businesses')
        .select('id,name,business_type,description,working_hours,booking_url,language,bot_knowledge(services,faqs,reply_rules,tone)')
        .eq('owner_id', currentUser.id)
        .maybeSingle();

      if (!mounted) return;

      if (businessError) {
        setError(rtl ? 'تعذر تحميل بيانات النشاط. تأكد من تشغيل ملف SQL في Supabase.' : 'Could not load business data. Make sure you ran the SQL file in Supabase.');
      }

      if (business) {
        const knowledge = Array.isArray(business.bot_knowledge) ? business.bot_knowledge[0] : business.bot_knowledge;
        setForm({
          name: business.name || '',
          business_type: business.business_type || '',
          description: business.description || '',
          working_hours: business.working_hours || '',
          booking_url: business.booking_url || '',
          language: business.language === 'en' ? 'en' : 'ar',
          services: knowledge?.services || '',
          faqs: knowledge?.faqs || '',
          reply_rules: knowledge?.reply_rules || '',
          tone: knowledge?.tone || (rtl ? 'ودي ومهني' : 'Friendly and professional'),
        });
      } else {
        setForm((current) => ({
          ...current,
          name: currentUser.user_metadata?.company_name || '',
          language: lang,
        }));
      }

      setLoading(false);
    }

    loadData();
    return () => {
      mounted = false;
    };
  }, [lang, router, rtl]);

  function updateField<K extends keyof BusinessForm>(field: K, value: BusinessForm[K]) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;

    setSaving(true);
    setError('');
    setSuccess('');

    const { data: business, error: businessError } = await supabaseBrowser
      .from('businesses')
      .upsert(
        {
          owner_id: user.id,
          name: form.name,
          business_type: form.business_type,
          description: form.description,
          working_hours: form.working_hours,
          booking_url: form.booking_url,
          language: form.language,
        },
        { onConflict: 'owner_id' }
      )
      .select('id')
      .single();

    if (businessError || !business) {
      setSaving(false);
      setError(rtl ? 'لم يتم حفظ بيانات النشاط. تأكد من تطبيق ملف SQL المحدث في Supabase.' : 'Business data was not saved. Make sure you applied the updated SQL file in Supabase.');
      return;
    }

    const { error: knowledgeError } = await supabaseBrowser
      .from('bot_knowledge')
      .upsert(
        {
          business_id: business.id,
          services: form.services,
          faqs: form.faqs,
          reply_rules: form.reply_rules,
          tone: form.tone,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'business_id' }
      );

    if (knowledgeError) {
      setSaving(false);
      setError(rtl ? 'تم حفظ النشاط، لكن لم يتم حفظ معرفة البوت. تأكد من ملف SQL المحدث.' : 'Business was saved, but bot knowledge was not saved. Check the updated SQL file.');
      return;
    }

    await supabaseBrowser.auth.updateUser({
      data: {
        company_name: form.name,
        language: form.language,
      },
    });

    setSaving(false);
    setSuccess(rtl ? 'تم حفظ بيانات النشاط بنجاح.' : 'Business setup saved successfully.');
    router.replace(`/dashboard?lang=${form.language}`);
    router.refresh();
  }

  if (loading) {
    return (
      <main className={rtl ? 'rtl min-h-screen bg-slate-50 p-8' : 'ltr min-h-screen bg-slate-50 p-8'}>
        <section className="mx-auto mt-24 max-w-xl rounded-[2rem] border border-slate-200 bg-white p-10 text-center shadow-sm">
          <div className="mx-auto mb-5 h-12 w-12 animate-pulse rounded-2xl bg-brand-100" />
          <h1 className="text-2xl font-bold">{rtl ? 'جاري تحميل إعدادات النشاط...' : 'Loading business setup...'}</h1>
          <p className="mt-3 text-slate-500">{rtl ? 'يرجى الانتظار لحظة.' : 'Please wait a moment.'}</p>
        </section>
      </main>
    );
  }

  return (
    <main className={rtl ? 'rtl min-h-screen bg-slate-50 p-8' : 'ltr min-h-screen bg-slate-50 p-8'}>
      <section className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold text-slate-950">{rtl ? 'إعداد النشاط' : 'Business setup'}</h1>
            <p className="mt-3 max-w-2xl text-slate-500">
              {rtl
                ? 'أدخل معلومات نشاطك والخدمات والأسئلة الشائعة. سيستخدمها مساعد واتساب للرد على العملاء بدقة.'
                : 'Add your business details, services, and FAQs. The WhatsApp assistant will use them to answer customers accurately.'}
            </p>
          </div>
          <a href={`/dashboard?lang=${lang}`} className="rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-100">
            {rtl ? 'العودة للوحة التحكم' : 'Back to dashboard'}
          </a>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-4">
          {(rtl ? ['معلومات النشاط', 'الخدمات والأسعار', 'قواعد الرد', 'حفظ وتشغيل'] : ['Business info', 'Services & pricing', 'Reply rules', 'Save and run']).map((step, i) => (
            <div key={step} className={`rounded-3xl border p-5 ${i === 0 ? 'border-brand-200 bg-brand-50' : 'border-slate-200 bg-white'}`}>
              <div className="text-2xl font-bold text-brand-700">{i + 1}</div>
              <div className="mt-2 font-bold text-slate-950">{step}</div>
            </div>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-8 rounded-[2rem] border border-slate-200 bg-white p-8 shadow-sm">
          {error ? <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</div> : null}
          {success ? <div className="mb-6 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm font-semibold text-brand-800">{success}</div> : null}

          <div className="grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'اسم النشاط' : 'Business name'}</span>
              <input value={form.name} onChange={(e) => updateField('name', e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'مثال: عيادة النخبة الطبية' : 'Example: Elite Medical Clinic'} required />
            </label>
            <label className="block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'نوع النشاط' : 'Business type'}</span>
              <input value={form.business_type} onChange={(e) => updateField('business_type', e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'عيادة، صالون، متجر، مكتب خدمات...' : 'Clinic, salon, store, service office...'} required />
            </label>
          </div>

          <label className="mt-5 block">
            <span className="text-sm font-bold text-slate-600">{rtl ? 'وصف مختصر للنشاط' : 'Short business description'}</span>
            <textarea value={form.description} onChange={(e) => updateField('description', e.target.value)} className="mt-2 min-h-28 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'اكتب وصفاً يساعد البوت على فهم نشاطك.' : 'Write a short description to help the bot understand your business.'} />
          </label>

          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'ساعات العمل' : 'Working hours'}</span>
              <input value={form.working_hours} onChange={(e) => updateField('working_hours', e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'السبت - الخميس، 9 صباحاً - 9 مساءً' : 'Sat - Thu, 9 AM - 9 PM'} />
            </label>
            <label className="block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'رابط الحجز' : 'Booking link'}</span>
              <input value={form.booking_url} onChange={(e) => updateField('booking_url', e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder="https://booking.example.com" />
            </label>
          </div>

          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'لغة النظام الافتراضية' : 'Default language'}</span>
              <select value={form.language} onChange={(e) => updateField('language', e.target.value as Lang)} className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 outline-none focus:border-brand-600">
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'نبرة الرد' : 'Tone of voice'}</span>
              <input value={form.tone} onChange={(e) => updateField('tone', e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'ودي ومهني' : 'Friendly and professional'} />
            </label>
          </div>

          <label className="mt-5 block">
            <span className="text-sm font-bold text-slate-600">{rtl ? 'الخدمات والأسعار' : 'Services and prices'}</span>
            <textarea value={form.services} onChange={(e) => updateField('services', e.target.value)} className="mt-2 min-h-32 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'مثال: استشارة عامة 199 ريال، متابعة 99 ريال، حجز أولي مجاني.' : 'Example: General consultation SAR 199, follow-up SAR 99, initial booking free.'} />
          </label>

          <label className="mt-5 block">
            <span className="text-sm font-bold text-slate-600">{rtl ? 'الأسئلة الشائعة' : 'FAQs'}</span>
            <textarea value={form.faqs} onChange={(e) => updateField('faqs', e.target.value)} className="mt-2 min-h-32 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'مثال: هل يوجد تأمين؟ أين الموقع؟ ما طرق الدفع؟ ما سياسة الإلغاء؟' : 'Example: Do you accept insurance? Where are you located? What payment methods do you accept?'} />
          </label>

          <label className="mt-5 block">
            <span className="text-sm font-bold text-slate-600">{rtl ? 'قواعد الرد والتحويل للموظف' : 'Reply and handoff rules'}</span>
            <textarea value={form.reply_rules} onChange={(e) => updateField('reply_rules', e.target.value)} className="mt-2 min-h-32 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600" placeholder={rtl ? 'مثال: لا تؤكد الحجز قبل أخذ الاسم والوقت. إذا لم يعرف البوت الإجابة يحوّل المحادثة للموظف.' : 'Example: Do not confirm bookings before collecting name and time. If unsure, hand off to staff.'} />
          </label>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button disabled={saving} type="submit" className="rounded-2xl bg-brand-600 px-7 py-4 font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
              {saving ? (rtl ? 'جاري الحفظ...' : 'Saving...') : (rtl ? 'حفظ والانتقال للوحة التحكم' : 'Save and go to dashboard')}
            </button>
            <span className="text-sm text-slate-500">
              {rtl ? 'سيتم ربط هذه البيانات بحسابك الحالي.' : 'This data will be linked to your current account.'}
            </span>
          </div>
        </form>
      </section>
    </main>
  );
}

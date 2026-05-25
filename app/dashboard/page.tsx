'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import { MetricCard } from '@/components/MetricCard';
import type { Lang } from '@/lib/i18n';
import { supabaseBrowser } from '@/lib/supabase-browser';

type Business = {
  id: string;
  name: string;
  business_type: string | null;
  description: string | null;
  working_hours: string | null;
  booking_url: string | null;
  language: string | null;
  bot_knowledge?: Array<{
    services: string | null;
    faqs: string | null;
    reply_rules: string | null;
    tone: string | null;
  }>;
};

export default function Page() {
  const searchParams = useSearchParams();
  const lang: Lang = searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  const [business, setBusiness] = useState<Business | null>(null);
  const [loadingBusiness, setLoadingBusiness] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function loadBusiness() {
      setLoadingBusiness(true);
      const { data: authData } = await supabaseBrowser.auth.getUser();
      if (!authData.user) return;

      const { data } = await supabaseBrowser
        .from('businesses')
        .select('id,name,business_type,description,working_hours,booking_url,language,bot_knowledge(services,faqs,reply_rules,tone)')
        .eq('owner_id', authData.user.id)
        .maybeSingle();

      if (!mounted) return;
      setBusiness(data || null);
      setLoadingBusiness(false);
    }

    loadBusiness();
    return () => {
      mounted = false;
    };
  }, []);

  const knowledge = Array.isArray(business?.bot_knowledge) ? business?.bot_knowledge?.[0] : undefined;
  const setupItems = [
    {
      label: rtl ? 'بيانات النشاط' : 'Business info',
      done: Boolean(business?.name && business?.business_type),
    },
    {
      label: rtl ? 'الخدمات والأسعار' : 'Services and prices',
      done: Boolean(knowledge?.services),
    },
    {
      label: rtl ? 'الأسئلة الشائعة' : 'FAQs',
      done: Boolean(knowledge?.faqs),
    },
    {
      label: rtl ? 'قواعد الرد' : 'Reply rules',
      done: Boolean(knowledge?.reply_rules),
    },
  ];
  const completed = setupItems.filter((item) => item.done).length;

  return (
    <AppShell lang={lang} active="dashboard">
      <PageHeader
        title={business?.name ? (rtl ? `لوحة تحكم ${business.name}` : `${business.name} dashboard`) : (rtl ? 'لوحة التحكم' : 'Dashboard')}
        subtitle={rtl ? 'نظرة عامة على إعدادات نشاطك وأداء مساعد واتساب.' : 'Overview of your business setup and WhatsApp assistant performance.'}
      />

      {loadingBusiness ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-slate-500 shadow-sm">
          {rtl ? 'جاري تحميل بيانات النشاط...' : 'Loading business data...'}
        </div>
      ) : !business ? (
        <div className="rounded-[2rem] border border-amber-200 bg-amber-50 p-6 shadow-sm">
          <h2 className="text-xl font-bold text-amber-950">{rtl ? 'أكمل إعداد النشاط أولاً' : 'Complete business setup first'}</h2>
          <p className="mt-2 text-amber-800">
            {rtl ? 'لم يتم العثور على بيانات نشاط مرتبطة بحسابك. أضف بيانات النشاط حتى يبدأ النظام بالعمل.' : 'No business data is linked to your account yet. Add your business information to start using the system.'}
          </p>
          <Link href={`/onboarding?lang=${lang}`} className="mt-5 inline-block rounded-2xl bg-amber-600 px-5 py-3 font-bold text-white">
            {rtl ? 'إعداد النشاط الآن' : 'Set up business now'}
          </Link>
        </div>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-4">
            <MetricCard title={rtl ? 'اكتمال الإعداد' : 'Setup complete'} value={`${completed}/4`} note={rtl ? 'من خطوات إعداد البوت' : 'bot setup steps'} />
            <MetricCard title={rtl ? 'المحادثات' : 'Conversations'} value="0" note={rtl ? 'سيبدأ العد بعد ربط واتساب' : 'starts after WhatsApp setup'} />
            <MetricCard title={rtl ? 'عملاء محتملون' : 'Qualified leads'} value="0" />
            <MetricCard title={rtl ? 'نسبة الأتمتة' : 'Automation rate'} value="0%" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 lg:col-span-2 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-950">{rtl ? 'بيانات النشاط' : 'Business profile'}</h2>
                  <p className="mt-1 text-sm text-slate-500">{rtl ? 'هذه البيانات ستُستخدم في ردود المساعد.' : 'This data will be used by the assistant.'}</p>
                </div>
                <Link href={`/onboarding?lang=${lang}`} className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
                  {rtl ? 'تعديل البيانات' : 'Edit setup'}
                </Link>
              </div>

              <div className="mt-6 grid gap-4 md:grid-cols-2">
                <Info label={rtl ? 'نوع النشاط' : 'Business type'} value={business.business_type || (rtl ? 'غير محدد' : 'Not set')} rtl={rtl} />
                <Info label={rtl ? 'ساعات العمل' : 'Working hours'} value={business.working_hours || (rtl ? 'غير محددة' : 'Not set')} rtl={rtl} />
                <Info label={rtl ? 'رابط الحجز' : 'Booking link'} value={business.booking_url || (rtl ? 'غير محدد' : 'Not set')} rtl={rtl} />
                <Info label={rtl ? 'لغة النظام' : 'System language'} value={business.language === 'en' ? 'English' : 'العربية'} rtl={rtl} />
              </div>

              <div className="mt-5 rounded-2xl bg-slate-50 p-5">
                <div className="text-sm font-bold text-slate-600">{rtl ? 'وصف النشاط' : 'Description'}</div>
                <p className="mt-2 leading-7 text-slate-700">{business.description || (rtl ? 'لم يتم إضافة وصف بعد.' : 'No description added yet.')}</p>
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-xl font-bold text-slate-950">{rtl ? 'حالة معرفة البوت' : 'Bot knowledge status'}</h2>
              <div className="mt-5 space-y-3">
                {setupItems.map((item) => (
                  <div key={item.label} className="flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
                    <span className="text-sm font-semibold text-slate-700">{item.label}</span>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${item.done ? 'bg-brand-50 text-brand-700' : 'bg-amber-50 text-amber-700'}`}>
                      {item.done ? (rtl ? 'مكتمل' : 'Done') : (rtl ? 'ناقص' : 'Missing')}
                    </span>
                  </div>
                ))}
              </div>
              <Link href={`/onboarding?lang=${lang}`} className="mt-5 block rounded-2xl bg-brand-600 px-5 py-3 text-center font-bold text-white">
                {rtl ? 'إكمال الإعداد' : 'Complete setup'}
              </Link>
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}

function Info({ label, value, rtl }: { label: string; value: string; rtl: boolean }) {
  return (
    <div className="rounded-2xl bg-slate-50 p-4">
      <div className="text-xs font-bold text-slate-500">{label}</div>
      <div className={`mt-2 font-semibold text-slate-950 ${rtl ? 'text-right' : 'text-left'}`}>{value}</div>
    </div>
  );
}

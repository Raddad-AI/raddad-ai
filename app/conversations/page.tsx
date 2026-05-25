import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import type { Lang } from '@/lib/i18n';

export default function Page({ searchParams }: { searchParams: { lang?: Lang } }) {
  const lang = searchParams.lang === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  const names = rtl ? ['سارة أحمد','محمد علي','نورة سالم','خالد عبدالله'] : ['Sara Ahmed','Mohammed Ali','Noura Salem','Khalid Abdullah'];

  return (
    <AppShell lang={lang} active="conversations">
      <PageHeader title={rtl ? 'المحادثات' : 'Conversations'} subtitle={rtl ? 'تابع محادثات واتساب وتدخل يدوياً عند الحاجة.' : 'Monitor WhatsApp conversations and take over when needed.'} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-3xl border border-slate-200 bg-white p-5">
          {names.map((name, i) => (
            <div key={name} className={`mb-3 rounded-2xl p-4 ${i === 0 ? 'bg-brand-50' : 'bg-slate-50'}`}>
              <div className="font-bold">{name}</div>
              <div className="mt-1 text-sm text-slate-500">{rtl ? 'يحتاج متابعة' : 'Needs follow-up'}</div>
            </div>
          ))}
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 lg:col-span-2">
          <h2 className="text-2xl font-bold">{names[0]}</h2>
          <div className="mt-6 space-y-4">
            <div className="max-w-sm rounded-3xl bg-brand-100 p-4">{rtl ? 'هل يوجد موعد اليوم؟' : 'Is there an appointment today?'}</div>
            <div className="ms-auto max-w-sm rounded-3xl bg-slate-100 p-4">{rtl ? 'نعم، يوجد موعد متاح الساعة 6 مساءً. هل أؤكد لك الحجز؟' : 'Yes, there is a 6 PM slot. Would you like to confirm it?'}</div>
          </div>
          <button className="mt-8 rounded-2xl bg-brand-600 px-6 py-3 font-bold text-white">{rtl ? 'استلام المحادثة يدوياً' : 'Take over manually'}</button>
        </div>
      </div>
    </AppShell>
  );
}

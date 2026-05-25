import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import type { Lang } from '@/lib/i18n';

export default function Page({ searchParams }: { searchParams: { lang?: Lang } }) {
  const lang = searchParams.lang === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  const plans = rtl
    ? [['أساسية','99 ريال','ردود تلقائية + لوحة عملاء'],['متقدمة','199 ريال','متابعة تلقائية + تقارير'],['احترافية','399 ريال','فروع متعددة + تكاملات']]
    : [['Basic','SAR 99','Auto replies + lead dashboard'],['Growth','SAR 199','Follow-up automation + reports'],['Pro','SAR 399','Multi-branch + integrations']];

  return (
    <AppShell lang={lang} active="billing">
      <PageHeader title={rtl ? 'الباقات والفوترة' : 'Plans & Billing'} subtitle={rtl ? 'اختر الباقة المناسبة لنشاطك.' : 'Choose the right plan for your business.'} />
      <div className="grid gap-6 md:grid-cols-3">
        {plans.map((plan, i) => (
          <div key={plan[0]} className={`rounded-3xl border p-7 ${i === 1 ? 'border-brand-300 bg-brand-50' : 'border-slate-200 bg-white'}`}>
            <h2 className="text-2xl font-bold">{plan[0]}</h2>
            <div className="mt-5 text-4xl font-bold text-brand-700">{plan[1]}</div>
            <p className="mt-4 text-slate-500">{plan[2]}</p>
            <ul className="mt-6 space-y-3 text-sm text-slate-600">
              <li>{rtl ? 'بوت واتساب' : 'WhatsApp bot'}</li>
              <li>{rtl ? 'جمع العملاء' : 'Lead capture'}</li>
              <li>{rtl ? 'لوحة تحكم' : 'Dashboard'}</li>
              <li>{rtl ? 'دعم فني' : 'Support'}</li>
            </ul>
            <button className="mt-8 w-full rounded-2xl bg-brand-600 px-5 py-3 font-bold text-white">{rtl ? 'اختيار الباقة' : 'Choose plan'}</button>
          </div>
        ))}
      </div>
    </AppShell>
  );
}

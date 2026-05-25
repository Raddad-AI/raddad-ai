import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import { MetricCard } from '@/components/MetricCard';
import type { Lang } from '@/lib/i18n';

export default function Page({ searchParams }: { searchParams: { lang?: Lang } }) {
  const lang = searchParams.lang === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  return (
    <AppShell lang={lang} active="whatsapp">
      <PageHeader title={rtl ? 'ربط واتساب' : 'WhatsApp Integration'} subtitle={rtl ? 'اربط WhatsApp Business API وشغّل الردود التلقائية.' : 'Connect WhatsApp Business API and enable automated replies.'} />
      <div className="max-w-3xl rounded-3xl border border-slate-200 bg-white p-8"><div className="mb-6 inline-flex rounded-full bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{rtl ? 'غير متصل' : 'Not connected'}</div><input className="mb-4 w-full rounded-2xl border border-slate-200 p-4" placeholder={rtl ? 'رقم واتساب بزنس' : 'WhatsApp Business number'} /><input className="mb-4 w-full rounded-2xl border border-slate-200 p-4" placeholder="Webhook URL" /><input className="mb-4 w-full rounded-2xl border border-slate-200 p-4" placeholder="Access Token" /><button className="rounded-2xl bg-brand-600 px-6 py-3 font-bold text-white">{rtl ? 'حفظ الاتصال' : 'Save connection'}</button></div>
    </AppShell>
  );
}

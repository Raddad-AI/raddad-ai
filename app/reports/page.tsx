import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import { MetricCard } from '@/components/MetricCard';
import type { Lang } from '@/lib/i18n';

export default function Page({ searchParams }: { searchParams: { lang?: Lang } }) {
  const lang = searchParams.lang === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  return (
    <AppShell lang={lang} active="reports">
      <PageHeader title={rtl ? 'التقارير' : 'Reports'} subtitle={rtl ? 'حلّل أداء الردود والعملاء والمبيعات المحتملة.' : 'Analyze replies, leads, and potential revenue.'} />
      <div className="grid gap-5 md:grid-cols-3"><MetricCard title={rtl ? 'محادثات الشهر' : 'Monthly chats'} value="2,840" /><MetricCard title={rtl ? 'عملاء مؤهلون' : 'Qualified leads'} value="612" /><MetricCard title={rtl ? 'قيمة فرص محتملة' : 'Potential value'} value={rtl ? '48 ألف ريال' : 'SAR 48k'} /></div><div className="mt-8 rounded-3xl border border-slate-200 bg-white p-6"><h2 className="text-xl font-bold">{rtl ? 'تحويل المحادثات إلى عملاء' : 'Chat-to-lead conversion'}</h2><div className="mt-8 flex h-72 items-end gap-5">{[160,210,180,260,220,290,240].map((h,i)=><div key={i} className="flex-1 rounded-t-2xl bg-brand-500" style={{height:h}} />)}</div></div>
    </AppShell>
  );
}

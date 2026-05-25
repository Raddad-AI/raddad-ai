import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import { MetricCard } from '@/components/MetricCard';
import type { Lang } from '@/lib/i18n';

export default function Page({ searchParams }: { searchParams: { lang?: Lang } }) {
  const lang = searchParams.lang === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  return (
    <AppShell lang={lang} active="leads">
      <PageHeader title={rtl ? 'العملاء المحتملون' : 'Leads'} subtitle={rtl ? 'إدارة العملاء القادمين من محادثات واتساب.' : 'Manage prospects captured from WhatsApp conversations.'} />
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-slate-500"><tr>{(rtl?['الاسم','الخدمة','الحالة','آخر تواصل','الإجراء']:['Name','Service','Status','Last contact','Action']).map(h=><th key={h} className="p-4 text-start font-bold">{h}</th>)}</tr></thead><tbody>{[['سارة أحمد','استشارة','مهتم','اليوم','متابعة'],['محمد علي','حجز','مؤكد','أمس','عرض'],['نورة سالم','موقع','جديد','اليوم','رد']].map((row,i)=><tr key={i} className="border-t border-slate-100">{row.map((c,j)=><td key={j} className="p-4">{rtl ? c : [['Sara Ahmed','Consultation','Interested','Today','Follow up'],['Mohammed Ali','Booking','Confirmed','Yesterday','View'],['Noura Salem','Location','New','Today','Reply']][i][j]}</td>)}</tr>)}</tbody></table></div>
    </AppShell>
  );
}

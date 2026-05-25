import Link from 'next/link';
import { MessageCircle, Sparkles, Users } from 'lucide-react';
import { dictionary, isArabic, type Lang } from '@/lib/i18n';
import { LanguageToggle } from '@/components/LanguageToggle';

export default function Home({ searchParams }: { searchParams: { lang?: Lang } }) {
  const lang = searchParams.lang === 'en' ? 'en' : 'ar';
  const d = dictionary[lang];
  const rtl = isArabic(lang);

  return (
    <main className={rtl ? 'rtl min-h-screen' : 'ltr min-h-screen'}>
      <section className="mx-auto max-w-7xl px-6 py-8">
        <header className="flex items-center justify-between rounded-3xl border border-slate-200 bg-white px-6 py-4 shadow-sm">
          <div>
            <div className="text-2xl font-bold text-brand-900">{d.product}</div>
            <div className="text-sm text-slate-500">{d.tagline}</div>
          </div>
          <div className="flex items-center gap-3">
            <LanguageToggle lang={lang} />
            <Link href={`/auth/login?lang=${lang}`} className="rounded-full px-4 py-2 text-sm font-semibold text-slate-600">{d.login}</Link>
            <Link href={`/auth/signup?lang=${lang}`} className="rounded-full bg-brand-600 px-5 py-2.5 text-sm font-bold text-white">{d.startFree}</Link>
          </div>
        </header>

        <div className="grid items-center gap-12 py-20 lg:grid-cols-2">
          <div className={rtl ? 'text-right' : 'text-left'}>
            <div className="mb-5 inline-flex rounded-full bg-brand-50 px-4 py-2 text-sm font-bold text-brand-700">
              {lang === 'ar' ? 'مصمم للشركات الصغيرة في الخليج' : 'Built for small businesses in the Gulf'}
            </div>
            <h1 className="text-5xl font-bold leading-tight tracking-tight text-slate-950 md:text-6xl">{d.heroTitle}</h1>
            <p className="mt-6 max-w-xl text-xl leading-9 text-slate-600">{d.heroBody}</p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link href={`/auth/signup?lang=${lang}`} className="rounded-2xl bg-brand-600 px-7 py-4 font-bold text-white shadow-sm">{d.tryBusiness}</Link>
              <Link href={`/onboarding?lang=${lang}`} className="rounded-2xl border border-slate-200 bg-white px-7 py-4 font-bold text-brand-800 shadow-sm">{d.howItWorks}</Link>
            </div>
          </div>

          <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-5 flex items-center justify-between rounded-2xl bg-slate-50 p-4">
              <div className="font-bold">{lang === 'ar' ? 'محادثة واتساب مباشرة' : 'Live WhatsApp conversation'}</div>
              <div className="rounded-full bg-brand-100 px-3 py-1 text-xs font-bold text-brand-700">{lang === 'ar' ? 'متصل' : 'Online'}</div>
            </div>
            <div className="space-y-4">
              <div className="max-w-sm rounded-3xl bg-brand-100 p-4 font-medium text-slate-900">{lang === 'ar' ? 'كم سعر الاستشارة؟' : 'How much is the consultation?'}</div>
              <div className="ms-auto max-w-sm rounded-3xl bg-slate-100 p-4 leading-7 text-slate-700">{lang === 'ar' ? 'أهلاً بك، سعر الاستشارة 199 ريال. يوجد موعد متاح اليوم الساعة 6 مساءً. هل ترغب بالحجز؟' : 'Hi! The consultation is SAR 199. We have a slot today at 6 PM. Would you like to book it?'}</div>
              <div className="rounded-3xl border border-slate-200 bg-white p-5">
                <div className="font-bold text-brand-800">{lang === 'ar' ? 'عميل محتمل جديد' : 'New qualified lead'}</div>
                <div className="mt-2 text-sm leading-7 text-slate-500">{lang === 'ar' ? 'الخدمة: استشارة عامة\nالحالة: مهتم\nالإجراء التالي: تأكيد الموعد' : 'Service: Consultation\nStatus: Interested\nNext step: Confirm booking'}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {[MessageCircle, Users, Sparkles].map((Icon, i) => (
            <div key={i} className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
              <Icon className="mb-5 text-brand-600" />
              <h3 className="text-xl font-bold">{lang === 'ar' ? ['ردود فورية','تنظيم العملاء','متابعة تلقائية'][i] : ['Instant replies','Lead capture','Smart follow-up'][i]}</h3>
              <p className="mt-3 leading-7 text-slate-500">{lang === 'ar' ? ['إجابات دقيقة مبنية على بيانات نشاطك.','تحويل المحادثات إلى فرص متابعة واضحة.','تذكير العملاء المهتمين قبل ضياع الفرصة.'][i] : ['Accurate answers from your business data.','Turn chats into organized opportunities.','Remind prospects before they disappear.'][i]}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

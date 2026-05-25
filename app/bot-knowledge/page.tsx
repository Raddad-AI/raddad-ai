'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Bot, CheckCircle2, Loader2, MessageCircle, Save, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import type { Lang } from '@/lib/i18n';
import { supabaseBrowser } from '@/lib/supabase-browser';

type KnowledgeForm = {
  business_id: string;
  business_name: string;
  services: string;
  faqs: string;
  reply_rules: string;
  tone: string;
};

const emptyKnowledge = (lang: Lang): KnowledgeForm => ({
  business_id: '',
  business_name: '',
  services: '',
  faqs: '',
  reply_rules: '',
  tone: lang === 'ar' ? 'ودي ومهني ومختصر' : 'Friendly, professional, and concise',
});

export default function BotKnowledgePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lang: Lang = searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';

  const [form, setForm] = useState<KnowledgeForm>(() => emptyKnowledge(lang));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [testMessage, setTestMessage] = useState(rtl ? 'كم سعر الاستشارة؟ وهل يوجد موعد اليوم؟' : 'How much is the consultation? Is there an appointment today?');
  const [aiReply, setAiReply] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function loadKnowledge() {
      setLoading(true);
      setError('');

      const { data: authData } = await supabaseBrowser.auth.getUser();
      const user = authData.user;

      if (!user) {
        router.replace(`/auth/login?lang=${lang}&next=/bot-knowledge`);
        return;
      }

      const { data: business, error: businessError } = await supabaseBrowser
        .from('businesses')
        .select('id,name,bot_knowledge(services,faqs,reply_rules,tone)')
        .eq('owner_id', user.id)
        .maybeSingle();

      if (!mounted) return;

      if (businessError) {
        setError(rtl ? 'تعذر تحميل معرفة البوت. تأكد من تشغيل ملف SQL في Supabase.' : 'Could not load bot knowledge. Make sure the SQL file was run in Supabase.');
        setLoading(false);
        return;
      }

      if (!business) {
        setLoading(false);
        setError(rtl ? 'أكمل إعداد النشاط أولاً قبل تدريب البوت.' : 'Complete business setup first before training the bot.');
        return;
      }

      const relation = (business as any).bot_knowledge;
      const knowledge = Array.isArray(relation) ? relation[0] : relation;

      setForm({
        business_id: business.id,
        business_name: business.name || '',
        services: knowledge?.services || '',
        faqs: knowledge?.faqs || '',
        reply_rules: knowledge?.reply_rules || '',
        tone: knowledge?.tone || (rtl ? 'ودي ومهني ومختصر' : 'Friendly, professional, and concise'),
      });
      setLoading(false);
    }

    loadKnowledge();
    return () => {
      mounted = false;
    };
  }, [lang, router, rtl]);

  function updateField(field: keyof KnowledgeForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function saveKnowledge(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!form.business_id) return;

    setSaving(true);
    setError('');
    setSuccess('');

    const { error: saveError } = await supabaseBrowser
      .from('bot_knowledge')
      .upsert(
        {
          business_id: form.business_id,
          services: form.services,
          faqs: form.faqs,
          reply_rules: form.reply_rules,
          tone: form.tone,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'business_id' }
      );

    setSaving(false);

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setSuccess(rtl ? 'تم حفظ معرفة البوت بنجاح.' : 'Bot knowledge saved successfully.');
  }

  async function testBot() {
    setTesting(true);
    setError('');
    setAiReply('');
    setCopied(false);

    if (!form.business_id) {
      setTesting(false);
      setError(rtl ? 'أكمل إعداد النشاط أولاً.' : 'Complete business setup first.');
      return;
    }

    if (!testMessage.trim()) {
      setTesting(false);
      setError(rtl ? 'اكتب رسالة تجريبية من العميل.' : 'Write a test customer message.');
      return;
    }

    // Save latest knowledge before testing so OpenAI uses the current values.
    const { error: saveError } = await supabaseBrowser
      .from('bot_knowledge')
      .upsert(
        {
          business_id: form.business_id,
          services: form.services,
          faqs: form.faqs,
          reply_rules: form.reply_rules,
          tone: form.tone,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'business_id' }
      );

    if (saveError) {
      setTesting(false);
      setError(saveError.message);
      return;
    }

    const { data: sessionData } = await supabaseBrowser.auth.getSession();
    const accessToken = sessionData.session?.access_token;

    if (!accessToken) {
      setTesting(false);
      router.replace(`/auth/login?lang=${lang}&next=/bot-knowledge`);
      return;
    }

    const response = await fetch('/api/ai/reply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        customerMessage: testMessage,
        language: lang,
      }),
    });

    const payload = await response.json();
    setTesting(false);

    if (!response.ok) {
      setError(payload.error || (rtl ? 'تعذر اختبار الرد.' : 'Could not test the reply.'));
      return;
    }

    setAiReply(payload.reply || '');
    setSuccess(rtl ? 'تم اختبار الرد بنجاح.' : 'Reply tested successfully.');
  }

  async function copyReply() {
    if (!aiReply) return;
    await navigator.clipboard.writeText(aiReply);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const completionItems = [
    { label: rtl ? 'الخدمات والأسعار' : 'Services and prices', done: Boolean(form.services.trim()) },
    { label: rtl ? 'الأسئلة الشائعة' : 'FAQs', done: Boolean(form.faqs.trim()) },
    { label: rtl ? 'قواعد الرد' : 'Reply rules', done: Boolean(form.reply_rules.trim()) },
    { label: rtl ? 'نبرة الرد' : 'Tone', done: Boolean(form.tone.trim()) },
  ];
  const completedCount = completionItems.filter((item) => item.done).length;

  if (loading) {
    return (
      <AppShell lang={lang} active="bot-knowledge">
        <div className="rounded-[2rem] border border-slate-200 bg-white p-10 text-center shadow-sm">
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-brand-600" />
          <h1 className="mt-4 text-2xl font-bold text-slate-950">{rtl ? 'جاري تحميل معرفة البوت...' : 'Loading bot knowledge...'}</h1>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell lang={lang} active="bot-knowledge">
      <PageHeader
        title={rtl ? 'معرفة البوت' : 'Bot Knowledge'}
        subtitle={rtl ? 'درّب المساعد على معلومات نشاطك، ثم اختبر الرد داخلياً قبل ربط واتساب.' : 'Train the assistant with your business knowledge, then test replies internally before connecting WhatsApp.'}
      />

      {error ? (
        <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</div>
      ) : null}
      {success ? (
        <div className="mb-6 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm font-semibold text-brand-800">{success}</div>
      ) : null}

      {!form.business_id ? (
        <div className="rounded-[2rem] border border-amber-200 bg-amber-50 p-8 shadow-sm">
          <h2 className="text-2xl font-bold text-amber-950">{rtl ? 'أكمل إعداد النشاط أولاً' : 'Complete business setup first'}</h2>
          <p className="mt-2 text-amber-800">
            {rtl ? 'لا يمكن تدريب البوت قبل حفظ بيانات النشاط الأساسية.' : 'You cannot train the bot before saving the basic business details.'}
          </p>
          <Link href={`/onboarding?lang=${lang}`} className="mt-5 inline-block rounded-2xl bg-amber-600 px-5 py-3 font-bold text-white">
            {rtl ? 'الذهاب إلى إعداد النشاط' : 'Go to business setup'}
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1.35fr_0.9fr]">
          <form onSubmit={saveKnowledge} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-4 py-2 text-sm font-bold text-brand-700">
                  <Bot size={16} />
                  <span>{form.business_name}</span>
                </div>
                <h2 className="mt-4 text-2xl font-bold text-slate-950">{rtl ? 'مصادر معرفة المساعد' : 'Assistant knowledge sources'}</h2>
                <p className="mt-2 text-sm text-slate-500">
                  {rtl ? 'كلما كانت هذه البيانات واضحة، كانت ردود البوت أدق.' : 'The clearer this data is, the more accurate the bot replies will be.'}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 px-5 py-4 text-center">
                <div className="text-2xl font-black text-slate-950">{completedCount}/4</div>
                <div className="text-xs font-bold text-slate-500">{rtl ? 'اكتمال المعرفة' : 'knowledge complete'}</div>
              </div>
            </div>

            <label className="block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'نبرة الرد' : 'Tone of voice'}</span>
              <input
                value={form.tone}
                onChange={(e) => updateField('tone', e.target.value)}
                className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600"
                placeholder={rtl ? 'مثال: ودي ومهني ومختصر' : 'Example: Friendly, professional, and concise'}
              />
            </label>

            <label className="mt-5 block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'الخدمات والأسعار' : 'Services and prices'}</span>
              <textarea
                value={form.services}
                onChange={(e) => updateField('services', e.target.value)}
                className="mt-2 min-h-36 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600"
                placeholder={rtl ? 'مثال: استشارة عامة 199 ريال، متابعة 99 ريال، حجز أولي مجاني.' : 'Example: General consultation SAR 199, follow-up SAR 99, initial booking free.'}
              />
            </label>

            <label className="mt-5 block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'الأسئلة الشائعة' : 'FAQs'}</span>
              <textarea
                value={form.faqs}
                onChange={(e) => updateField('faqs', e.target.value)}
                className="mt-2 min-h-36 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600"
                placeholder={rtl ? 'مثال: الموقع، طرق الدفع، التأمين، سياسة الإلغاء، مدة الخدمة.' : 'Example: Location, payment methods, insurance, cancellation policy, service duration.'}
              />
            </label>

            <label className="mt-5 block">
              <span className="text-sm font-bold text-slate-600">{rtl ? 'قواعد الرد والتحويل للموظف' : 'Reply and staff handoff rules'}</span>
              <textarea
                value={form.reply_rules}
                onChange={(e) => updateField('reply_rules', e.target.value)}
                className="mt-2 min-h-36 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600"
                placeholder={rtl ? 'مثال: لا تؤكد الحجز قبل أخذ الاسم والوقت. إذا لم يعرف البوت الإجابة يحوّل المحادثة للموظف.' : 'Example: Do not confirm bookings before collecting name and preferred time. If unsure, hand off to staff.'}
              />
            </label>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button disabled={saving} type="submit" className="inline-flex items-center gap-2 rounded-2xl bg-brand-600 px-6 py-3 font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
                {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save size={18} />}
                <span>{saving ? (rtl ? 'جاري الحفظ...' : 'Saving...') : (rtl ? 'حفظ معرفة البوت' : 'Save knowledge')}</span>
              </button>
              <Link href={`/dashboard?lang=${lang}`} className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50">
                {rtl ? 'العودة للوحة التحكم' : 'Back to dashboard'}
              </Link>
            </div>
          </form>

          <aside className="space-y-6">
            <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="flex items-center gap-2 text-xl font-bold text-slate-950">
                <Sparkles className="text-brand-600" size={22} />
                <span>{rtl ? 'اختبار الرد الداخلي' : 'Internal AI reply test'}</span>
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                {rtl ? 'اكتب سؤالاً كأنه من عميل. سيتم استخدام بيانات نشاطك ومعرفة البوت المحفوظة.' : 'Write a customer-like question. The system will use your saved business data and bot knowledge.'}
              </p>

              <label className="mt-5 block">
                <span className="text-sm font-bold text-slate-600">{rtl ? 'رسالة العميل التجريبية' : 'Test customer message'}</span>
                <textarea
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  className="mt-2 min-h-28 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-brand-600"
                />
              </label>

              <button onClick={testBot} disabled={testing} type="button" className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 px-6 py-3 font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
                {testing ? <Loader2 className="h-5 w-5 animate-spin" /> : <MessageCircle size={18} />}
                <span>{testing ? (rtl ? 'جاري توليد الرد...' : 'Generating reply...') : (rtl ? 'اختبار رد البوت' : 'Test bot reply')}</span>
              </button>
            </div>

            <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-xl font-bold text-slate-950">{rtl ? 'رد البوت' : 'Bot reply'}</h2>
              {aiReply ? (
                <>
                  <div className="mt-4 rounded-3xl bg-brand-50 p-5 leading-8 text-slate-800 whitespace-pre-wrap">{aiReply}</div>
                  <button onClick={copyReply} type="button" className="mt-4 rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50">
                    {copied ? (rtl ? 'تم النسخ' : 'Copied') : (rtl ? 'نسخ الرد' : 'Copy reply')}
                  </button>
                </>
              ) : (
                <div className="mt-4 rounded-3xl bg-slate-50 p-5 leading-7 text-slate-500">
                  {rtl ? 'سيظهر الرد هنا بعد الاختبار.' : 'The generated reply will appear here after testing.'}
                </div>
              )}
            </div>

            <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-xl font-bold text-slate-950">{rtl ? 'حالة المعرفة' : 'Knowledge status'}</h2>
              <div className="mt-4 space-y-3">
                {completionItems.map((item) => (
                  <div key={item.label} className="flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
                    <span className="text-sm font-semibold text-slate-700">{item.label}</span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${item.done ? 'bg-brand-50 text-brand-700' : 'bg-amber-50 text-amber-700'}`}>
                      {item.done ? <CheckCircle2 size={13} /> : null}
                      {item.done ? (rtl ? 'جاهز' : 'Ready') : (rtl ? 'ناقص' : 'Missing')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}
    </AppShell>
  );
}

'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import type { Lang } from '@/lib/i18n';
import { ShieldCheck, Users, Globe2, UserCircle, Bell, Building2 } from 'lucide-react';
import { supabaseBrowser } from '@/lib/supabase-browser';

function Field({ label, value, type = 'text', onChange, disabled = false }: { label: string; value: string; type?: string; onChange?: (value: string) => void; disabled?: boolean }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-bold text-slate-600">{label}</span>
      <input
        type={type}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange?.(event.target.value)}
        className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 outline-none focus:border-brand-600 disabled:bg-slate-50 disabled:text-slate-400"
      />
    </label>
  );
}

function SectionCard({ icon: Icon, title, subtitle, children }: { icon: any; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-6 flex items-start gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><Icon size={22} /></div>
        <div>
          <h2 className="text-xl font-bold text-slate-950">{title}</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

export default function Page() {
  const searchParams = useSearchParams();
  const lang: Lang = searchParams.get('lang') === 'en' ? 'en' : 'ar';
  const rtl = lang === 'ar';
  const [user, setUser] = useState<User | null>(null);
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [defaultLang, setDefaultLang] = useState<Lang>(lang);
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadUser() {
      const { data } = await supabaseBrowser.auth.getUser();
      const currentUser = data.user;
      setUser(currentUser);
      setFullName(currentUser?.user_metadata?.full_name || '');
      setCompanyName(currentUser?.user_metadata?.company_name || '');
      setDefaultLang((currentUser?.user_metadata?.language as Lang) || lang);
    }
    loadUser();
  }, [lang]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    setSavingProfile(true);

    const { error } = await supabaseBrowser.auth.updateUser({
      data: {
        full_name: fullName,
        company_name: companyName,
        language: defaultLang,
      },
    });

    setSavingProfile(false);
    if (error) {
      setError(error.message);
      return;
    }
    setMessage(rtl ? 'تم حفظ بيانات الحساب بنجاح.' : 'Account details saved successfully.');
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (newPassword.length < 6) {
      setError(rtl ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.');
      return;
    }
    setSavingPassword(true);
    const { error } = await supabaseBrowser.auth.updateUser({ password: newPassword });
    setSavingPassword(false);
    if (error) {
      setError(error.message);
      return;
    }
    setNewPassword('');
    setMessage(rtl ? 'تم تحديث كلمة المرور بنجاح.' : 'Password updated successfully.');
  }

  return (
    <AppShell lang={lang} active="settings">
      <PageHeader
        title={rtl ? 'إدارة الحساب والإعدادات' : 'Account & Settings'}
        subtitle={rtl ? 'إدارة المستخدم المسجل، اللغة، الفريق، الأمان، وبيانات الشركة.' : 'Manage the signed-in user, language, team, security, and company profile.'}
      />

      {message ? <div className="mb-6 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm font-bold text-brand-800">{message}</div> : null}
      {error ? <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">{error}</div> : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard
          icon={UserCircle}
          title={rtl ? 'المستخدم المسجل' : 'Signed-in user'}
          subtitle={rtl ? 'بيانات صاحب الحساب المرتبط فعلياً بـ Supabase Auth.' : 'Profile details connected to Supabase Auth.'}
        >
          <form onSubmit={saveProfile} className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={rtl ? 'الاسم الكامل' : 'Full name'} value={fullName} onChange={setFullName} />
              <Field label={rtl ? 'البريد الإلكتروني' : 'Email'} value={user?.email || ''} type="email" disabled />
              <Field label={rtl ? 'الدور' : 'Role'} value={rtl ? 'مالك الحساب' : 'Account owner'} disabled />
              <Field label={rtl ? 'الباقة الحالية' : 'Current plan'} value={rtl ? 'الباقة التجريبية' : 'Trial plan'} disabled />
            </div>
            <button disabled={savingProfile} className="rounded-2xl bg-brand-600 px-5 py-3 font-bold text-white disabled:opacity-60">{savingProfile ? (rtl ? 'جاري الحفظ...' : 'Saving...') : (rtl ? 'حفظ بيانات المستخدم' : 'Save user profile')}</button>
          </form>
        </SectionCard>

        <SectionCard
          icon={Building2}
          title={rtl ? 'بيانات الشركة' : 'Company profile'}
          subtitle={rtl ? 'هذه البيانات تحفظ حالياً داخل بيانات المستخدم، وسنربطها لاحقاً بجدول الشركات.' : 'Saved in user metadata for now, later connected to the businesses table.'}
        >
          <form onSubmit={saveProfile} className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={rtl ? 'اسم الشركة' : 'Company name'} value={companyName} onChange={setCompanyName} />
              <Field label={rtl ? 'نوع النشاط' : 'Business type'} value={rtl ? 'عيادة واستشارات' : 'Clinic and consultation'} disabled />
              <Field label={rtl ? 'رقم واتساب' : 'WhatsApp number'} value="9665XXXXXXXX" disabled />
              <Field label={rtl ? 'المنطقة الزمنية' : 'Timezone'} value="Asia/Riyadh" disabled />
            </div>
            <button disabled={savingProfile} className="rounded-2xl bg-brand-600 px-5 py-3 font-bold text-white disabled:opacity-60">{rtl ? 'حفظ بيانات الشركة' : 'Save company profile'}</button>
          </form>
        </SectionCard>

        <SectionCard
          icon={Globe2}
          title={rtl ? 'اللغة وتجربة النظام' : 'Language & experience'}
          subtitle={rtl ? 'اختر لغة لوحة التحكم واتجاه الواجهة.' : 'Choose dashboard language and interface direction.'}
        >
          <form onSubmit={saveProfile} className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className="mb-2 block text-sm font-bold text-slate-600">{rtl ? 'لغة النظام الافتراضية' : 'Default language'}</span>
                <select value={defaultLang} onChange={(event) => setDefaultLang(event.target.value as Lang)} className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 outline-none focus:border-brand-600">
                  <option value="ar">العربية RTL</option>
                  <option value="en">English LTR</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-bold text-slate-600">{rtl ? 'تنسيق الأرقام والعملة' : 'Numbers & currency'}</span>
                <select defaultValue="sar" className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 outline-none focus:border-brand-600">
                  <option value="sar">SAR - ريال سعودي</option>
                  <option value="usd">USD - Dollar</option>
                </select>
              </label>
            </div>
            <button disabled={savingProfile} className="rounded-2xl bg-brand-600 px-5 py-3 font-bold text-white disabled:opacity-60">{rtl ? 'حفظ إعدادات اللغة' : 'Save language settings'}</button>
          </form>
        </SectionCard>

        <SectionCard
          icon={Users}
          title={rtl ? 'الفريق والصلاحيات' : 'Team & roles'}
          subtitle={rtl ? 'أضف موظفين وحدد صلاحيات كل مستخدم لاحقاً.' : 'Invite teammates and control permissions later.'}
        >
          <div className="overflow-hidden rounded-2xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr><th className="p-3 text-start">{rtl ? 'الاسم' : 'Name'}</th><th className="p-3 text-start">{rtl ? 'الدور' : 'Role'}</th><th className="p-3 text-start">{rtl ? 'الحالة' : 'Status'}</th></tr>
              </thead>
              <tbody>
                <tr className="border-t"><td className="p-3 font-bold">{fullName || user?.email}</td><td className="p-3">{rtl ? 'مالك' : 'Owner'}</td><td className="p-3 text-brand-700">{rtl ? 'نشط' : 'Active'}</td></tr>
                <tr className="border-t"><td className="p-3 font-bold">{rtl ? 'موظف خدمة العملاء' : 'Support agent'}</td><td className="p-3">{rtl ? 'موظف' : 'Agent'}</td><td className="p-3 text-slate-500">{rtl ? 'دعوة معلقة' : 'Pending invite'}</td></tr>
              </tbody>
            </table>
          </div>
          <button className="mt-5 rounded-2xl border border-slate-200 bg-white px-5 py-3 font-bold text-brand-700">{rtl ? 'دعوة عضو جديد' : 'Invite member'}</button>
        </SectionCard>

        <SectionCard
          icon={ShieldCheck}
          title={rtl ? 'الأمان' : 'Security'}
          subtitle={rtl ? 'إدارة كلمة المرور وحماية الحساب باستخدام Supabase Auth.' : 'Manage password and account protection using Supabase Auth.'}
        >
          <form onSubmit={updatePassword} className="space-y-5">
            <Field label={rtl ? 'كلمة المرور الجديدة' : 'New password'} value={newPassword} onChange={setNewPassword} type="password" />
            <div className="rounded-2xl bg-slate-50 p-4 text-sm leading-7 text-slate-600">
              {rtl ? 'عند تحديث كلمة المرور سيتم حفظها مباشرة في Supabase Auth.' : 'Password updates are saved directly in Supabase Auth.'}
            </div>
            <button disabled={savingPassword} className="rounded-2xl bg-brand-600 px-5 py-3 font-bold text-white disabled:opacity-60">{savingPassword ? (rtl ? 'جاري التحديث...' : 'Updating...') : (rtl ? 'تحديث كلمة المرور' : 'Update password')}</button>
          </form>
        </SectionCard>

        <SectionCard
          icon={Bell}
          title={rtl ? 'الإشعارات' : 'Notifications'}
          subtitle={rtl ? 'حدد متى يصلك تنبيه عن العملاء والمحادثات.' : 'Choose when to receive alerts about leads and chats.'}
        >
          <div className="space-y-3">
            {[rtl ? 'تنبيه عند وصول عميل جديد' : 'New lead alert', rtl ? 'تنبيه عند فشل رد البوت' : 'Bot reply failure alert', rtl ? 'تقرير يومي على البريد' : 'Daily email report'].map((item, i) => (
              <label key={item} className="flex items-center justify-between rounded-2xl bg-slate-50 p-4">
                <span className="font-semibold text-slate-700">{item}</span>
                <input type="checkbox" defaultChecked={i !== 1} className="h-5 w-5 accent-brand-600" />
              </label>
            ))}
          </div>
        </SectionCard>
      </div>
    </AppShell>
  );
}

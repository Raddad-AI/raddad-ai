'use client';

import Link from 'next/link';
import { LogOut, UserCircle } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type { Lang } from '@/lib/i18n';

export function UserMenu({ lang = 'ar', user }: { lang?: Lang; user: User | null }) {
  const rtl = lang === 'ar';
  const metadata = user?.user_metadata || {};
  const displayName = metadata.full_name || metadata.name || (lang === 'ar' ? 'مستخدم ردّاد' : 'Raddad user');
  const email = user?.email || 'user@example.com';
  const company = metadata.company_name || (lang === 'ar' ? 'لم يتم تحديد الشركة' : 'Company not set');

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
      <Link href={`/settings?lang=${lang}`} className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
          <UserCircle size={26} />
        </div>
        <div className={rtl ? 'text-right' : 'text-left'}>
          <div className="font-bold text-slate-950">{displayName}</div>
          <div className="text-sm text-slate-500">{email}</div>
          <div className="text-xs font-semibold text-slate-400">{company}</div>
        </div>
      </Link>
      <div className="flex items-center gap-2">
        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
          {lang === 'ar' ? 'الباقة التجريبية' : 'Trial plan'}
        </span>
        <Link
          href={`/auth/logout?lang=${lang}`}
          className="inline-flex items-center gap-2 rounded-2xl border border-red-100 bg-red-50 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-100"
        >
          <LogOut size={16} />
          <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Logout'}</span>
        </Link>
      </div>
    </div>
  );
}

import Link from 'next/link';
import type { Lang } from '@/lib/i18n';

export function LanguageToggle({ lang, path = '/' }: { lang: Lang; path?: string }) {
  const next = lang === 'ar' ? 'en' : 'ar';
  return (
    <Link
      href={`${path}?lang=${next}`}
      className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm"
    >
      {lang === 'ar' ? 'EN' : 'AR'}
    </Link>
  );
}

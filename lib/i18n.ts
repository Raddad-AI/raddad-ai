export type Lang = 'ar' | 'en';

export const dictionary = {
  ar: {
    product: 'ردّاد AI',
    tagline: 'مساعد واتساب الذكي للشركات الصغيرة',
    dashboard: 'لوحة التحكم',
    conversations: 'المحادثات',
    leads: 'العملاء',
    botKnowledge: 'معرفة البوت',
    whatsapp: 'ربط واتساب',
    reports: 'التقارير',
    billing: 'الفوترة',
    settings: 'الإعدادات',
    startFree: 'ابدأ مجاناً',
    login: 'تسجيل الدخول',
    signup: 'إنشاء حساب',
    heroTitle: 'مساعد واتساب ذكي يرد على عملائك ويحوّل المحادثات إلى فرص بيع',
    heroBody: 'نظّم رسائل العملاء، اجمع بيانات المهتمين، وتابعهم تلقائياً من لوحة واحدة تدعم العربية والإنجليزية.',
    tryBusiness: 'جرّبه على نشاطك',
    howItWorks: 'شاهد كيف يعمل'
  },
  en: {
    product: 'Raddad AI',
    tagline: 'AI WhatsApp assistant for small businesses',
    dashboard: 'Dashboard',
    conversations: 'Conversations',
    leads: 'Leads',
    botKnowledge: 'Bot Knowledge',
    whatsapp: 'WhatsApp',
    reports: 'Reports',
    billing: 'Billing',
    settings: 'Settings',
    startFree: 'Start free',
    login: 'Login',
    signup: 'Sign up',
    heroTitle: 'An AI WhatsApp assistant that turns chats into customers',
    heroBody: 'Reply instantly, capture customer details, follow up with prospects, and manage everything from one bilingual dashboard.',
    tryBusiness: 'Try it for your business',
    howItWorks: 'See how it works'
  }
} as const;

export function isArabic(lang: Lang) {
  return lang === 'ar';
}

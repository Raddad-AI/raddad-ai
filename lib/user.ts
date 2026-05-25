export type DemoUser = {
  name: string;
  email: string;
  role: string;
  company: string;
  plan: string;
  language: 'ar' | 'en';
  timezone: string;
};

export const demoUser: DemoUser = {
  name: 'Ayman Abdulrahim',
  email: 'ayman@example.com',
  role: 'مالك الحساب',
  company: 'عيادة النخبة الطبية',
  plan: 'الباقة التجريبية',
  language: 'ar',
  timezone: 'Asia/Riyadh',
};

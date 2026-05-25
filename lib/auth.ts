export function getAuthErrorMessage(message: string, lang: 'ar' | 'en' = 'ar') {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return lang === 'ar' ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Email or password is incorrect.';
  }
  if (lower.includes('email not confirmed')) {
    return lang === 'ar' ? 'يرجى تأكيد البريد الإلكتروني قبل تسجيل الدخول.' : 'Please confirm your email before signing in.';
  }
  if (lower.includes('user already registered')) {
    return lang === 'ar' ? 'هذا البريد مسجل مسبقاً. جرّب تسجيل الدخول.' : 'This email is already registered. Try signing in.';
  }
  if (lower.includes('password')) {
    return lang === 'ar' ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.';
  }
  return message;
}

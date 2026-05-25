import OpenAI from 'openai';

const apiKey = process.env.OPENAI_API_KEY;

export const openai = apiKey
  ? new OpenAI({ apiKey })
  : null;

export async function generateBusinessReply(input: {
  customerMessage: string;
  businessName?: string;
  businessType?: string;
  businessDescription?: string;
  workingHours?: string;
  bookingUrl?: string;
  services?: string;
  faqs?: string;
  replyRules?: string;
  tone?: string;
  language?: 'ar' | 'en';
}) {
  if (!openai) {
    throw new Error('OPENAI_API_KEY is missing. Add it to .env.local and restart the dev server.');
  }

  const lang = input.language || 'ar';
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const system = lang === 'ar'
    ? [
        'أنت مساعد واتساب احترافي لشركة صغيرة.',
        'مهمتك الرد على العميل بدقة وبأسلوب قصير وواضح ومناسب لواتساب.',
        'أجب فقط بناءً على بيانات النشاط والمعرفة المقدمة لك.',
        'إذا لم تجد الإجابة في البيانات، قل: سأحوّل المحادثة للموظف المختص.',
        'لا تخترع أسعاراً أو مواعيد أو سياسات غير موجودة.',
        'لا تؤكد الحجز نهائياً إلا إذا كانت القواعد تسمح بذلك.',
        'اسأل سؤال متابعة واحد فقط عندما تحتاج معلومة من العميل.',
      ].join('\n')
    : [
        'You are a professional WhatsApp assistant for a small business.',
        'Reply clearly, briefly, and in a WhatsApp-friendly tone.',
        'Answer only from the provided business data and knowledge.',
        'If the answer is not available, say you will transfer the chat to a staff member.',
        'Do not invent prices, appointments, or policies.',
        'Do not confirm a booking unless the rules allow it.',
        'Ask only one follow-up question when you need more information from the customer.',
      ].join('\n');

  const user = [
    `Business name: ${input.businessName || 'Not provided'}`,
    `Business type: ${input.businessType || 'Not provided'}`,
    `Description: ${input.businessDescription || 'Not provided'}`,
    `Working hours: ${input.workingHours || 'Not provided'}`,
    `Booking URL: ${input.bookingUrl || 'Not provided'}`,
    `Tone of voice: ${input.tone || (lang === 'ar' ? 'ودي ومهني' : 'Friendly and professional')}`,
    '',
    'Services and prices:',
    input.services || 'Not provided',
    '',
    'FAQs:',
    input.faqs || 'Not provided',
    '',
    'Reply and handoff rules:',
    input.replyRules || 'Not provided',
    '',
    `Customer message: ${input.customerMessage}`,
  ].join('\n');

  const completion = await openai.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: 0.3,
  });

  return completion.choices[0]?.message?.content?.trim() || (lang === 'ar' ? 'سأحوّلك للموظف المختص.' : 'I will transfer you to a staff member.');
}

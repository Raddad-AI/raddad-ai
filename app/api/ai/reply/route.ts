import { NextResponse } from 'next/server';
import { generateBusinessReply } from '@/lib/openai';
import { supabaseAdmin } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get('authorization') || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized. Missing session token.' }, { status: 401 });
    }

    const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);

    if (userError || !userData.user) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in again.' }, { status: 401 });
    }

    const body = await request.json();
    const customerMessage = typeof body.customerMessage === 'string' ? body.customerMessage.trim() : '';
    const language = body.language === 'en' ? 'en' : 'ar';

    if (!customerMessage) {
      return NextResponse.json({ error: language === 'ar' ? 'اكتب رسالة العميل أولاً.' : 'Customer message is required.' }, { status: 400 });
    }

    const { data: business, error: businessError } = await supabaseAdmin
      .from('businesses')
      .select('id,name,business_type,description,working_hours,booking_url,language,bot_knowledge(services,faqs,reply_rules,tone)')
      .eq('owner_id', userData.user.id)
      .maybeSingle();

    if (businessError) {
      return NextResponse.json({ error: businessError.message }, { status: 500 });
    }

    if (!business) {
      return NextResponse.json({ error: language === 'ar' ? 'أكمل إعداد النشاط قبل اختبار البوت.' : 'Complete business setup before testing the bot.' }, { status: 400 });
    }

    const relation = (business as any).bot_knowledge;
    const knowledge = Array.isArray(relation) ? relation[0] : relation;

    const reply = await generateBusinessReply({
      customerMessage,
      businessName: business.name || '',
      businessType: business.business_type || '',
      businessDescription: business.description || '',
      workingHours: business.working_hours || '',
      bookingUrl: business.booking_url || '',
      services: knowledge?.services || '',
      faqs: knowledge?.faqs || '',
      replyRules: knowledge?.reply_rules || '',
      tone: knowledge?.tone || '',
      language,
    });

    return NextResponse.json({
      reply,
      businessName: business.name,
      usedKnowledge: {
        hasServices: Boolean(knowledge?.services),
        hasFaqs: Boolean(knowledge?.faqs),
        hasReplyRules: Boolean(knowledge?.reply_rules),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

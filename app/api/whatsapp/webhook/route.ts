import { NextResponse } from 'next/server';
import { generateBusinessReply } from '@/lib/openai';
import { sendWhatsAppText } from '@/lib/whatsapp';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new Response(challenge || '', { status: 200 });
  }

  return new Response('Forbidden', { status: 403 });
}

export async function POST(request: Request) {
  try {
    const payload = await request.json();
    const message = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    const from = message?.from;
    const text = message?.text?.body;

    if (!from || !text) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const reply = await generateBusinessReply({
      customerMessage: text,
      businessName: 'Raddad Demo Business',
      businessDescription: 'Small business using Raddad AI',
      services: 'Consultation SAR 199, follow-up SAR 99',
      faqs: 'Pricing, location, booking, payment methods',
      language: 'ar'
    });

    await sendWhatsAppText(from, reply);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

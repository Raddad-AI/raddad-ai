# Raddad AI Starter - Supabase Auth + Bot Knowledge + OpenAI Test

This starter includes:

- Next.js app router
- Arabic RTL + English LTR UI
- Supabase Auth signup, login, logout
- Protected dashboard pages
- Business onboarding saved to Supabase
- Bot knowledge saved to Supabase
- Internal AI reply test using OpenAI
- Dashboard reading real business data
- Starter tables for businesses, bot knowledge, contacts, conversations, and messages

## 1. Install

```bash
npm install
```

## 2. Environment variables

Copy the example file:

```bash
copy .env.example .env.local
```

On Mac/Linux:

```bash
cp .env.example .env.local
```

Fill these values from Supabase > Project Settings > API:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
```

Add your OpenAI key:

```env
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
```

You can change `OPENAI_MODEL` later if you want to use another model available in your OpenAI account.

## 3. Supabase database

Open `supabase/schema.sql`, copy all contents, then run it inside:

Supabase Dashboard > SQL Editor > New query > Run

Important: this schema includes unique constraints on `businesses.owner_id` and `bot_knowledge.business_id` so onboarding and bot knowledge can safely update existing records instead of creating duplicates.

## 4. Auth setup

For fast local testing, go to:

Authentication > Providers > Email

Temporarily disable email confirmation if you want signup to log in immediately.

## 5. Run locally

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

## 6. Test flow

1. Open `/auth/signup?lang=ar`
2. Create an account
3. Complete `/onboarding?lang=ar`
4. Dashboard should display your real business name and setup status
5. Open `/bot-knowledge?lang=ar`
6. Add services, FAQs, reply rules, and tone
7. Press **Save knowledge**
8. Write a test customer question
9. Press **Test bot reply**
10. The AI reply should appear in the reply card

## Troubleshooting

### Missing OpenAI key

If Bot Knowledge shows an error about `OPENAI_API_KEY`, open `.env.local`, add your OpenAI key, then stop and restart the dev server:

```bash
npm run dev
```

### Unauthorized

If AI test says unauthorized, log out and sign in again so the browser session is refreshed.

## Next step

After the internal AI test works, the next development task is connecting WhatsApp Cloud API so real WhatsApp messages create conversations and receive AI replies.

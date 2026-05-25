-- Raddad AI starter schema with Supabase Auth support.
-- Run this inside Supabase Dashboard > SQL Editor after creating your project.

create extension if not exists pgcrypto;

create table if not exists businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade unique,
  name text not null,
  description text,
  business_type text,
  working_hours text,
  booking_url text,
  language text default 'ar',
  created_at timestamptz default now()
);

create table if not exists bot_knowledge (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references businesses(id) on delete cascade unique,
  services text,
  faqs text,
  reply_rules text,
  tone text default 'friendly',
  updated_at timestamptz default now()
);

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references businesses(id) on delete cascade,
  name text,
  phone text not null,
  status text default 'new',
  service_interest text,
  last_contact_at timestamptz default now(),
  created_at timestamptz default now()
);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references businesses(id) on delete cascade,
  contact_id uuid references contacts(id) on delete cascade,
  channel text default 'whatsapp',
  status text default 'open',
  last_message text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references conversations(id) on delete cascade,
  direction text check (direction in ('inbound','outbound')),
  body text not null,
  created_at timestamptz default now()
);


-- Add unique constraints for existing projects if these tables already existed before this update.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'businesses_owner_id_key'
  ) then
    alter table businesses add constraint businesses_owner_id_key unique (owner_id);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'bot_knowledge_business_id_key'
  ) then
    alter table bot_knowledge add constraint bot_knowledge_business_id_key unique (business_id);
  end if;
end $$;

-- Enable RLS for tenant-safe access.
alter table businesses enable row level security;
alter table bot_knowledge enable row level security;
alter table contacts enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;

-- Businesses: each user can manage their own company records.
drop policy if exists "business_select_own" on businesses;
create policy "business_select_own" on businesses for select using (auth.uid() = owner_id);

drop policy if exists "business_insert_own" on businesses;
create policy "business_insert_own" on businesses for insert with check (auth.uid() = owner_id);

drop policy if exists "business_update_own" on businesses;
create policy "business_update_own" on businesses for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "business_delete_own" on businesses;
create policy "business_delete_own" on businesses for delete using (auth.uid() = owner_id);

-- Child tables: access only through businesses owned by current user.
drop policy if exists "bot_knowledge_manage_own_business" on bot_knowledge;
create policy "bot_knowledge_manage_own_business" on bot_knowledge for all using (
  exists (select 1 from businesses b where b.id = bot_knowledge.business_id and b.owner_id = auth.uid())
) with check (
  exists (select 1 from businesses b where b.id = bot_knowledge.business_id and b.owner_id = auth.uid())
);

drop policy if exists "contacts_manage_own_business" on contacts;
create policy "contacts_manage_own_business" on contacts for all using (
  exists (select 1 from businesses b where b.id = contacts.business_id and b.owner_id = auth.uid())
) with check (
  exists (select 1 from businesses b where b.id = contacts.business_id and b.owner_id = auth.uid())
);

drop policy if exists "conversations_manage_own_business" on conversations;
create policy "conversations_manage_own_business" on conversations for all using (
  exists (select 1 from businesses b where b.id = conversations.business_id and b.owner_id = auth.uid())
) with check (
  exists (select 1 from businesses b where b.id = conversations.business_id and b.owner_id = auth.uid())
);

drop policy if exists "messages_manage_own_business" on messages;
create policy "messages_manage_own_business" on messages for all using (
  exists (
    select 1
    from conversations c
    join businesses b on b.id = c.business_id
    where c.id = messages.conversation_id and b.owner_id = auth.uid()
  )
) with check (
  exists (
    select 1
    from conversations c
    join businesses b on b.id = c.business_id
    where c.id = messages.conversation_id and b.owner_id = auth.uid()
  )
);

-- Identity verification submissions. One row per user (latest submission).
-- Photo URLs point at the private-ish `proofs` bucket (id/ folder).
-- Run once in the Supabase SQL Editor.
create table if not exists identity_verifications (
  user_id     uuid primary key references users(id) on delete cascade,
  doc_type    text not null,                 -- 'id' | 'passport'
  doc_number  text,
  expiry      text,                          -- MM/YY as entered
  photos      text[] not null default '{}',  -- document photo URLs
  status      text not null default 'submitted', -- 'submitted' | 'verified' | 'rejected'
  submitted_at timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table identity_verifications enable row level security;

-- a user reads + writes only their own verification row
drop policy if exists "own verification" on identity_verifications;
create policy "own verification" on identity_verifications
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Seller tax details for DAC7 (Council Directive (EU) 2021/514) reporting.
-- Entered by the cleaner; the platform only reports them, it files nothing for them.
create table if not exists tax_details (
  user_id      uuid primary key references users(id) on delete cascade,
  legal_name   text not null,
  birth_date   date not null,
  tin          text not null,
  tin_country  text not null default 'CY',
  address      text not null,
  city         text not null,
  postcode     text not null,
  country      text not null default 'CY',
  vat_number   text,
  updated_at   timestamptz not null default now()
);

alter table tax_details enable row level security;

drop policy if exists "own tax details" on tax_details;
create policy "own tax details" on tax_details
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on tax_details from anon;

-- DAC7 requests sent to a cleaner who has not added tax details (written by admin-api only).
-- After the first request plus two reminders, and at least 60 days, payouts are held until
-- the details are added.
create table if not exists tax_reminders (
  user_id   uuid primary key references users(id) on delete cascade,
  sent      int not null default 0,
  first_at  timestamptz,
  last_at   timestamptz
);

alter table tax_reminders enable row level security;

drop policy if exists "own tax reminders" on tax_reminders;
create policy "own tax reminders" on tax_reminders
  for select using (user_id = auth.uid());
revoke all on tax_reminders from anon;
revoke all on tax_reminders from authenticated;
grant select on tax_reminders to authenticated;

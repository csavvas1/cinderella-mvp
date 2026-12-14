-- Business accounts — Phase 1 foundation.
-- Idempotent: safe to re-run.

-- ---------- users ----------
alter table users add column if not exists account_kind text not null default 'customer';
do $$ begin
  alter table users add constraint users_account_kind_chk check (account_kind in ('customer','staff'));
exception when duplicate_object then null; end $$;
-- { company_name, vat_no } when the customer books for a business
alter table users add column if not exists business_customer jsonb;

-- ---------- companies ----------
create table if not exists companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references users(id) on delete cascade,
  legal_name text not null default '',
  display_name text not null default '',
  reg_no text,
  vat_no text,
  logo_url text,
  cities text[] not null default '{}',
  rate_card jsonb not null default '{}'::jsonb,
  payout jsonb,
  insurance_url text,
  status text not null default 'setup'
    check (status in ('setup','review','approved','changes_requested','suspended')),
  review_note text,
  commission_override numeric
    check (commission_override is null or (commission_override >= 0 and commission_override <= 1)),
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

create table if not exists company_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null unique references users(id) on delete cascade,
  status text not null default 'active' check (status in ('active','removed')),
  rate_override jsonb,
  joined_at timestamptz not null default now(),
  removed_at timestamptz
);
create index if not exists company_members_company_idx on company_members(company_id);

create table if not exists company_invites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  email text not null,
  first_name text not null default '',
  last_name text not null default '',
  phone text,
  token_hash text not null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists company_invites_open_email
  on company_invites(company_id, lower(email))
  where accepted_at is null and revoked_at is null;

create table if not exists schedule_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('weekly','time_off')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','declined','cancelled')),
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists schedule_requests_company_idx on schedule_requests(company_id, status);

-- snapshot of the company a job/booking was done for (filled from Phase 3)
alter table jobs add column if not exists company_id uuid references companies(id) on delete set null;
alter table bookings add column if not exists company_id uuid references companies(id) on delete set null;

-- ---------- companies guard (mirrors users_agent_status_guard) ----------
-- NOT security definer: is_server_role() checks current_user, which a definer
-- function would switch to the owner (postgres) and so bypass the guard.
-- The is_agent lookup reads the caller's own users row (allowed by RLS).
create or replace function companies_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if is_server_role() then return new; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from users where id = new.owner_id and coalesce(is_agent, false)) then
      raise exception 'Independent cleaners cannot register a company';
    end if;
    new.status := 'setup';
    new.review_note := null;
    new.commission_override := null;
    new.approved_at := null;
    return new;
  end if;
  new.owner_id := old.owner_id;
  new.review_note := old.review_note;
  new.commission_override := old.commission_override;
  new.approved_at := old.approved_at;
  if new.status = 'review' and old.status in ('setup','changes_requested') then
    null; -- owner submits for review
  else
    new.status := old.status;
  end if;
  return new;
end $$;

drop trigger if exists companies_guard on companies;
create trigger companies_guard before insert or update on companies
  for each row execute function companies_guard();

-- and vice versa: a company owner cannot switch on independent agent mode
create or replace function users_company_owner_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if is_server_role() then return new; end if;
  if coalesce(new.is_agent, false) and not coalesce(old.is_agent, false)
     and exists (select 1 from companies where owner_id = new.id) then
    raise exception 'Company owners cannot activate agent mode';
  end if;
  return new;
end $$;

drop trigger if exists users_company_owner_guard on users;
create trigger users_company_owner_guard before update of is_agent on users
  for each row execute function users_company_owner_guard();

-- ---------- RLS ----------
alter table companies enable row level security;
alter table company_members enable row level security;
alter table company_invites enable row level security;
alter table schedule_requests enable row level security;

drop policy if exists companies_owner_select on companies;
create policy companies_owner_select on companies for select using (owner_id = auth.uid());
drop policy if exists companies_owner_insert on companies;
create policy companies_owner_insert on companies for insert with check (owner_id = auth.uid());
drop policy if exists companies_owner_update on companies;
create policy companies_owner_update on companies for update
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists company_members_read on company_members;
create policy company_members_read on company_members for select using (
  user_id = auth.uid()
  or exists (select 1 from companies c where c.id = company_id and c.owner_id = auth.uid())
);

drop policy if exists company_invites_owner_read on company_invites;
create policy company_invites_owner_read on company_invites for select using (
  exists (select 1 from companies c where c.id = company_id and c.owner_id = auth.uid())
);

drop policy if exists schedule_requests_read on schedule_requests;
create policy schedule_requests_read on schedule_requests for select using (
  user_id = auth.uid()
  or exists (select 1 from companies c where c.id = company_id and c.owner_id = auth.uid())
);
-- members/invites/requests are written only by edge functions (service role) from Phase 2.

do $$ begin alter publication supabase_realtime add table companies;
exception when duplicate_object then null; end $$;

-- ---------- users_protect_columns: account_kind is server-only ----------
create or replace function public.users_protect_columns() returns trigger language plpgsql as $function$
begin
  if is_server_role() then return new; end if;
  if tg_op = 'INSERT' then
    new.pro := false; new.stripe_customer_id := null; new.stripe_subscription_id := null; new.subscription_status := null;
    new.email_verified := false; new.customer_rating := 0; new.customer_reviews_count := 0; new.customer_cancellations := 0;
    new.is_test := false;
    new.account_kind := 'customer';
    return new;
  end if;
  new.is_test := old.is_test; new.pro := old.pro; new.stripe_customer_id := old.stripe_customer_id;
  new.stripe_subscription_id := old.stripe_subscription_id; new.subscription_status := old.subscription_status;
  new.email_verified := old.email_verified; new.customer_rating := old.customer_rating;
  new.customer_reviews_count := old.customer_reviews_count; new.customer_cancellations := old.customer_cancellations;
  new.account_no := old.account_no;
  new.account_kind := old.account_kind;
  return new;
end $function$;

-- ---------- enforce_booking_price: business customers use the business tier ----------
CREATE OR REPLACE FUNCTION public.enforce_booking_price()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  r numeric; s platform_settings; hrs numeric; fee numeric := 0; crate numeric := 0;
  is_pro boolean; made date; p fee_promos; kind text := 'residential';
begin
  -- promos are decided once, at insert; clients can never set or change them
  if tg_op = 'UPDATE' then
    -- null allowed: deleting a promo sets the id null (the rate stays frozen)
    if new.promo_id is not null then new.promo_id := old.promo_id; end if;
    new.promo_rate := old.promo_rate;
    if new.cleaner_promo_id is not null then new.cleaner_promo_id := old.cleaner_promo_id; end if;
    new.cleaner_promo_rate := old.cleaner_promo_rate;
  else
    new.promo_id := null; new.promo_rate := null; new.cleaner_promo_id := null; new.cleaner_promo_rate := null;
  end if;
  if new.cleaner_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or new.date is null then return new; end if;
  r := agent_rate_for(new.cleaner_id::uuid, new.date);
  if r is null then return new; end if;
  new.rate_per_hour := r;
  new.cleaner_pay := round(r * coalesce(new.duration_hours, 0), 2);
  new.cleaner_commission := 0;
  select * into s from platform_settings where id = 1;
  if found and s.monetisation_enabled then
    select coalesce(sum(duration_hours), 0) into hrs from bookings b
     where b.user_id = new.user_id
       and date_trunc('month', b.date::date) = date_trunc('month', new.date::date)
       and b.status not in ('cancelled', 'declined')
       and b.id is distinct from new.id;
    select case when coalesce(trim(business_customer->>'company_name'), '') <> '' then 'business' else 'residential' end, coalesce(pro, false)
      into kind, is_pro from users where id = new.user_id;
    kind := coalesce(kind, 'residential');
    select coalesce((t->>'rate')::numeric, 0) into fee
      from jsonb_array_elements(coalesce(s.commission_tiers->kind, s.commission_tiers->'residential')) t
     where coalesce((t->>'minMonthlyHours')::numeric, 0) <= hrs
     order by (t->>'minMonthlyHours')::numeric desc
     limit 1;
    fee := coalesce(fee, 0);
    if is_pro then fee := least(fee, s.pro_service_fee_rate); end if;
    crate := s.cleaner_commission_rate;
    if tg_op = 'INSERT' then
      made := (coalesce(new.created_at, now()) at time zone 'Europe/Nicosia')::date;
      select f.* into p from fee_promos f
       where f.audience = 'customers' and made between f.starts_on and f.ends_on
       order by f.rate asc, f.created_at asc limit 1;
      if found and p.rate < fee then new.promo_id := p.id; new.promo_rate := p.rate; end if;
      select f.* into p from fee_promos f
       where f.audience = 'cleaners' and made between f.starts_on and f.ends_on
       order by f.rate asc, f.created_at asc limit 1;
      if found and p.rate < crate then new.cleaner_promo_id := p.id; new.cleaner_promo_rate := p.rate; end if;
    end if;
    if new.promo_rate is not null then fee := least(fee, new.promo_rate); end if;
    if new.cleaner_promo_rate is not null then crate := least(crate, new.cleaner_promo_rate); end if;
    new.cleaner_commission := round(new.cleaner_pay * crate, 2);
  end if;
  new.commission := round(new.cleaner_pay * fee, 2);
  new.total := new.cleaner_pay + new.commission;
  return new;
end $function$;

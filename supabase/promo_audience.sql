-- Promo audience + announcement drafts.
--   fee_promos.audience = 'customers' -> lowers the customer service fee (as before)
--                         'cleaners'  -> lowers the cleaner commission deducted from payout
-- Both are chosen by the date the booking is MADE (Nicosia) at insert and frozen on
-- the booking (promo_* for customers, cleaner_promo_* for cleaners). Jobs take the
-- cleaner promo rate from their booking.
-- announcement_drafts: admin-only (RLS on, no policies) drafts for the
-- Announcements screen; a draft is created when a promo is added and is never sent
-- automatically.

alter table fee_promos add column if not exists audience text not null default 'customers';
alter table fee_promos drop constraint if exists fee_promos_audience_check;
alter table fee_promos add constraint fee_promos_audience_check check (audience in ('customers', 'cleaners'));

alter table bookings add column if not exists cleaner_promo_id uuid references fee_promos(id) on delete set null;
alter table bookings add column if not exists cleaner_promo_rate numeric;

create or replace function public.enforce_booking_price() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  r numeric;
  s platform_settings;
  hrs numeric;
  fee numeric := 0;
  crate numeric := 0;
  is_pro boolean;
  made date;
  p fee_promos;
begin
  -- promos are decided once, at insert; clients can never set or change them
  if tg_op = 'UPDATE' then
    -- null allowed: deleting a promo sets the id null (the rate stays frozen)
    if new.promo_id is not null then new.promo_id := old.promo_id; end if;
    new.promo_rate := old.promo_rate;
    if new.cleaner_promo_id is not null then new.cleaner_promo_id := old.cleaner_promo_id; end if;
    new.cleaner_promo_rate := old.cleaner_promo_rate;
  else
    new.promo_id := null;
    new.promo_rate := null;
    new.cleaner_promo_id := null;
    new.cleaner_promo_rate := null;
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
    select coalesce((t->>'rate')::numeric, 0) into fee
      from jsonb_array_elements(s.commission_tiers->'residential') t
     where coalesce((t->>'minMonthlyHours')::numeric, 0) <= hrs
     order by (t->>'minMonthlyHours')::numeric desc
     limit 1;
    fee := coalesce(fee, 0);
    select coalesce(pro, false) into is_pro from users where id = new.user_id;
    if is_pro then fee := least(fee, s.pro_service_fee_rate); end if;
    crate := s.cleaner_commission_rate;

    if tg_op = 'INSERT' then
      made := (coalesce(new.created_at, now()) at time zone 'Europe/Nicosia')::date;
      select f.* into p from fee_promos f
       where f.audience = 'customers' and made between f.starts_on and f.ends_on
       order by f.rate asc, f.created_at asc limit 1;
      if found and p.rate < fee then
        new.promo_id := p.id;
        new.promo_rate := p.rate;
      end if;
      select f.* into p from fee_promos f
       where f.audience = 'cleaners' and made between f.starts_on and f.ends_on
       order by f.rate asc, f.created_at asc limit 1;
      if found and p.rate < crate then
        new.cleaner_promo_id := p.id;
        new.cleaner_promo_rate := p.rate;
      end if;
    end if;
    if new.promo_rate is not null then fee := least(fee, new.promo_rate); end if;
    if new.cleaner_promo_rate is not null then crate := least(crate, new.cleaner_promo_rate); end if;

    new.cleaner_commission := round(new.cleaner_pay * crate, 2);
  end if;

  new.commission := round(new.cleaner_pay * fee, 2);
  new.total := new.cleaner_pay + new.commission;
  return new;
end $function$;

drop trigger if exists bookings_enforce_price on bookings;
create trigger bookings_enforce_price
  before insert or update of rate_per_hour, cleaner_pay, commission, total, duration_hours, date, cleaner_id,
                             promo_id, promo_rate, cleaner_promo_id, cleaner_promo_rate
  on bookings for each row execute function enforce_booking_price();

-- Job payout follows its booking's frozen cleaner promo; jobs without a booking
-- use the cleaner promo covering the day the job was created.
create or replace function public.enforce_job_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r numeric;
  s platform_settings;
  gross numeric;
  crate numeric;
  promo numeric;
begin
  if new.cleaner_uid is null or new.date is null then return new; end if;
  r := agent_rate_for(new.cleaner_uid, new.date);
  if r is null then return new; end if;
  new.rate_per_hour := r;
  gross := round(r * coalesce(new.duration_hours, 0), 2);
  new.cleaner_commission := 0;
  select * into s from platform_settings where id = 1;
  if found and s.monetisation_enabled then
    crate := s.cleaner_commission_rate;
    if new.booking_id is not null and exists (select 1 from bookings where id = new.booking_id) then
      select cleaner_promo_rate into promo from bookings where id = new.booking_id;
    else
      select f.rate into promo from fee_promos f
       where f.audience = 'cleaners'
         and (coalesce(new.created_at, now()) at time zone 'Europe/Nicosia')::date between f.starts_on and f.ends_on
       order by f.rate asc limit 1;
    end if;
    if promo is not null then crate := least(crate, promo); end if;
    new.cleaner_commission := round(gross * crate, 2);
  end if;
  new.cleaner_pay := gross - new.cleaner_commission;
  return new;
end $$;

create table if not exists announcement_drafts (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'notice' check (type in ('notice', 'promo')),
  audience text not null default 'all' check (audience in ('all', 'customers', 'cleaners')),
  title text not null default '' check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 2000),
  promo_id uuid references fee_promos(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now()
);
alter table announcement_drafts enable row level security;

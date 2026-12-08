-- Promotional service fees. A promo lowers the customer service fee for
-- bookings MADE (created_at, Cyprus time) between starts_on and ends_on.
-- Customers pay the lower of the promo and their normal rate (Pro included);
-- the cleaner commission is never affected. The winning promo is frozen on the
-- booking at insert (promo_id + promo_rate), so editing or deleting a promo
-- later never changes existing bookings.

create table if not exists fee_promos (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(trim(label)) between 1 and 60),
  starts_on date not null,
  ends_on date not null,
  rate numeric not null check (rate between 0 and 0.5),
  created_at timestamptz not null default now(),
  created_by uuid,
  check (ends_on >= starts_on)
);

alter table fee_promos enable row level security;
drop policy if exists "read promos" on fee_promos;
create policy "read promos" on fee_promos for select using (true);

drop trigger if exists audit_fee_promos on fee_promos;
create trigger audit_fee_promos after insert or update on fee_promos
  for each row execute function audit_row_change('fee_promos');

alter table bookings add column if not exists promo_id uuid references fee_promos(id) on delete set null;
alter table bookings add column if not exists promo_rate numeric;

create or replace function public.enforce_booking_price() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  r numeric;
  s platform_settings;
  hrs numeric;
  rate numeric := 0;
  is_pro boolean;
  p fee_promos;
begin
  -- promo is decided once, at insert; clients can never set or change it
  if tg_op = 'UPDATE' then
    -- null allowed: deleting a promo sets promo_id null (the rate stays frozen)
    if new.promo_id is not null then new.promo_id := old.promo_id; end if;
    new.promo_rate := old.promo_rate;
  else
    new.promo_id := null;
    new.promo_rate := null;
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
    select coalesce((t->>'rate')::numeric, 0) into rate
      from jsonb_array_elements(s.commission_tiers->'residential') t
     where coalesce((t->>'minMonthlyHours')::numeric, 0) <= hrs
     order by (t->>'minMonthlyHours')::numeric desc
     limit 1;
    rate := coalesce(rate, 0);
    select coalesce(pro, false) into is_pro from users where id = new.user_id;
    if is_pro then rate := least(rate, s.pro_service_fee_rate); end if;

    if tg_op = 'INSERT' then
      select * into p from fee_promos
       where (coalesce(new.created_at, now()) at time zone 'Europe/Nicosia')::date between starts_on and ends_on
       order by rate asc, created_at asc
       limit 1;
      if found and p.rate < rate then
        new.promo_id := p.id;
        new.promo_rate := p.rate;
      end if;
    end if;
    if new.promo_rate is not null then rate := least(rate, new.promo_rate); end if;

    new.cleaner_commission := round(new.cleaner_pay * s.cleaner_commission_rate, 2);
  end if;

  new.commission := round(new.cleaner_pay * rate, 2);
  new.total := new.cleaner_pay + new.commission;
  return new;
end $function$;

drop trigger if exists bookings_enforce_price on bookings;
create trigger bookings_enforce_price
  before insert or update of rate_per_hour, cleaner_pay, commission, total, duration_hours, date, cleaner_id, promo_id, promo_rate
  on bookings for each row execute function enforce_booking_price();

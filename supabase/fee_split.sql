-- Fee split: the single commission becomes two admin-editable fees.
--   Customer service fee  = bookings.commission (tiers in commission_tiers; Pro
--                           customers pay min(tier, pro_service_fee_rate)).
--   Cleaner commission    = cleaner_commission_rate x cleaning price, deducted
--                           from the cleaner's payout.
-- bookings.cleaner_pay stays the cleaning price (what the customer pays for the
-- cleaning); bookings.cleaner_commission records the deduction. jobs.cleaner_pay
-- is what the cleaner actually receives (cleaning price - cleaner commission).
-- All rates ship at 0 (free launch); edited from the admin Overview.

alter table platform_settings add column if not exists cleaner_commission_rate numeric not null default 0;
alter table platform_settings add column if not exists pro_service_fee_rate numeric not null default 0;
alter table platform_settings drop constraint if exists platform_settings_rates_check;
alter table platform_settings add constraint platform_settings_rates_check
  check (cleaner_commission_rate between 0 and 0.5 and pro_service_fee_rate between 0 and 0.5);

alter table bookings add column if not exists cleaner_commission numeric not null default 0;
alter table jobs add column if not exists cleaner_commission numeric not null default 0;

-- launch values: every rate 0, paid mode off
update platform_settings
   set commission_tiers = (
         select jsonb_object_agg(k, (select coalesce(jsonb_agg(t || '{"rate": 0}'::jsonb), '[]'::jsonb) from jsonb_array_elements(v) t))
           from jsonb_each(commission_tiers) e(k, v)),
       cleaner_commission_rate = 0,
       pro_service_fee_rate = 0,
       monetisation_enabled = false,
       updated_at = now()
 where id = 1;

create or replace function public.enforce_booking_price() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  r numeric;
  s platform_settings;
  hrs numeric;
  rate numeric := 0;
  is_pro boolean;
begin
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
    select coalesce(pro, false) into is_pro from users where id = new.user_id;
    if is_pro then rate := least(coalesce(rate, 0), s.pro_service_fee_rate); end if;
    new.cleaner_commission := round(new.cleaner_pay * s.cleaner_commission_rate, 2);
  end if;

  new.commission := round(new.cleaner_pay * coalesce(rate, 0), 2);
  new.total := new.cleaner_pay + new.commission;
  return new;
end $function$;

create or replace function public.enforce_job_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r numeric;
  s platform_settings;
  gross numeric;
begin
  if new.cleaner_uid is null or new.date is null then return new; end if;
  r := agent_rate_for(new.cleaner_uid, new.date);
  if r is null then return new; end if;
  new.rate_per_hour := r;
  gross := round(r * coalesce(new.duration_hours, 0), 2);
  new.cleaner_commission := 0;
  select * into s from platform_settings where id = 1;
  if found and s.monetisation_enabled then
    new.cleaner_commission := round(gross * s.cleaner_commission_rate, 2);
  end if;
  new.cleaner_pay := gross - new.cleaner_commission;
  return new;
end $$;

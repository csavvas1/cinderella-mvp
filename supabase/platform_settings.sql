-- Platform-wide tunables edited from the admin dashboard (single row, id = 1).
-- Readable by everyone (the app needs the tiers to show prices); writable only
-- by the service role (admin-api), so nobody can change their own rate.

create table if not exists platform_settings (
  id int primary key default 1 check (id = 1),
  commission_tiers jsonb not null,
  monetisation_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table platform_settings enable row level security;
drop policy if exists "read settings" on platform_settings;
create policy "read settings" on platform_settings for select using (true);

insert into platform_settings (id, commission_tiers, monetisation_enabled)
values (1, '{
  "residential": [
    {"id": "res-vol",  "label": "High volume", "minMonthlyHours": 140, "rate": 0.12},
    {"id": "res-base", "label": "Standard",    "minMonthlyHours": 0,   "rate": 0.15}
  ],
  "business": [
    {"id": "biz-base", "label": "Business",    "minMonthlyHours": 0,   "rate": 0.10}
  ]
}'::jsonb, false)
on conflict (id) do nothing;

drop trigger if exists audit_platform_settings on platform_settings;
create trigger audit_platform_settings after insert or update on platform_settings
  for each row execute function audit_row_change('platform_settings');

-- Server-side price is authoritative. Commission (paid by the customer on top of
-- the cleaner's pay) uses the residential tier the cleaner qualifies for by
-- hours already booked in that calendar month. Off / no settings => 0.
create or replace function public.enforce_booking_price() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  r numeric;
  s platform_settings;
  hrs numeric;
  rate numeric := 0;
begin
  if new.cleaner_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or new.date is null then return new; end if;
  r := agent_rate_for(new.cleaner_id::uuid, new.date);
  if r is null then return new; end if;
  new.rate_per_hour := r;
  new.cleaner_pay := round(r * coalesce(new.duration_hours, 0), 2);

  select * into s from platform_settings where id = 1;
  if found and s.monetisation_enabled then
    select coalesce(sum(duration_hours), 0) into hrs from bookings b
     where b.cleaner_id = new.cleaner_id
       and date_trunc('month', b.date::date) = date_trunc('month', new.date::date)
       and b.status not in ('cancelled', 'declined')
       and b.id is distinct from new.id;
    select coalesce((t->>'rate')::numeric, 0) into rate
      from jsonb_array_elements(s.commission_tiers->'residential') t
     where coalesce((t->>'minMonthlyHours')::numeric, 0) <= hrs
     order by (t->>'minMonthlyHours')::numeric desc
     limit 1;
  end if;

  new.commission := round(new.cleaner_pay * coalesce(rate, 0), 2);
  new.total := new.cleaner_pay + new.commission;
  return new;
end $function$;

-- Business accounts phases 2-6 (2026-12-15). Idempotent.
-- Staff invites, customer badge, schedules, team operations, company promos.
-- Writes that cross users (invites, schedules, reassign, removal) go through
-- the company-invite / company-invite-accept / company-team edge functions
-- (service role). This script only adds what the client reads directly.

-- 1. In-app notifications for company owners
alter type notif_audience add value if not exists 'business';

-- 2. Read access
-- staff can read their own company (name + logo for the app bar)
drop policy if exists companies_member_select on companies;
create policy companies_member_select on companies for select using (
  exists (select 1 from company_members m where m.company_id = companies.id and m.user_id = auth.uid() and m.status = 'active')
);

-- owner reads jobs of their company (business Jobs / Calendar)
drop policy if exists "jobs read by company owner" on jobs;
create policy "jobs read by company owner" on jobs for select using (
  company_id is not null and exists (select 1 from companies c where c.id = jobs.company_id and c.owner_id = auth.uid())
);

-- 3. Active company of a cleaner (approved company + active membership)
create or replace function active_company_of(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select m.company_id from company_members m join companies c on c.id = m.company_id
   where m.user_id = p_user and m.status = 'active' and c.status = 'approved' limit 1;
$$;

-- 4. public_agents: company badge columns + staff rules.
-- Copied from the live definition (keeps the push_subscriptions clause).
-- Staff: no payout of their own (the company is paid), but their company must
-- be approved and their membership active. Independent cleaners unchanged.
create or replace view public_agents as
 SELECT u.id,
    u.name,
    u.agent_profile - 'payoutName'::text - 'payoutNumber'::text - 'payoutExpiry'::text - 'payoutIban'::text AS agent_profile,
    u.customer_rating,
    u.customer_reviews_count,
    u.account_no,
    co.id AS company_id,
    co.display_name AS company_name,
    co.logo_url AS company_logo
   FROM users u
   LEFT JOIN LATERAL ( SELECT c.id, c.display_name, c.logo_url
           FROM company_members m JOIN companies c ON c.id = m.company_id
          WHERE m.user_id = u.id AND m.status = 'active' AND c.status = 'approved'
         LIMIT 1) co ON true
  WHERE is_agent = true AND agent_status = 'approved'::text AND COALESCE((agent_profile ->> 'rateWeekday'::text)::numeric, 0::numeric) > 0::numeric AND COALESCE((agent_profile ->> 'rateWeekend'::text)::numeric, 0::numeric) > 0::numeric AND jsonb_typeof(agent_profile -> 'serviceCities'::text) = 'array'::text AND jsonb_array_length(agent_profile -> 'serviceCities'::text) > 0 AND (EXISTS ( SELECT 1
           FROM jsonb_each(COALESCE(u.agent_profile -> 'daySchedule'::text, '{}'::jsonb)) d(key, value)
          WHERE jsonb_typeof(d.value) = 'array'::text AND jsonb_array_length(d.value) > 0))
    AND (CASE WHEN COALESCE(u.account_kind, 'customer') = 'staff' THEN co.id IS NOT NULL
              ELSE COALESCE(agent_profile ->> 'payoutType'::text, ''::text) <> ''::text END)
    AND (EXISTS ( SELECT 1
           FROM identity_verifications iv
          WHERE iv.user_id = u.id AND iv.status = 'verified'::text)) AND (NOT is_test OR (EXISTS ( SELECT 1
           FROM users me
          WHERE me.id = auth.uid() AND me.is_test)))
    AND (EXISTS ( SELECT 1
           FROM push_subscriptions s
          WHERE s.user_id = u.id));

-- 5. Company promos: audience 'business' (all company bookings) or 'company:<id>'
alter table fee_promos drop constraint if exists fee_promos_audience_check;
alter table fee_promos add constraint fee_promos_audience_check check (
  audience in ('customers', 'cleaners', 'business') or audience ~ '^company:[0-9a-f-]{36}$'
);

-- 6. Pricing: company_id snapshot, company commission override, company promos
create or replace function enforce_booking_price() returns trigger
language plpgsql security definer set search_path = public as $function$
declare
  r numeric; s platform_settings; hrs numeric; fee numeric := 0; crate numeric := 0;
  is_pro boolean; made date; p fee_promos; kind text := 'residential'; co_override numeric;
begin
  if tg_op = 'UPDATE' then
    if new.promo_id is not null then new.promo_id := old.promo_id; end if;
    new.promo_rate := old.promo_rate;
    if new.cleaner_promo_id is not null then new.cleaner_promo_id := old.cleaner_promo_id; end if;
    new.cleaner_promo_rate := old.cleaner_promo_rate;
    -- company follows the cleaner; reassign (service role) changes cleaner_id
    if new.cleaner_id is distinct from old.cleaner_id and new.cleaner_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      new.company_id := active_company_of(new.cleaner_id::uuid);
    else
      new.company_id := old.company_id;
    end if;
  else
    new.promo_id := null; new.promo_rate := null; new.cleaner_promo_id := null; new.cleaner_promo_rate := null;
    new.company_id := null;
    if new.cleaner_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      new.company_id := active_company_of(new.cleaner_id::uuid);
    end if;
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
    if new.company_id is not null then
      select commission_override into co_override from companies where id = new.company_id;
      crate := coalesce(co_override, crate);
    end if;
    if tg_op = 'INSERT' then
      made := (coalesce(new.created_at, now()) at time zone 'Europe/Nicosia')::date;
      select f.* into p from fee_promos f
       where f.audience = 'customers' and made between f.starts_on and f.ends_on
       order by f.rate asc, f.created_at asc limit 1;
      if found and p.rate < fee then new.promo_id := p.id; new.promo_rate := p.rate; end if;
      select f.* into p from fee_promos f
       where (f.audience = 'cleaners'
              or (new.company_id is not null and f.audience in ('business', 'company:' || new.company_id::text)))
         and made between f.starts_on and f.ends_on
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

create or replace function enforce_job_price() returns trigger
language plpgsql security definer set search_path = public as $function$
declare
  r numeric; s platform_settings; gross numeric; crate numeric; promo numeric; co_override numeric;
begin
  if tg_op = 'INSERT' or new.cleaner_uid is distinct from old.cleaner_uid then
    new.company_id := case when new.cleaner_uid is null then null else active_company_of(new.cleaner_uid) end;
  else
    new.company_id := old.company_id;
  end if;
  if new.cleaner_uid is null or new.date is null then return new; end if;
  r := agent_rate_for(new.cleaner_uid, new.date);
  if r is null then return new; end if;
  new.rate_per_hour := r;
  gross := round(r * coalesce(new.duration_hours, 0), 2);
  new.cleaner_commission := 0;
  select * into s from platform_settings where id = 1;
  if found and s.monetisation_enabled then
    crate := s.cleaner_commission_rate;
    if new.company_id is not null then
      select commission_override into co_override from companies where id = new.company_id;
      crate := coalesce(co_override, crate);
    end if;
    if new.booking_id is not null and exists (select 1 from bookings where id = new.booking_id) then
      select cleaner_promo_rate into promo from bookings where id = new.booking_id;
    else
      select f.rate into promo from fee_promos f
       where (f.audience = 'cleaners'
              or (new.company_id is not null and f.audience in ('business', 'company:' || new.company_id::text)))
         and (coalesce(new.created_at, now()) at time zone 'Europe/Nicosia')::date between f.starts_on and f.ends_on
       order by f.rate asc limit 1;
    end if;
    if promo is not null then crate := least(crate, promo); end if;
    new.cleaner_commission := round(gross * crate, 2);
  end if;
  new.cleaner_pay := gross - new.cleaner_commission;
  return new;
end $function$;

-- 7. Staff can't change their own schedule, rates, cities or time off.
-- Silently keeps the company-managed keys (a stale client copy saving a photo
-- must not revert a schedule the owner just changed). Server role bypasses.
create or replace function staff_profile_guard() returns trigger
language plpgsql set search_path = public as $$
declare k text;
begin
  if is_server_role() or coalesce(old.account_kind, 'customer') <> 'staff' then return new; end if;
  foreach k in array array['daySchedule', 'rateWeekday', 'rateWeekend', 'serviceCities', 'timeOff', 'payoutType'] loop
    if old.agent_profile ? k then
      new.agent_profile := jsonb_set(coalesce(new.agent_profile, '{}'::jsonb), array[k], old.agent_profile -> k);
    else
      new.agent_profile := coalesce(new.agent_profile, '{}'::jsonb) - k;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists staff_profile_guard on users;
create trigger staff_profile_guard before update of agent_profile on users
  for each row execute function staff_profile_guard();

-- 8. Company rate card / cities flow into each active staff profile
-- (rate_override wins over the card). Existing price code reads agent_profile.
create or replace function sync_staff_profile(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c companies; m company_members; rc jsonb;
begin
  select * into m from company_members where user_id = p_user and status = 'active';
  if not found then return; end if;
  select * into c from companies where id = m.company_id;
  rc := coalesce(m.rate_override, c.rate_card, '{}'::jsonb);
  update users set agent_profile = coalesce(agent_profile, '{}'::jsonb)
      || jsonb_build_object(
           'rateWeekday', coalesce((rc->>'weekday')::numeric, 0),
           'rateWeekend', coalesce((rc->>'weekend')::numeric, (rc->>'weekday')::numeric, 0),
           'serviceCities', to_jsonb(coalesce(c.cities, '{}'::text[])))
   where id = p_user;
end $$;

create or replace function companies_sync_staff() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if new.rate_card is distinct from old.rate_card or new.cities is distinct from old.cities then
    for uid in select user_id from company_members where company_id = new.id and status = 'active' loop
      perform sync_staff_profile(uid);
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists companies_sync_staff on companies;
create trigger companies_sync_staff after update on companies
  for each row execute function companies_sync_staff();

create or replace function members_sync_staff() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or new.rate_override is distinct from old.rate_override) then
    perform sync_staff_profile(new.user_id);
  end if;
  return null;
end $$;
drop trigger if exists members_sync_staff on company_members;
create trigger members_sync_staff after insert or update on company_members
  for each row execute function members_sync_staff();

revoke execute on function sync_staff_profile(uuid) from public, anon, authenticated;

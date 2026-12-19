-- Phase 5 inc 1 — guest mode. Anon can read two narrow views and insert guest support.
-- guest_agents row filter copied verbatim from the live public_agents definition
-- (pg_get_viewdef, 2026-12-18). Column list is the security boundary: first name +
-- surname initial, photo, rates, bio, availability, service towns (public town names),
-- rating, company badge only. Home city stays hidden.

create or replace view public.guest_agents as
select
  u.id,
  (regexp_split_to_array(btrim(u.name), '\s+'))[1]
    || case when cardinality(regexp_split_to_array(btrim(u.name), '\s+')) > 1
            then ' ' || left((regexp_split_to_array(btrim(u.name), '\s+'))[cardinality(regexp_split_to_array(btrim(u.name), '\s+'))], 1) || '.'
            else '' end                                   as name,
  jsonb_strip_nulls(jsonb_build_object(
    'photoUrl',    u.agent_profile->'photoUrl',
    'rateWeekday', u.agent_profile->'rateWeekday',
    'rateWeekend', u.agent_profile->'rateWeekend',
    'bio',         u.agent_profile->'bio',
    'languages',   u.agent_profile->'languages',
    'daySchedule', u.agent_profile->'daySchedule',
    'workDays',    u.agent_profile->'workDays',
    'workStart',   u.agent_profile->'workStart',
    'workEnd',     u.agent_profile->'workEnd',
    'timeOff',     u.agent_profile->'timeOff',
    'instantBook', u.agent_profile->'instantBook',
    'serviceCities', u.agent_profile->'serviceCities'
  ))                                                      as agent_profile,
  u.customer_rating,
  u.customer_reviews_count,
  co.display_name                                         as company_name,
  co.logo_url                                             as company_logo
   FROM users u
     LEFT JOIN LATERAL ( SELECT c.id,
            c.display_name,
            c.logo_url
           FROM company_members m
             JOIN companies c ON c.id = m.company_id
          WHERE m.user_id = u.id AND m.status = 'active'::text AND c.status = 'approved'::text
         LIMIT 1) co ON true
  WHERE u.is_agent = true AND u.agent_status = 'approved'::text AND COALESCE((u.agent_profile ->> 'rateWeekday'::text)::numeric, 0::numeric) > 0::numeric AND COALESCE((u.agent_profile ->> 'rateWeekend'::text)::numeric, 0::numeric) > 0::numeric AND jsonb_typeof(u.agent_profile -> 'serviceCities'::text) = 'array'::text AND jsonb_array_length(u.agent_profile -> 'serviceCities'::text) > 0 AND (EXISTS ( SELECT 1
           FROM jsonb_each(COALESCE(u.agent_profile -> 'daySchedule'::text, '{}'::jsonb)) d(key, value)
          WHERE jsonb_typeof(d.value) = 'array'::text AND jsonb_array_length(d.value) > 0)) AND
        CASE
            WHEN COALESCE(u.account_kind, 'customer'::text) = 'staff'::text THEN co.id IS NOT NULL AND NOT (EXISTS ( SELECT 1
               FROM identity_verifications iv
              WHERE iv.user_id = u.id AND iv.status = 'rejected'::text))
            ELSE COALESCE(u.agent_profile ->> 'payoutType'::text, ''::text) <> ''::text AND (EXISTS ( SELECT 1
               FROM identity_verifications iv
              WHERE iv.user_id = u.id AND iv.status = 'verified'::text))
        END AND (NOT u.is_test OR (EXISTS ( SELECT 1
           FROM users me
          WHERE me.id = auth.uid() AND me.is_test))) AND (EXISTS ( SELECT 1
           FROM push_subscriptions s
          WHERE s.user_id = u.id))
;

-- reviews.cleaner_id is text, users.id is uuid: keep the ::text cast.
create or replace view public.guest_reviews as
select
  r.id,
  r.cleaner_id,
  (regexp_split_to_array(btrim(r.author), '\s+'))[1]
    || case when cardinality(regexp_split_to_array(btrim(r.author), '\s+')) > 1
            then ' ' || left((regexp_split_to_array(btrim(r.author), '\s+'))[cardinality(regexp_split_to_array(btrim(r.author), '\s+'))], 1) || '.'
            else '' end                                   as author,
  r.rating,
  r.text,
  r.date
from public.reviews r
where r.cleaner_id in (select g.id::text from public.guest_agents g);

revoke all on public.guest_agents, public.guest_reviews from anon, authenticated;
grant select on public.guest_agents, public.guest_reviews to anon;

create table if not exists public.guest_support (
  id         uuid primary key default gen_random_uuid(),
  email      text not null check (length(email) between 5 and 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.guest_support enable row level security;
revoke all on public.guest_support from anon, authenticated;
grant insert (email, body) on public.guest_support to anon;
drop policy if exists guest_support_anon_insert on public.guest_support;
create policy guest_support_anon_insert on public.guest_support for insert to anon with check (true);

-- Abuse limit for the anon insert: 20/min overall, 3/hour per email.
create index if not exists guest_support_created_idx on public.guest_support (created_at);
create index if not exists guest_support_email_idx on public.guest_support (lower(email), created_at);
create or replace function public.guest_support_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.guest_support where created_at > now() - interval '1 minute') >= 20
     or (select count(*) from public.guest_support
         where lower(email) = lower(new.email) and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Too many messages, try again later' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.guest_support_rate_limit() from public, anon, authenticated;
drop trigger if exists guest_support_rate_limit on public.guest_support;
create trigger guest_support_rate_limit before insert on public.guest_support
  for each row execute function public.guest_support_rate_limit();

-- public_agents exposes full names + account_no; signed-in users only.
-- Prior grants (2026-12-18): anon SELECT, authenticated SELECT. Rollback:
--   grant select on public.public_agents to anon;
revoke select on public.public_agents from anon;

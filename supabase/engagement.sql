-- Engagement Phase 3 (cleaners): stats rollup, levels, week streak, badges.
-- Schema parts are idempotent. The backfill only touches cleaners without a stats row.

alter table platform_settings add column if not exists rewards jsonb not null
  default '{"cleanerPerks":{"expertReferrerShare":0.035,"royalCommissionCut":0.01}}'::jsonb;
alter table users add column if not exists recap_push boolean not null default true;
-- users has column-level update grants (see notif_prefs.sql).
grant update (recap_push) on users to authenticated;

create table if not exists cleaner_stats (
  user_id uuid primary key references users(id) on delete cascade,
  jobs int not null default 0,
  rating numeric not null default 0,
  reviews int not null default 0,
  cancels int not null default 0,
  cancel_rate numeric not null default 0,
  level smallint not null default 1,
  level_seen smallint not null default 1,
  streak int not null default 0,
  best_streak int not null default 0,
  last_week date,
  progress jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  side text not null check (side in ('cleaner', 'host')),
  badge text not null,
  earned_at timestamptz not null default now(),
  seen_at timestamptz,
  unique (user_id, side, badge)
);

create table if not exists cleaner_recaps (
  user_id uuid not null references users(id) on delete cascade,
  week date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, week)
);

alter table cleaner_stats enable row level security;
alter table achievements enable row level security;
alter table cleaner_recaps enable row level security;
drop policy if exists cleaner_stats_own on cleaner_stats;
create policy cleaner_stats_own on cleaner_stats for select to authenticated using (user_id = auth.uid());
drop policy if exists achievements_own on achievements;
create policy achievements_own on achievements for select to authenticated using (user_id = auth.uid());
-- cleaner_recaps has no policy: service role only.
revoke all on cleaner_stats, achievements, cleaner_recaps from anon, authenticated;
grant select on cleaner_stats, achievements to authenticated;

create or replace function nicosia_week(ts timestamptz) returns date
language sql stable as $$ select date_trunc('week', ts at time zone 'Europe/Nicosia')::date $$;

-- Completed jobs and cleaner cancels are server-only: end users (PostgREST role
-- 'authenticated') can never set them. Cron, postgres and service role pass.
-- Also closes level forgery: no past-dated inserts/moves (cron would complete
-- them), completed jobs are frozen on status/cleaner/date, and the cleaner can
-- only be swapped while the job is still pending.
create or replace function jobs_engagement_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/Nicosia')::date;
begin
  if auth.role() = 'authenticated' then
    if tg_op = 'INSERT' then
      if new.status = 'completed' or new.cleaner_cancelled_at is not null then
        raise exception 'jobs: status completed and cleaner cancel are server-only';
      end if;
      if new.status is null or new.status not in ('pending', 'approved')
         or new.date is null or new.date < today then
        raise exception 'jobs: change not allowed';
      end if;
    else
      if (new.status = 'completed' and old.status is distinct from 'completed')
         or new.cleaner_cancelled_at is distinct from old.cleaner_cancelled_at then
        raise exception 'jobs: status completed and cleaner cancel are server-only';
      end if;
      if old.status = 'completed' and (new.status is distinct from old.status
           or new.cleaner_uid is distinct from old.cleaner_uid
           or new.date is distinct from old.date) then
        raise exception 'jobs: change not allowed';
      end if;
      if new.cleaner_uid is distinct from old.cleaner_uid and old.status is distinct from 'pending' then
        raise exception 'jobs: change not allowed';
      end if;
      if new.date is distinct from old.date and (new.date is null or new.date < today) then
        raise exception 'jobs: change not allowed';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_jobs_engagement_guard on jobs;
create trigger trg_jobs_engagement_guard before insert or update on jobs
  for each row execute function jobs_engagement_guard();

-- Completed jobs that count: not fully refunded, never self-booked.
create or replace function counted_jobs(uid uuid) returns setof jobs
language sql stable security definer set search_path = public as $$
  select j.* from jobs j
  left join bookings b on b.id = j.booking_id
  where j.cleaner_uid = uid and j.status = 'completed'
    and j.customer_uid is distinct from j.cleaner_uid
    and not (coalesce(b.refund->>'status', '') = 'approved'
             and coalesce((b.refund->>'amount')::numeric, b.total, 0) >= coalesce(b.total, 0))
$$;

create or replace function award_cleaner_badges(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  s cleaner_stats;
  five_max int; five_cur int; rock_max int; rock_cur int;
  wkend int; turn int; regs int;
  earned text[];
begin
  select * into s from cleaner_stats where user_id = uid;
  if not found then return; end if;

  with r as (
    select rating = 5 as ok,
           row_number() over (order by created_at) rn,
           row_number() over (partition by rating = 5 order by created_at) rk
    from reviews where cleaner_id = uid::text
  ), runs as (select count(*) len, max(rn) last_rn from r where ok group by rn - rk)
  select coalesce(max(len), 0),
         coalesce((select len from runs where last_rn = (select max(rn) from r)), 0)
    into five_max, five_cur from runs;

  with ev as (
    select true as ok, date as sd, created_at from counted_jobs(uid)
    union all
    select false, (cleaner_cancelled_at at time zone 'Europe/Nicosia')::date, created_at
      from jobs where cleaner_uid = uid and cleaner_cancelled_at is not null
  ), r as (
    select ok,
           row_number() over (order by sd, created_at) rn,
           row_number() over (partition by ok order by sd, created_at) rk
    from ev
  ), runs as (select count(*) len, max(rn) last_rn from r where ok group by rn - rk)
  select coalesce(max(len), 0),
         coalesce((select len from runs where last_rn = (select max(rn) from r)), 0)
    into rock_max, rock_cur from runs;

  select count(*) into wkend from counted_jobs(uid) where extract(isodow from date) in (6, 7);
  select count(*) into turn from counted_jobs(uid) j join bookings b on b.id = j.booking_id
   where b.address_id is not null
     and exists (select 1 from connected_listings l where l.address_id::text = b.address_id::text);
  select count(*) into regs from (
    select customer_uid from counted_jobs(uid) where customer_uid is not null
    group by customer_uid having count(*) >= 2) x;

  update cleaner_stats set progress = jsonb_build_object(
    'fiveStarRun', five_cur, 'rockSolidRun', rock_cur, 'weekend', wkend, 'turnover', turn, 'regulars', regs)
   where user_id = uid;

  earned := array_remove(array[
    case when s.jobs >= 1 then 'first_clean' end,
    case when s.jobs >= 10 then 'cleans_10' end,
    case when s.jobs >= 50 then 'cleans_50' end,
    case when s.jobs >= 100 then 'cleans_100' end,
    case when s.jobs >= 250 then 'cleans_250' end,
    case when s.best_streak >= 4 then 'streak_4' end,
    case when s.best_streak >= 12 then 'streak_12' end,
    case when s.best_streak >= 26 then 'streak_26' end,
    case when five_max >= 10 then 'five_star_run' end,
    case when rock_max >= 25 then 'rock_solid' end,
    case when wkend >= 10 then 'weekend_hero' end,
    case when turn >= 25 then 'turnover_pro' end,
    case when regs >= 5 then 'regulars' end
  ], null);
  insert into achievements (user_id, side, badge)
  select uid, 'cleaner', b from unnest(earned) b
  on conflict (user_id, side, badge) do nothing;
end $$;

-- Streak, replayed from history: +1 on the first counted job of a week (job date
-- week); a cleaner cancel resets to 0 and blocks its Nicosia week. Empty weeks
-- change nothing (paused). A recorded best is never lowered.
create or replace function replay_cleaner_streak(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; st int := 0; best int := 0; lw date;
begin
  for e in
    select 'done' k, (date::timestamp at time zone 'Europe/Nicosia') ts, date_trunc('week', date)::date wk
      from counted_jobs(uid)
    union all
    select 'cancel', cleaner_cancelled_at, nicosia_week(cleaner_cancelled_at)
      from jobs where cleaner_uid = uid and cleaner_cancelled_at is not null
    order by 2
  loop
    if e.k = 'cancel' then st := 0; lw := e.wk;
    elsif lw is null or e.wk > lw then st := st + 1; best := greatest(best, st); lw := e.wk;
    end if;
  end loop;
  update cleaner_stats set streak = st, best_streak = greatest(best_streak, best), last_week = lw
   where user_id = uid;
end $$;

create or replace function recompute_cleaner_stats(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int; c int; rt numeric; rv int; cr numeric; lvl smallint;
begin
  if uid is null then return; end if;
  select coalesce(customer_rating, 0), coalesce(customer_reviews_count, 0) into rt, rv from users where id = uid;
  if not found then return; end if;
  select count(*) into n from counted_jobs(uid);
  select count(*) into c from jobs where cleaner_uid = uid and cleaner_cancelled_at is not null;
  cr := case when n + c > 0 then c::numeric / (n + c) else 0 end;
  lvl := case
    when n >= 100 and rt >= 4.8 and cr < 0.03 then 5
    when n >= 40 and rt >= 4.7 then 4
    when n >= 25 and rt >= 4.6 then 3
    when n >= 10 and rt >= 4.5 then 2
    else 1 end;
  insert into cleaner_stats as s (user_id, jobs, rating, reviews, cancels, cancel_rate, level, level_seen)
  values (uid, n, rt, rv, c, round(cr, 4), lvl, 1)
  on conflict (user_id) do update set
    jobs = excluded.jobs, rating = excluded.rating, reviews = excluded.reviews,
    cancels = excluded.cancels, cancel_rate = excluded.cancel_rate,
    level = greatest(s.level, excluded.level), updated_at = now();
  perform replay_cleaner_streak(uid);
  perform award_cleaner_badges(uid);
end $$;

create or replace function jobs_engagement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.cleaner_uid is not null
     and (new.status is distinct from old.status
          or new.cleaner_cancelled_at is distinct from old.cleaner_cancelled_at
          or new.cleaner_uid is distinct from old.cleaner_uid) then
    perform recompute_cleaner_stats(new.cleaner_uid);
  end if;
  if old.cleaner_uid is not null and old.cleaner_uid is distinct from new.cleaner_uid then
    perform recompute_cleaner_stats(old.cleaner_uid);
  end if;
  return null;
end $$;
drop trigger if exists trg_jobs_engagement on jobs;
create trigger trg_jobs_engagement after update of status, cleaner_cancelled_at, cleaner_uid on jobs
  for each row execute function jobs_engagement();

-- Runs after trg_review_rating (AFTER triggers fire in name order), so users.customer_rating is fresh.
create or replace function reviews_engagement() returns trigger
language plpgsql security definer set search_path = public as $$
declare cid text;
begin
  cid := case when tg_op = 'DELETE' then old.cleaner_id else new.cleaner_id end;
  if cid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform recompute_cleaner_stats(cid::uuid);
  end if;
  return null;
end $$;
drop trigger if exists trg_review_stats on reviews;
create trigger trg_review_stats after insert or update or delete on reviews
  for each row execute function reviews_engagement();

create or replace function bookings_engagement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.cleaner_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform recompute_cleaner_stats(new.cleaner_id::uuid);
  end if;
  return null;
end $$;
drop trigger if exists trg_bookings_engagement on bookings;
create trigger trg_bookings_engagement after update of refund on bookings
  for each row when (new.refund is distinct from old.refund) execute function bookings_engagement();

create or replace function mark_level_seen() returns void
language sql security definer set search_path = public as $$
  update cleaner_stats set level_seen = level where user_id = auth.uid() $$;

create or replace function mark_badges_seen(badges text[] default null) returns void
language sql security definer set search_path = public as $$
  update achievements set seen_at = now()
   where user_id = auth.uid() and seen_at is null and (badges is null or badge = any(badges)) $$;

-- Team builder (rules mirror DEFAULT_CONFIG.referral in src/data/platform.ts
-- and REFERRAL in supabase/functions/statements).
create or replace function award_team_builder() returns void
language sql security definer set search_path = public as $$
  insert into achievements (user_id, side, badge)
  select distinct me.id, 'cleaner', 'team_builder'
  from users me
  join users r on r.referred_by_code = me.referral_code and r.id <> me.id
  where me.referral_code is not null
    and me.is_agent
    and coalesce(r.customer_rating, 0) >= 4.0
    and exists (select 1 from identity_verifications v where v.user_id = r.id and v.status = 'verified')
    and exists (
      select 1 from (
        select date_trunc('month', j.date) m, sum(j.duration_hours) h
        from counted_jobs(r.id) j
        where j.date < date_trunc('month', now() at time zone 'Europe/Nicosia')
        group by 1
      ) mm
      where mm.h >= 80
        and (select count(*) from jobs c
              where c.cleaner_uid = r.id and c.cleaner_cancelled_at is not null
                and date_trunc('month', c.cleaner_cancelled_at at time zone 'Europe/Nicosia') = mm.m) <= 3)
  on conflict (user_id, side, badge) do nothing
$$;

-- Nightly: Team builder, then refresh every rollup.
create or replace function engagement_nightly() returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  perform award_team_builder();
  for u in select user_id from cleaner_stats loop
    perform recompute_cleaner_stats(u);
  end loop;
end $$;

revoke all on function counted_jobs(uuid), award_cleaner_badges(uuid), recompute_cleaner_stats(uuid),
  replay_cleaner_streak(uuid), award_team_builder(), engagement_nightly(), jobs_engagement(),
  jobs_engagement_guard(), reviews_engagement(), bookings_engagement() from public, anon, authenticated;
revoke all on function mark_level_seen(), mark_badges_seen(text[]) from public, anon;
grant execute on function mark_level_seen(), mark_badges_seen(text[]) to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'cleaner_stats') then
    alter publication supabase_realtime add table cleaner_stats;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'achievements') then
    alter publication supabase_realtime add table achievements;
  end if;
end $$;

-- Backfill cleaners that have no stats row yet: stats, streak replayed from history,
-- badges. Everything is marked seen so nobody gets a burst of celebrations.
do $$
declare u uuid;
begin
  for u in select distinct j.cleaner_uid from jobs j
            where j.cleaner_uid is not null
              and not exists (select 1 from cleaner_stats s where s.user_id = j.cleaner_uid) loop
    perform recompute_cleaner_stats(u);
    update cleaner_stats set level_seen = level where user_id = u;
    update achievements set seen_at = now() where user_id = u and side = 'cleaner' and seen_at is null;
  end loop;
end $$;

-- ===== Engagement Phase 3, Task 2: level on public views + Royal commission cut =====

-- Customers see only the level. Appended as the LAST column (Postgres rejects reordering).
create or replace view public_agents as
SELECT u.id,
    u.name,
    u.agent_profile - 'payoutName'::text - 'payoutNumber'::text - 'payoutExpiry'::text - 'payoutIban'::text AS agent_profile,
    u.customer_rating,
    u.customer_reviews_count,
    u.account_no,
    co.id AS company_id,
    co.display_name AS company_name,
    co.logo_url AS company_logo,
    coalesce((select cs.level from cleaner_stats cs where cs.user_id = u.id), 1)::smallint as level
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
          WHERE s.user_id = u.id));

-- Guest mode: same level column, LAST column.
create or replace view guest_agents as
SELECT u.id,
    (regexp_split_to_array(btrim(u.name), '\s+'::text))[1] ||
        CASE
            WHEN cardinality(regexp_split_to_array(btrim(u.name), '\s+'::text)) > 1 THEN (' '::text || "left"((regexp_split_to_array(btrim(u.name), '\s+'::text))[cardinality(regexp_split_to_array(btrim(u.name), '\s+'::text))], 1)) || '.'::text
            ELSE ''::text
        END AS name,
    jsonb_strip_nulls(jsonb_build_object('photoUrl', u.agent_profile -> 'photoUrl'::text, 'rateWeekday', u.agent_profile -> 'rateWeekday'::text, 'rateWeekend', u.agent_profile -> 'rateWeekend'::text, 'bio', u.agent_profile -> 'bio'::text, 'languages', u.agent_profile -> 'languages'::text, 'daySchedule', u.agent_profile -> 'daySchedule'::text, 'workDays', u.agent_profile -> 'workDays'::text, 'workStart', u.agent_profile -> 'workStart'::text, 'workEnd', u.agent_profile -> 'workEnd'::text, 'timeOff', u.agent_profile -> 'timeOff'::text, 'instantBook', u.agent_profile -> 'instantBook'::text, 'serviceCities', u.agent_profile -> 'serviceCities'::text)) AS agent_profile,
    u.customer_rating,
    u.customer_reviews_count,
    co.display_name AS company_name,
    co.logo_url AS company_logo,
    coalesce((select cs.level from cleaner_stats cs where cs.user_id = u.id), 1)::smallint as level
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
          WHERE s.user_id = u.id));

grant select on public_agents to authenticated;
grant select on guest_agents to anon;

-- Royal (level 5) commission cut on bookings.
CREATE OR REPLACE FUNCTION public.enforce_booking_price()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    -- Royal (level 5): Cinderella fee cut, platform_settings.rewards.cleanerPerks.royalCommissionCut.
    if (select level from cleaner_stats where user_id = new.cleaner_id::uuid) = 5 then
      crate := greatest(crate - coalesce((s.rewards->'cleanerPerks'->>'royalCommissionCut')::numeric, 0.01), 0);
    end if;
    new.cleaner_commission := round(new.cleaner_pay * crate, 2);
  end if;
  new.commission := round(new.cleaner_pay * fee, 2);
  new.total := new.cleaner_pay + new.commission;
  return new;
end $function$;

-- Royal (level 5) commission cut on jobs.
CREATE OR REPLACE FUNCTION public.enforce_job_price()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    -- Royal (level 5): Cinderella fee cut, platform_settings.rewards.cleanerPerks.royalCommissionCut.
    if (select level from cleaner_stats where user_id = new.cleaner_uid) = 5 then
      crate := greatest(crate - coalesce((s.rewards->'cleanerPerks'->>'royalCommissionCut')::numeric, 0.01), 0);
    end if;
    new.cleaner_commission := round(gross * crate, 2);
  end if;
  new.cleaner_pay := gross - new.cleaner_commission;
  return new;
end $function$;

-- ===== Engagement Phase 3 hardening: booking-backed jobs, one review per job, no-show streak, expert_since =====
-- Apply from this header to the end of the file. Idempotent.

alter table cleaner_stats add column if not exists expert_since timestamptz;
alter table reviews add column if not exists job_id uuid references jobs(id) on delete set null;

-- Jobs written by end users must be backed by their own booking for the same
-- cleaner and date. The client inserts the booking first, but booking and job are
-- separate requests, so the pair is checked from whichever side lands second.
-- Both sides take the same per-booking advisory lock, so the second statement
-- waits for the first to commit and then sees its row.
create or replace function jobs_engagement_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/Nicosia')::date;
  b bookings;
begin
  if auth.role() = 'authenticated' then
    if tg_op = 'INSERT' then
      if new.status = 'completed' or new.cleaner_cancelled_at is not null then
        raise exception 'jobs: status completed and cleaner cancel are server-only';
      end if;
      if new.status is null or new.status not in ('pending', 'approved')
         or new.date is null or new.date < today or new.booking_id is null then
        raise exception 'jobs: change not allowed';
      end if;
      perform pg_advisory_xact_lock(hashtextextended('booking:' || new.booking_id::text, 0));
      select * into b from bookings where id = new.booking_id;
      if found and (b.user_id is distinct from auth.uid()
                    or (new.cleaner_uid is not null and b.cleaner_id is distinct from new.cleaner_uid::text)
                    or b.date is distinct from new.date) then
        raise exception 'jobs: change not allowed';
      end if;
    else
      if (new.status = 'completed' and old.status is distinct from 'completed')
         or new.cleaner_cancelled_at is distinct from old.cleaner_cancelled_at then
        raise exception 'jobs: status completed and cleaner cancel are server-only';
      end if;
      if new.booking_id is distinct from old.booking_id then
        raise exception 'jobs: change not allowed';
      end if;
      if old.status = 'completed' and (new.status is distinct from old.status
           or new.cleaner_uid is distinct from old.cleaner_uid
           or new.date is distinct from old.date) then
        raise exception 'jobs: change not allowed';
      end if;
      if new.cleaner_uid is distinct from old.cleaner_uid and old.status is distinct from 'pending' then
        raise exception 'jobs: change not allowed';
      end if;
      if new.date is distinct from old.date and (new.date is null or new.date < today) then
        raise exception 'jobs: change not allowed';
      end if;
    end if;
  end if;
  return new;
end $$;

-- Booking side of the same check: a job already pointing at this booking must
-- belong to the same customer, cleaner and date.
create or replace function bookings_job_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'authenticated' then
    perform pg_advisory_xact_lock(hashtextextended('booking:' || new.id::text, 0));
    if exists (select 1 from jobs j where j.booking_id = new.id
                 and (j.customer_uid is distinct from new.user_id
                      or (j.cleaner_uid is not null and j.cleaner_uid::text is distinct from new.cleaner_id)
                      or j.date is distinct from new.date)) then
      raise exception 'bookings: change not allowed';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_bookings_job_guard on bookings;
create trigger trg_bookings_job_guard before insert on bookings
  for each row execute function bookings_job_guard();

-- Completed jobs that count: backed by a live booking of the same customer and
-- cleaner (one job per booking), not fully refunded, never self-booked.
create or replace function counted_jobs(uid uuid) returns setof jobs
language sql stable security definer set search_path = public as $$
  select distinct on (j.booking_id) j.* from jobs j
  join bookings b on b.id = j.booking_id
  where j.cleaner_uid = uid and j.status = 'completed'
    and j.customer_uid is distinct from j.cleaner_uid
    and b.status is distinct from 'cancelled'
    and b.user_id = j.customer_uid
    and b.cleaner_id = j.cleaner_uid::text
    and not (coalesce(b.refund->>'status', '') = 'approved'
             and coalesce((b.refund->>'amount')::numeric, b.total, 0) >= coalesce(b.total, 0))
  order by j.booking_id, j.date, j.created_at
$$;

-- Reviews: never about yourself, and one per author per job. End-user inserts get
-- job_id assigned here (the latest eligible job not yet reviewed by the author);
-- older reviews without job_id still count against the author's eligible jobs.
create or replace function reviews_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare jid uuid;
begin
  if new.author_id is not null and new.author_id::text = new.cleaner_id then
    raise exception 'reviews: change not allowed';
  end if;
  if tg_op = 'INSERT' and auth.role() = 'authenticated' then
    if (select count(*) from jobs j
         where j.customer_uid = new.author_id and j.cleaner_uid::text = new.cleaner_id
           and j.status::text in ('completed', 'approved', 'modified') and j.date <= current_date)
       <= (select count(*) from reviews r where r.author_id = new.author_id and r.cleaner_id = new.cleaner_id) then
      raise exception 'reviews: change not allowed';
    end if;
    select j.id into jid from jobs j
     where j.customer_uid = new.author_id and j.cleaner_uid::text = new.cleaner_id
       and j.status::text in ('completed', 'approved', 'modified') and j.date <= current_date
       and (new.job_id is null or j.id = new.job_id)
       and not exists (select 1 from reviews r where r.author_id = new.author_id and r.job_id = j.id)
     order by j.date desc, j.created_at desc limit 1;
    if jid is null then
      raise exception 'reviews: change not allowed';
    end if;
    new.job_id := jid;
  end if;
  return new;
end $$;
drop trigger if exists trg_reviews_guard on reviews;
create trigger trg_reviews_guard before insert or update on reviews
  for each row execute function reviews_guard();
create unique index if not exists reviews_author_job_uniq on reviews (author_id, job_id) where job_id is not null;

-- Streak: an approved "Cleaner didn't show up" refund is a cancel at the end of
-- the booking's day (resets to 0 and blocks that week).
create or replace function replay_cleaner_streak(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; st int := 0; best int := 0; lw date;
begin
  for e in
    select 'done' k, (date::timestamp at time zone 'Europe/Nicosia') ts, date_trunc('week', date)::date wk
      from counted_jobs(uid)
    union all
    select 'cancel', cleaner_cancelled_at, nicosia_week(cleaner_cancelled_at)
      from jobs where cleaner_uid = uid and cleaner_cancelled_at is not null
    union all
    select 'cancel', ((b.date + 1)::timestamp at time zone 'Europe/Nicosia') - interval '1 second',
           date_trunc('week', b.date)::date
      from bookings b
     where b.cleaner_id = uid::text and b.date is not null
       and b.refund->>'status' = 'approved' and b.refund->>'reason' = 'Cleaner didn''t show up'
    order by 2
  loop
    if e.k = 'cancel' then st := 0; lw := e.wk;
    elsif lw is null or e.wk > lw then st := st + 1; best := greatest(best, st); lw := e.wk;
    end if;
  end loop;
  update cleaner_stats set streak = st, best_streak = greatest(best_streak, best), last_week = lw
   where user_id = uid;
end $$;

-- expert_since: set once, the first time the level reaches Expert (4) or higher.
create or replace function recompute_cleaner_stats(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int; c int; rt numeric; rv int; cr numeric; lvl smallint;
begin
  if uid is null then return; end if;
  select coalesce(customer_rating, 0), coalesce(customer_reviews_count, 0) into rt, rv from users where id = uid;
  if not found then return; end if;
  select count(*) into n from counted_jobs(uid);
  select count(*) into c from jobs where cleaner_uid = uid and cleaner_cancelled_at is not null;
  cr := case when n + c > 0 then c::numeric / (n + c) else 0 end;
  lvl := case
    when n >= 100 and rt >= 4.8 and cr < 0.03 then 5
    when n >= 40 and rt >= 4.7 then 4
    when n >= 25 and rt >= 4.6 then 3
    when n >= 10 and rt >= 4.5 then 2
    else 1 end;
  insert into cleaner_stats as s (user_id, jobs, rating, reviews, cancels, cancel_rate, level, level_seen, expert_since)
  values (uid, n, rt, rv, c, round(cr, 4), lvl, 1, case when lvl >= 4 then now() end)
  on conflict (user_id) do update set
    jobs = excluded.jobs, rating = excluded.rating, reviews = excluded.reviews,
    cancels = excluded.cancels, cancel_rate = excluded.cancel_rate,
    level = greatest(s.level, excluded.level),
    expert_since = coalesce(s.expert_since, case when greatest(s.level, excluded.level) >= 4 then now() end),
    updated_at = now();
  perform replay_cleaner_streak(uid);
  perform award_cleaner_badges(uid);
end $$;

update cleaner_stats set expert_since = now() where level >= 4 and expert_since is null;

-- Nightly: Team builder, then refresh every rollup, including cleaners with jobs
-- but no stats row yet.
create or replace function engagement_nightly() returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  perform award_team_builder();
  for u in select user_id from cleaner_stats
           union
           select distinct cleaner_uid from jobs where cleaner_uid is not null loop
    perform recompute_cleaner_stats(u);
  end loop;
end $$;

revoke all on function counted_jobs(uuid), recompute_cleaner_stats(uuid), replay_cleaner_streak(uuid),
  engagement_nightly(), jobs_engagement_guard(), bookings_job_guard(), reviews_guard()
  from public, anon, authenticated;

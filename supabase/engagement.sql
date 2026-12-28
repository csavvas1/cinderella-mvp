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

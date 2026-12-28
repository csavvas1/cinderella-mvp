# Engagement Phase 3 (Cleaners) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the cleaner-side engagement features from spec Phase 3:
- levels 1-5, with a customer-visible tag, a search boost and perks;
- a week streak;
- 14 badges;
- a compact Jobs header;
- an Earnings level card;
- Levels and Achievements sheets;
- a level-up overlay and a badge toast;
- a customer level explainer;
- a Sunday recap push;
- an admin priority-support flag and an admin perks editor.

**Architecture:**
- **Server owns all numbers.** A new `cleaner_stats` rollup and an `achievements` table are kept current by triggers on `jobs`, `reviews` and `bookings.refund`, plus a nightly pg_cron job. The client only reads its own rows (RLS select-own, realtime) and calls two "mark seen" RPCs.
- **Customers see only `level`.** It is appended as the last column of `public_agents`/`guest_agents`.
- **Money perks live in `platform_settings.rewards.cleanerPerks`:**
  - The Royal commission cut is applied inside `enforce_booking_price`/`enforce_job_price`.
  - The Expert invite share is applied in the client referral math and in the `statements` edge function.
- **UI:** new screens are small components under `src/components/`, mounted from the screens that open them. The overlay and toast are portalled into `.phone`, like `Confirmed.tsx`.

**Tech Stack:** React 18 + Vite + TypeScript PWA (HashRouter), Supabase (Postgres, Edge Functions on Deno), Playwright e2e. There is no unit test runner. Verification is `npm run build` (tsc + vite), live SQL checks through the Management API, `dryRun` for the recap function, and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-engagement-design.md`, used in three places:
- "Phase 3 — Cleaners" (lines 132-214);
- "Data model" (lines 378-412);
- Testing (lines 428-442).

**Approved mockups:** `.superpowers/brainstorm/273-1797415278/content/phase3-cleaners-v3.html` (B, C, D, G and rules) and `phase3-round2.html` (A, E, F, H).
- Build them more refined and smooth than the mockups.
- No share button.
- No custom-drawn mascot body parts.

---

## Project rules (read before every task)

**Repo and git**
- Repo root: `C:\Users\schrysostomou\Desktop\App\cinderella-mvp`. In Bash use `/c/Users/schrysostomou/Desktop/App/cinderella-mvp`. The Bash cwd persists, so `cd` to the repo root before running git, npm or e2e.
- Commit and push to `main` after every task.
  - Stage files **by name** only. Never use `git add -A` or `git add .`.
  - Never use `--no-verify`. A pre-commit secret scan runs.
- **NEVER stage:** `dev-dist/`, `tsconfig.tsbuildinfo`, `src/components/LinkedCardPicker.tsx`, `src/components/PaymentPicker.tsx`, `src/components/AddCardSheet.tsx`, `src/types.ts`, `src/data/seed.ts`, `src/lib/profile.ts`, `supabase/cards_display.sql`, `.gitignore`, `_t.mjs`, `mascot-review/`, `mascot-rive/`.
- **`src/screens/customer/CleanerDetail.tsx` is on the never-stage list.** Task 10 changes it only if the user has approved that edit (see Open decision 7). Without approval, skip the CleanerDetail step.
- `src/types.ts` may be **imported**, never edited.

**UI**
- No emojis anywhere (UI, push text, code, commits). Use lucide line icons only.
- Minimal UI: build only what is listed. No extra helper text, badges or icons.
- Every new UI string goes through `t()`/`tn()`, with Greek added in Task 14.
- Motion respects reduced motion: use `reducedMotion()` from `src/lib/feel.ts` and the CSS `@media (prefers-reduced-motion: reduce)`.

**Secrets and side effects**
- Never print keys, tokens or env file contents. Secrets live in `~/.claude/secrets/`.
- Committed cron SQL keeps the literal `<SERVICE_ROLE_KEY>` placeholder.
- Never POST to cron functions except with `{"dryRun":true}`. Never send real pushes or emails.
- No new files beyond those approved in "Proposed new files" below. Delete any temp files you create (`q.json`, etc.).

**Subagents:** dispatch with `model: "opus"`. The default model returns 403.

**Build command:** `cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && npm run build`
Expected: exits 0 with no TS errors.

**Admin build:** `cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp/admin && npm run build`
Expected: exits 0.

**E2E command (one spec):**
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && NODE_OPTIONS=--use-system-ca E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/levels.spec.ts
```

**Live SQL (one statement or a small query):**
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
Q="select 1"
node -e "require('fs').writeFileSync('q.json', JSON.stringify({query: process.argv[1]}))" "$Q"
curl -s --ssl-no-revoke -X POST https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/database/query \
  -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" -H "Content-Type: application/json" --data @q.json
rm -f q.json
```

**Live SQL (apply a whole file):**
```bash
node -e "process.stdout.write(JSON.stringify({query:require('fs').readFileSync('supabase/engagement.sql','utf8')}))" \
 | curl -s --ssl-no-revoke -X POST https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/database/query \
   -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" -H "Content-Type: application/json" --data-binary @-
```
Expected: `[]` on success, or `{"message": "...ERROR..."}` on failure.

---

## Proposed new files (need approval)

| File | Why | Default |
|---|---|---|
| `supabase/engagement.sql` | Named by the spec. Holds the tables, functions, triggers, RPCs, RLS, realtime, backfill, view columns and the Royal cut. | **Needed.** |
| `supabase/engagement_cron.sql` | Named by the spec. Holds the pg_cron schedules: nightly SQL and the Sunday recap. | **Needed.** |
| `supabase/functions/cleaner-recap/index.ts` | Named by the spec. Sends the Sunday recap push. | **Needed.** |
| `src/data/levels.ts` | Level/badge definitions, progress math and row adapters, shared by 6 components. | **Needed.** |
| `src/components/LevelMark.tsx` | Hexagon level medallion, used by the Jobs chips, Levels page, Earnings card and level-up overlay. | **Needed.** |
| `src/components/LevelsSheet.tsx` | Cleaner Levels page (H) and the customer explainer (H). | **Needed.** |
| `src/components/AchievementsSheet.tsx` | Achievements sheet (C) and the streak rules sheet (kept here so `LevelsSheet` can import both without an import cycle). | **Needed.** |
| `src/components/LevelUpOverlay.tsx` | Full-screen level up (D). | **Needed.** |
| `src/components/BadgeToast.tsx` | Queued 3s badge toast (D). | **Needed.** |
| `e2e/levels.spec.ts` | Spec Testing: "Level chip and sheets". | **Needed.** |
| `admin/src/screens/Engagement.tsx` | Named by the spec for Phase 5. | **Not created now.** The perks editor goes in the existing Overview → Fees "Cleaners" group, and the Phase 4 Rewards tab can absorb it later. |

## Open decisions (defaults chosen, change before executing if needed)

1. **Job source of truth.**
   - A counted job is a `jobs` row with `cleaner_uid = cleaner` and `status = 'completed'`, excluding jobs whose booking has a full approved refund (`refund->>'status' = 'approved'` and refund `amount >= total`, or no amount given). Every app booking has a mirrored `jobs` row with `cleaner_uid`.
   - A cleaner cancel is `jobs.cleaner_cancelled_at is not null`.
   - "Doesn't show" has no separate signal today. A no-show is handled as a cleaner cancel or a refund by support.
2. **Rating** is `users.customer_rating` on the cleaner's row, the same number the profile shows (kept by the existing `trg_review_rating`).
3. **Royal cancel rate** is `cancels / (jobs + cancels) < 0.03`.
4. **Streak week** uses the job's `date` (Monday-start week) for completions, so the 00:20 auto-complete of a Sunday job still counts for Sunday's week. A cancel uses the Nicosia week of `cleaner_cancelled_at`.
   - Empty weeks change nothing (paused). No weekly cron is needed for cleaners; the spec's `engagement-weekly` job is a Phase 4 host concern.
5. **Team builder** is earned when an invited cleaner has a **fully ended** calendar month that passes the referral rules: 80h+, rating 4.0+, verified, at most 3 cleaner cancels.
   - The rule values are hardcoded in SQL, mirroring `DEFAULT_CONFIG.referral` and `statements` (there is no referral column in `platform_settings`). It is checked nightly.
6. **Perk amounts:** `expertReferrerShare` 0.035 and `royalCommissionCut` 0.01, editable in admin.
   - Royal applies even to company cleaners, after any company override or promo, and never below 0.
   - While monetisation is off, the commission is already 0, so the cut has no effect.
7. **CleanerDetail.tsx** (forbidden file): moving the tag to the rating line and opening the explainer needs a small edit there. **Ask the user** before Task 10 Step 5. If they decline, the profile keeps today's badgerow, which then shows the level tag through `cleanerBadges`, with no explainer.
8. **Backfill.** Existing cleaners get stats, a streak replayed from history, and badges, all marked **seen**, so nobody gets a pile of toasts on day one. Cleaner `a322470d…` (10 jobs, 4.50) becomes Rising silently.
9. **Level-up overlay perks:** the "unlocked" lines are the new level's perk list from `LEVELS`, the same text as the Levels page.

---

## File map

| File | Change |
|---|---|
| `supabase/engagement.sql` | New: `rewards` + `recap_push` columns; `cleaner_stats`, `achievements`, `cleaner_recaps`; `nicosia_week`, `counted_jobs`, `recompute_cleaner_stats`, `award_cleaner_badges`, `engagement_nightly`; triggers; `mark_level_seen`/`mark_badges_seen`; RLS; realtime; backfill. Task 2 appends the view `level` columns and the Royal cut. |
| `supabase/engagement_cron.sql` | New: `engagement-nightly` (Task 3), `cleaner-recap` (Task 12). |
| `supabase/functions/cleaner-recap/index.ts` | New edge function, with `dryRun`. |
| `src/data/levels.ts` | New: `LEVELS`, `BADGES`, types, `rowToStats`, `nextLevelInfo`, `badgeProgress`. |
| `src/context/AppStore.tsx` | `cleanerStats`, `achievements`, `recapPush`, `setRecapPush`, `markLevelSeen`, `markBadgesSeen`; load + realtime. |
| `src/components/Mascot.tsx` | `PageHeader` accepts `children` under the title. |
| `src/components/LevelMark.tsx` | New: `LevelMark` medallion. |
| `src/components/LevelsSheet.tsx` | New: `LevelsSheet`, `LevelExplainer`. |
| `src/components/AchievementsSheet.tsx` | New: `AchievementsSheet` (default), `StreakRulesSheet`. |
| `src/components/LevelUpOverlay.tsx` | New. |
| `src/components/BadgeToast.tsx` | New. |
| `src/screens/agent/Jobs.tsx` | Local `JobsLevelChips` (level + streak chips) in the header; Instant booking becomes a small switch on the summary line plus a first-time tip; the old `instantrow` card is removed. |
| `src/screens/agent/Referrals.tsx` | Level card + latest badges; Expert referral share. |
| `src/screens/customer/Account.tsx` | Settings rows: "How levels work" and the "Sunday recap" switch. |
| `src/screens/customer/CleanerList.tsx` | Level boost in Recommended; summary down to 2 tiles. |
| `src/screens/customer/CleanerDetail.tsx` | (Only if approved) the tag on the rating line opens the explainer. |
| `src/data/cleaners.ts` | `level` on `PublicAgentRow` and the cleaner; `cleanerBadges` returns the level tag. |
| `src/data/referral.ts` | `rewardForMonth(perf, share?)`. |
| `src/data/platform.ts` | `CleanerPerks` in config and defaults. |
| `src/lib/platformConfig.ts` | Read `platform_settings.rewards`. |
| `src/lib/feel.ts` | New moment `levelup`. |
| `src/App.tsx` | Mount `LevelUpOverlay` + `BadgeToast` for the cleaner role. |
| `src/theme.css` | Styles for chips, medallions, tags, sheets, card, overlay, toast and the instant pill. |
| `src/data/i18n-el.ts` | Greek for every new key. |
| `supabase/functions/statements/index.ts` | Level-based referrer share. |
| `supabase/functions/admin-api/index.ts` | `saveSettings` rewards; `supportList` priority. |
| `admin/src/screens/Overview.tsx` | Two perk rows in Fees → Cleaners. |
| `admin/src/screens/Support.tsx` | Priority pill. |
| `e2e/levels.spec.ts` | New. |
| `e2e/guest.spec.ts` | Allow the `level` column. |

---

### Task 1: Server rollup (`supabase/engagement.sql`)

**Files:**
- Create: `supabase/engagement.sql`

- [ ] **Step 1: Write the migration**

```sql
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

-- Completed jobs that count: not fully refunded.
create or replace function counted_jobs(uid uuid) returns setof jobs
language sql stable security definer set search_path = public as $$
  select j.* from jobs j
  left join bookings b on b.id = j.booking_id
  where j.cleaner_uid = uid and j.status = 'completed'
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

  with r as (
    select cleaner_cancelled_at is null as ok,
           row_number() over (order by coalesce(cleaner_cancelled_at::date, date), created_at) rn,
           row_number() over (partition by cleaner_cancelled_at is null
                              order by coalesce(cleaner_cancelled_at::date, date), created_at) rk
    from jobs where cleaner_uid = uid and (status = 'completed' or cleaner_cancelled_at is not null)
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
  perform award_cleaner_badges(uid);
end $$;

-- Streak: +1 on the first counted job of a week; a cleaner cancel resets to 0
-- and blocks that week. Empty weeks change nothing (paused).
create or replace function jobs_engagement() returns trigger
language plpgsql security definer set search_path = public as $$
declare wk date;
begin
  if new.cleaner_uid is null then return null; end if;
  if new.cleaner_cancelled_at is not null and old.cleaner_cancelled_at is null then
    perform recompute_cleaner_stats(new.cleaner_uid);
    update cleaner_stats set streak = 0, last_week = nicosia_week(now()), updated_at = now()
     where user_id = new.cleaner_uid;
  elsif new.status = 'completed' and old.status is distinct from 'completed' then
    perform recompute_cleaner_stats(new.cleaner_uid);
    wk := date_trunc('week', new.date)::date;
    update cleaner_stats set streak = streak + 1, best_streak = greatest(best_streak, streak + 1),
           last_week = wk, updated_at = now()
     where user_id = new.cleaner_uid and (last_week is null or last_week < wk);
    perform award_cleaner_badges(new.cleaner_uid);
  elsif new.status is distinct from old.status then
    perform recompute_cleaner_stats(new.cleaner_uid);
  end if;
  return null;
end $$;
drop trigger if exists trg_jobs_engagement on jobs;
create trigger trg_jobs_engagement after update of status, cleaner_cancelled_at on jobs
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

-- Nightly: Team builder (rules mirror DEFAULT_CONFIG.referral in src/data/platform.ts
-- and REFERRAL in supabase/functions/statements), then refresh every rollup.
create or replace function engagement_nightly() returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  insert into achievements (user_id, side, badge)
  select distinct me.id, 'cleaner', 'team_builder'
  from users me
  join users r on r.referred_by_code = me.referral_code and r.id <> me.id
  where me.referral_code is not null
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
  on conflict (user_id, side, badge) do nothing;

  for u in select user_id from cleaner_stats loop
    perform recompute_cleaner_stats(u);
  end loop;
end $$;

revoke all on function counted_jobs(uuid), award_cleaner_badges(uuid), recompute_cleaner_stats(uuid),
  engagement_nightly(), jobs_engagement(), reviews_engagement(), bookings_engagement() from public, anon, authenticated;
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
declare u uuid; e record; st int; best int; lw date;
begin
  for u in select distinct j.cleaner_uid from jobs j
            where j.cleaner_uid is not null
              and not exists (select 1 from cleaner_stats s where s.user_id = j.cleaner_uid) loop
    perform recompute_cleaner_stats(u);
    st := 0; best := 0; lw := null;
    for e in
      select 'done' k, (date::timestamp at time zone 'Europe/Nicosia') ts, date_trunc('week', date)::date wk
        from counted_jobs(u)
      union all
      select 'cancel', cleaner_cancelled_at, nicosia_week(cleaner_cancelled_at)
        from jobs where cleaner_uid = u and cleaner_cancelled_at is not null
      order by 2
    loop
      if e.k = 'cancel' then st := 0; lw := e.wk;
      elsif lw is null or e.wk > lw then st := st + 1; best := greatest(best, st); lw := e.wk;
      end if;
    end loop;
    update cleaner_stats set streak = st, best_streak = best, last_week = lw where user_id = u;
    perform award_cleaner_badges(u);
    update cleaner_stats set level_seen = level where user_id = u;
    update achievements set seen_at = now() where user_id = u and side = 'cleaner' and seen_at is null;
  end loop;
end $$;
```

- [ ] **Step 2: Apply it live**

Run the "apply a whole file" command with `supabase/engagement.sql`.
Expected: `[]`.

- [ ] **Step 3: Verify the backfill**

Run the live SQL with:
```sql
select s.user_id, s.jobs, s.rating, s.cancels, s.level, s.level_seen, s.streak, s.best_streak, s.progress,
  (select array_agg(badge order by badge) from achievements a where a.user_id = s.user_id) badges
from cleaner_stats s order by s.jobs desc limit 10
```
Expected:
- `a322470d-e845-4b24-a176-f3b5002c9816` has `jobs` 10, `rating` 4.50, `level` 2 and `level_seen` 2;
- its badges include `first_clean` and `cleans_10`;
- no row has `level_seen < level`.

- [ ] **Step 4: Verify the trigger in a rolled-back transaction**

Run the live SQL with (the E2E cleaner; nothing persists):
```sql
begin;
update jobs set cleaner_cancelled_at = now()
 where id = (select id from jobs where cleaner_uid = '3a64d36e-ecb6-4179-b9f6-f741f5cc30e0' and cleaner_cancelled_at is null limit 1);
select streak, last_week, cancels from cleaner_stats where user_id = '3a64d36e-ecb6-4179-b9f6-f741f5cc30e0';
rollback;
```
Expected: one row with `streak` 0 and `last_week` = this Monday. If the E2E cleaner has no jobs, the select returns no row. That is fine; skip it.

- [ ] **Step 5: Verify RLS denies writes**

Run the live SQL with:
```sql
select has_table_privilege('authenticated', 'cleaner_stats', 'UPDATE') upd,
       (select count(*) from pg_policies where tablename in ('cleaner_stats','achievements') and cmd <> 'SELECT') write_policies
```
Expected: `upd` = false and `write_policies` = 0.

```sql
select has_column_privilege('authenticated', 'users', 'recap_push', 'SELECT') sel,
       has_column_privilege('authenticated', 'users', 'recap_push', 'UPDATE') upd
```
Expected: both true. If `sel` is false, append `grant select (recap_push) on users to authenticated;` to `engagement.sql`, run that one line live, and re-check.

- [ ] **Step 6: Commit**

```bash
git add supabase/engagement.sql
git commit -m "Engagement P3: cleaner stats rollup, levels, streak, badges (SQL)"
git push
```

---

### Task 2: Level on the public views + Royal commission cut

**Files:**
- Modify: `supabase/engagement.sql` (append)

- [ ] **Step 1: Read the live view definitions**

Run the live SQL with:
```sql
select c.relname, pg_get_viewdef(c.oid, true) def,
  (select array_agg(option) from unnest(c.reloptions) option) opts
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('public_agents','guest_agents')
```
- If `guest_agents` is missing, do only `public_agents` and note it in the commit message (spec Data model).
- Keep the returned `opts`, e.g. `security_invoker=true`, in the `with (...)` clause.

- [ ] **Step 2: Append the views to `engagement.sql`**

For each view, append one statement under a heading comment:
```sql
-- Customers see only the level. Appended as the LAST column (Postgres rejects reordering).
create or replace view public_agents <with (opts) if any> as
<live SELECT list exactly as returned>,
  coalesce((select cs.level from cleaner_stats cs where cs.user_id = <users alias>.id), 1)::smallint as level
<live FROM ... WHERE ... exactly as returned>;
```
- `<users alias>` is the alias the live definition uses for `users`.
- Do the same for `guest_agents`.
- Copy the live text verbatim. Only the one new select item is added.
- Then re-grant select on both views to the same roles as before. Check the current grants with `select grantee, privilege_type from information_schema.role_table_grants where table_name in ('public_agents','guest_agents')`, and write matching `grant select on ... to ...;` lines.

- [ ] **Step 3: Append the Royal cut to both price functions**

- Read the live definitions with `select pg_get_functiondef('public.enforce_booking_price'::regproc)` and the same for `enforce_job_price`.
- Append both full `CREATE OR REPLACE FUNCTION` texts to `engagement.sql`, with exactly one insertion each.

In `enforce_booking_price`, directly **after** the line
`if new.cleaner_promo_rate is not null then crate := least(crate, new.cleaner_promo_rate); end if;`
insert:
```sql
    -- Royal (level 5): Cinderella fee cut, platform_settings.rewards.cleanerPerks.royalCommissionCut.
    if (select level from cleaner_stats where user_id = new.cleaner_id::uuid) = 5 then
      crate := greatest(crate - coalesce((s.rewards->'cleanerPerks'->>'royalCommissionCut')::numeric, 0.01), 0);
    end if;
```

In `enforce_job_price`, directly **after** the line
`if promo is not null then crate := least(crate, promo); end if;`
insert:
```sql
    -- Royal (level 5): Cinderella fee cut, platform_settings.rewards.cleanerPerks.royalCommissionCut.
    if (select level from cleaner_stats where user_id = new.cleaner_uid) = 5 then
      crate := greatest(crate - coalesce((s.rewards->'cleanerPerks'->>'royalCommissionCut')::numeric, 0.01), 0);
    end if;
```

- [ ] **Step 4: Apply only the appended part**

Copy the Task 2 statements into a temp file `t2.sql`, apply it with the "apply a whole file" command (`supabase/engagement.sql` → `t2.sql`), then `rm -f t2.sql`.
Expected: `[]`.

- [ ] **Step 5: Verify**

```sql
select id, level from public_agents limit 3
```
Expected: rows with a `level` column (1 or 2).

```sql
select position('royalCommissionCut' in pg_get_functiondef('public.enforce_booking_price'::regproc)) > 0 b,
       position('royalCommissionCut' in pg_get_functiondef('public.enforce_job_price'::regproc)) > 0 j
```
Expected: `b` = true, `j` = true.

- [ ] **Step 6: Commit**

```bash
git add supabase/engagement.sql
git commit -m "Engagement P3: level column on public views, Royal commission cut"
git push
```

---

### Task 3: Nightly cron

**Files:**
- Create: `supabase/engagement_cron.sql`

- [ ] **Step 1: Write the file**

```sql
-- Engagement pg_cron jobs. Times are UTC. Apply with <SERVICE_ROLE_KEY> substituted at apply time only.

-- Nightly after auto-complete-past-daily (22:20 UTC): Team builder + refresh rollups.
select cron.unschedule('engagement-nightly') where exists (select 1 from cron.job where jobname = 'engagement-nightly');
select cron.schedule('engagement-nightly', '40 22 * * *', $$ select public.engagement_nightly(); $$);
```

- [ ] **Step 2: Apply**

Run the "apply a whole file" command with `supabase/engagement_cron.sql`.
Expected: `[]` or a row with the job id.

- [ ] **Step 3: Verify**

```sql
select jobname, schedule, command from cron.job where jobname = 'engagement-nightly'
```
Expected: one row with schedule `40 22 * * *`.

Run it once by hand to check for errors:
```sql
select public.engagement_nightly()
```
Expected: no error.

- [ ] **Step 4: Commit**

```bash
git add supabase/engagement_cron.sql
git commit -m "Engagement P3: nightly cron"
git push
```

---

### Task 4: Level/badge definitions + store (`src/data/levels.ts`, `AppStore.tsx`)

**Files:**
- Create: `src/data/levels.ts`
- Modify: `src/context/AppStore.tsx` (import line 10 area; interface near `referees: Referee[];` ~508; state near line 826; `hydrateProfile` ~1238-1271; realtime channel ~2039-2071; value object near `referees:` ~3192 and `setPromoPush` ~3408)

- [ ] **Step 1: Write `src/data/levels.ts`**

```ts
import { Award, CalendarDays, Flame, Home, Repeat, ShieldCheck, Sparkles, Star, Trophy, Users, type LucideIcon } from "lucide-react";

export type LevelNo = 1 | 2 | 3 | 4 | 5;

export interface LevelDef {
  no: LevelNo;
  name: string;
  /** Headline on the level-up overlay. */
  youre: string;
  jobs: number;
  rating: number;
  maxCancelRate?: number;
  req: string;
  perks: string[];
}

// Must match the thresholds in recompute_cleaner_stats() (supabase/engagement.sql).
export const LEVELS: LevelDef[] = [
  { no: 1, name: "Starter", youre: "You're a Starter", jobs: 0, rating: 0, req: "", perks: ['"New" tag so hosts give you a first try'] },
  { no: 2, name: "Rising", youre: "You're Rising", jobs: 10, rating: 4.5, req: "10+ jobs · rated 4.5+", perks: [] },
  { no: 3, name: "Pro", youre: "You're a Pro", jobs: 25, rating: 4.6, req: "25+ jobs · rated 4.6+", perks: ['"Pro" tag on your profile', "Higher in search"] },
  { no: 4, name: "Expert", youre: "You're an Expert", jobs: 40, rating: 4.7, req: "40+ jobs · rated 4.7+", perks: ['"Expert" tag on your profile', "Even higher in search", "Priority support from Cinderella", "Bigger invite bonus"] },
  { no: 5, name: "Royal", youre: "You're Royal", jobs: 100, rating: 4.8, maxCancelRate: 0.03, req: "100+ jobs · rated 4.8+ · under 3% cancellations", perks: ['"Royal" tag · top spot in search', "Lower Cinderella fee"] },
];

export type BadgeId =
  | "first_clean" | "cleans_10" | "cleans_50" | "cleans_100" | "cleans_250"
  | "streak_4" | "streak_12" | "streak_26"
  | "five_star_run" | "rock_solid" | "weekend_hero" | "turnover_pro" | "regulars" | "team_builder";

export interface CleanerProgress { fiveStarRun: number; rockSolidRun: number; weekend: number; turnover: number; regulars: number }

export interface CleanerStats {
  jobs: number;
  rating: number;
  reviews: number;
  cancels: number;
  cancelRate: number;
  level: LevelNo;
  levelSeen: LevelNo;
  streak: number;
  bestStreak: number;
  progress: CleanerProgress;
}

export interface Achievement { badge: BadgeId; earnedAt: number; seenAt: number | null }

export interface BadgeDef {
  id: BadgeId;
  name: string;
  desc: string;
  icon: LucideIcon;
  goal: number;
  /** Current value towards `goal`; null = no count shown (Team builder). */
  value: (s: CleanerStats) => number | null;
}

const jobsDesc = "Completed jobs milestones";
const streakDesc = "Week streak milestones";

// Must match award_cleaner_badges() and engagement_nightly() (supabase/engagement.sql).
export const BADGES: BadgeDef[] = [
  { id: "first_clean", name: "First clean", desc: "Complete your first job", icon: Sparkles, goal: 1, value: (s) => s.jobs },
  { id: "cleans_10", name: "10 cleans", desc: jobsDesc, icon: Award, goal: 10, value: (s) => s.jobs },
  { id: "cleans_50", name: "50 cleans", desc: jobsDesc, icon: Award, goal: 50, value: (s) => s.jobs },
  { id: "cleans_100", name: "100 cleans", desc: jobsDesc, icon: Trophy, goal: 100, value: (s) => s.jobs },
  { id: "cleans_250", name: "250 cleans", desc: jobsDesc, icon: Trophy, goal: 250, value: (s) => s.jobs },
  { id: "streak_4", name: "4-week streak", desc: streakDesc, icon: Flame, goal: 4, value: (s) => s.streak },
  { id: "streak_12", name: "12-week streak", desc: streakDesc, icon: Flame, goal: 12, value: (s) => s.streak },
  { id: "streak_26", name: "26-week streak", desc: streakDesc, icon: Flame, goal: 26, value: (s) => s.streak },
  { id: "five_star_run", name: "5-star run", desc: "10 five-star reviews in a row", icon: Star, goal: 10, value: (s) => s.progress.fiveStarRun },
  { id: "rock_solid", name: "Rock solid", desc: "25 jobs in a row with no cancellation by you", icon: ShieldCheck, goal: 25, value: (s) => s.progress.rockSolidRun },
  { id: "weekend_hero", name: "Weekend hero", desc: "10 jobs on Saturdays or Sundays", icon: CalendarDays, goal: 10, value: (s) => s.progress.weekend },
  { id: "turnover_pro", name: "Turnover pro", desc: "25 cleans of Airbnb / Booking properties", icon: Home, goal: 25, value: (s) => s.progress.turnover },
  { id: "regulars", name: "Regulars", desc: "5 different hosts book you again", icon: Repeat, goal: 5, value: (s) => s.progress.regulars },
  { id: "team_builder", name: "Team builder", desc: "A cleaner you invited completes their first good month", icon: Users, goal: 1, value: () => null },
];

export const badgeDef = (id: string) => BADGES.find((b) => b.id === id);

export const EMPTY_STATS: CleanerStats = {
  jobs: 0, rating: 0, reviews: 0, cancels: 0, cancelRate: 0, level: 1, levelSeen: 1, streak: 0, bestStreak: 0,
  progress: { fiveStarRun: 0, rockSolidRun: 0, weekend: 0, turnover: 0, regulars: 0 },
};

export interface CleanerStatsRow {
  jobs: number; rating: number | string; reviews: number; cancels: number; cancel_rate: number | string;
  level: number; level_seen: number; streak: number; best_streak: number; progress: Partial<CleanerProgress> | null;
}
export interface AchievementRow { badge: string; earned_at: string; seen_at: string | null }

const asLevel = (n: number): LevelNo => (Math.min(5, Math.max(1, Math.round(Number(n) || 1))) as LevelNo);

export function rowToStats(r: CleanerStatsRow): CleanerStats {
  const p = r.progress ?? {};
  return {
    jobs: Number(r.jobs) || 0,
    rating: Number(r.rating) || 0,
    reviews: Number(r.reviews) || 0,
    cancels: Number(r.cancels) || 0,
    cancelRate: Number(r.cancel_rate) || 0,
    level: asLevel(r.level),
    levelSeen: asLevel(r.level_seen),
    streak: Number(r.streak) || 0,
    bestStreak: Number(r.best_streak) || 0,
    progress: {
      fiveStarRun: Number(p.fiveStarRun) || 0,
      rockSolidRun: Number(p.rockSolidRun) || 0,
      weekend: Number(p.weekend) || 0,
      turnover: Number(p.turnover) || 0,
      regulars: Number(p.regulars) || 0,
    },
  };
}

export function rowToAchievement(r: AchievementRow): Achievement | null {
  if (!badgeDef(r.badge)) return null;
  return { badge: r.badge as BadgeId, earnedAt: new Date(r.earned_at).getTime(), seenAt: r.seen_at ? new Date(r.seen_at).getTime() : null };
}

export function nextLevelInfo(s: CleanerStats) {
  const next = s.level < 5 ? LEVELS[s.level] : null;
  if (!next) return { next: null, jobsLeft: 0, ratingOk: true, cancelOk: true, jobsPct: 100 };
  return {
    next,
    jobsLeft: Math.max(0, next.jobs - s.jobs),
    ratingOk: s.rating >= next.rating,
    cancelOk: next.maxCancelRate == null || s.cancelRate < next.maxCancelRate,
    jobsPct: Math.min(100, Math.round((s.jobs / next.jobs) * 100)),
  };
}

/** Badges not yet earned, closest to done first; Team builder (no count) last. */
export function badgeProgress(s: CleanerStats, earned: Set<string>) {
  return BADGES.filter((b) => !earned.has(b.id))
    .map((def) => {
      const v = def.value(s);
      return { def, value: v == null ? null : Math.min(v, def.goal), ratio: v == null ? -1 : Math.min(v, def.goal) / def.goal };
    })
    .sort((a, b) => b.ratio - a.ratio);
}
```

- [ ] **Step 2: Store import**

In `src/context/AppStore.tsx`, after line 10 (`import { makeReferralCode } from "../data/referral";`) add:
```ts
import { rowToAchievement, rowToStats, type Achievement, type AchievementRow, type BadgeId, type CleanerStats, type CleanerStatsRow } from "../data/levels";
```

- [ ] **Step 3: Interface fields**

Directly after `referees: Referee[];` (~line 508) add:
```ts
  cleanerStats: CleanerStats | null;
  achievements: Achievement[];
  markLevelSeen: () => void;
  markBadgesSeen: (badges?: BadgeId[]) => void;
  recapPush: boolean;
  setRecapPush: (on: boolean) => void;
```

- [ ] **Step 4: State**

Directly after `const [realReferees, setRealReferees] = useState<Referee[]>([]);` (~line 826) add:
```ts
  const [cleanerStats, setCleanerStats] = useState<CleanerStats | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [recapPush, setRecapPushState] = useState(true);
```

- [ ] **Step 5: Loader**

Directly **above** `async function hydrateProfile(` (~line 1238, above its comment block) add:
```ts
  async function loadEngagement(uid: string) {
    try {
      const [st, ach] = await Promise.all([
        supabase.from("cleaner_stats").select("*").eq("user_id", uid).maybeSingle(),
        supabase.from("achievements").select("badge, earned_at, seen_at").eq("user_id", uid).eq("side", "cleaner"),
      ]);
      setCleanerStats(st.data ? rowToStats(st.data as CleanerStatsRow) : null);
      setAchievements(((ach.data ?? []) as AchievementRow[]).map(rowToAchievement).filter((a): a is Achievement => !!a));
    } catch {
      setCleanerStats(null);
      setAchievements([]);
    }
  }
```

In `hydrateProfile`, inside `if (data) {`, directly after `setEmailVerified(!!(data as { email_verified?: boolean }).email_verified);` add:
```ts
        setRecapPushState((data as { recap_push?: boolean }).recap_push !== false);
```

Directly after the `my_referees` try/catch (`} catch { setRealReferees([]); }`, ~line 1271) add:
```ts
    await loadEngagement(uid);
```

- [ ] **Step 6: Realtime**

In the live channel, directly after `.on("postgres_changes", { event: "*", schema: "public", table: "reviews" }, bumpReviews)` add:
```ts
      .on("postgres_changes", { event: "*", schema: "public", table: "cleaner_stats", filter: `user_id=eq.${uid}` }, () => { loadEngagement(uid); })
      .on("postgres_changes", { event: "*", schema: "public", table: "achievements", filter: `user_id=eq.${uid}` }, () => { loadEngagement(uid); })
```

- [ ] **Step 7: Value object**

Directly after `referees: currentKey === DEMO_EMAIL ? demoReferees() : realReferees,` (~line 3192) add:
```ts
    cleanerStats: isRealUser ? cleanerStats : null,
    achievements: isRealUser ? achievements : [],
    markLevelSeen: () => {
      setCleanerStats((s) => (s ? { ...s, levelSeen: s.level } : s));
      if (isRealUser) supabase.rpc("mark_level_seen").then(() => {});
    },
    markBadgesSeen: (badges?: BadgeId[]) => {
      const now = Date.now();
      setAchievements((list) => list.map((a) => (!a.seenAt && (!badges || badges.includes(a.badge)) ? { ...a, seenAt: now } : a)));
      if (isRealUser) supabase.rpc("mark_badges_seen", { badges: badges ?? null }).then(() => {});
    },
```

Directly after the `setPromoPush` block (ends `writeProfile({ promoPush: on });\n    },`, ~line 3412) add:
```ts
    recapPush,
    setRecapPush: (on: boolean) => {
      setRecapPushState(on);
      if (isRealUser && currentKey) supabase.from("users").update({ recap_push: on }).eq("id", currentKey).then(() => {});
    },
```

- [ ] **Step 8: Build**

Run the build command. Expected: exits 0.

- [ ] **Step 9: Commit**

```bash
git add src/data/levels.ts src/context/AppStore.tsx
git commit -m "Engagement P3: level/badge definitions and store wiring"
git push
```

---

### Task 5: `LevelMark` + Achievements sheet + streak rules

**Files:**
- Create: `src/components/LevelMark.tsx`
- Create: `src/components/AchievementsSheet.tsx`
- Modify: `src/theme.css` (append at end)

- [ ] **Step 1: Write `src/components/LevelMark.tsx`**

```tsx
export function LevelMark({ level, size = 22 }: { level: number; size?: number }) {
  return (
    <span className={"lmark m" + level} style={{ width: size, height: size, fontSize: Math.round(size * 0.46) }} aria-hidden="true">
      <span className="lmark__no">{level}</span>
    </span>
  );
}
```

- [ ] **Step 2: Write `src/components/AchievementsSheet.tsx`**

```tsx
import { useState } from "react";
import { ChevronRight, Flame, Pause, RotateCcw, X } from "lucide-react";
import { useStore } from "../context/AppStore";
import { BADGES, EMPTY_STATS, badgeDef, badgeProgress } from "../data/levels";
import { t, LOCALE } from "../lib/i18n";
import { useSwipeDownClose } from "../lib/useSwipeDownClose";

export function StreakRulesSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal__backdrop center" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal srules" onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 12 }}>
          <b style={{ fontSize: 16 }}>{t("How the week streak works")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="srule">
          <span className="srule__ic up"><Flame size={16} /></span>
          <div><b>{t("At least 1 completed job, and you cancelled none")}</b><span>{t("+1 week")}</span></div>
        </div>
        <div className="srule">
          <span className="srule__ic hold"><Pause size={16} /></span>
          <div><b>{t("No jobs came in, or you were on time off")}</b><span>{t("Paused (stays the same, never lost)")}</span></div>
        </div>
        <div className="srule">
          <span className="srule__ic reset"><RotateCcw size={16} /></span>
          <div><b>{t("You cancelled a job or didn't show up")}</b><span>{t("Back to 0")}</span></div>
        </div>
      </div>
    </div>
  );
}

export default function AchievementsSheet({ onClose }: { onClose: () => void }) {
  const { cleanerStats, achievements } = useStore();
  const [rules, setRules] = useState(false);
  const sw = useSwipeDownClose(onClose);
  const s = cleanerStats ?? EMPTY_STATS;
  const earned = [...achievements].sort((a, b) => b.earnedAt - a.earnedAt);
  const next = badgeProgress(s, new Set(earned.map((a) => a.badge)));
  return (
    <div className="modal__backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal tall achsheet" onClick={(e) => e.stopPropagation()}
        ref={sw.ref} onTouchStart={sw.onTouchStart} onTouchMove={sw.onTouchMove} onTouchEnd={sw.onTouchEnd}>
        <div className="between">
          <b style={{ fontSize: 16 }}>{t("Achievements")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <div className="tiny muted" style={{ marginBottom: 14 }}>{t("{n} of {total} earned", { n: earned.length, total: BADGES.length })}</div>

        {earned.length > 0 && <>
          <div className="subhead">{t("Earned")}</div>
          <div className="bgrid">
            {earned.map((a) => {
              const d = badgeDef(a.badge)!;
              const Icon = d.icon;
              return (
                <div key={a.badge} className="bcell">
                  <span className="bmed"><Icon size={22} /></span>
                  <b>{t(d.name)}</b>
                  <span className="tiny muted">{new Date(a.earnedAt).toLocaleDateString(LOCALE, { month: "short", year: "numeric" })}</span>
                </div>
              );
            })}
          </div>
        </>}

        {next.length > 0 && <>
          <div className="subhead" style={{ marginTop: 16 }}>{t("Next up")}</div>
          <div className="bnext">
            {next.map(({ def, value }) => {
              const Icon = def.icon;
              return (
                <div key={def.id} className="bnrow">
                  <span className="bmed off"><Icon size={18} /></span>
                  <div className="bnrow__mid">
                    <b>{t(def.name)}</b>
                    <span className="tiny muted">{t(def.desc)}</span>
                    {value != null && <span className="bnrow__bar"><i style={{ width: Math.round((value / def.goal) * 100) + "%" }} /></span>}
                  </div>
                  {value != null && <span className="tiny muted bnrow__n">{t("{n} of {goal}", { n: value, goal: def.goal })}</span>}
                </div>
              );
            })}
          </div>
        </>}

        <button type="button" className="lvlink" onClick={() => setRules(true)}>
          <span>{t("How the week streak works")}</span><ChevronRight size={16} />
        </button>
      </div>
      {rules && <StreakRulesSheet onClose={() => setRules(false)} />}
    </div>
  );
}
```
Note: both sheets can render inside another sheet's backdrop (Levels opens Achievements, Achievements opens the rules), so each backdrop calls `stopPropagation()` before `onClose()`. A tap outside the top sheet closes only that sheet.

- [ ] **Step 3: Append the base CSS to the end of `src/theme.css`**

```css
/* ---------- engagement (cleaners): level mark, tags, achievements ---------- */
.lmark {
  position: relative; display: inline-grid; place-items: center; flex-shrink: 0; color: #fff; font-weight: 800; line-height: 1;
  clip-path: polygon(50% 0, 93% 25%, 93% 75%, 50% 100%, 7% 75%, 7% 25%);
  box-shadow: inset 0 -2px 0 rgba(0, 0, 0, .12);
}
.lmark::after { content: ""; position: absolute; inset: 0; background: linear-gradient(160deg, rgba(255,255,255,.38), transparent 46%); }
.lmark__no { position: relative; z-index: 1; text-shadow: 0 1px 1px rgba(0,0,0,.18); }
.lmark.m1 { background: linear-gradient(160deg, #7fd3cf, #3aa6a3); }
.lmark.m2 { background: linear-gradient(160deg, #3fb59a, #0e7c7b); }
.lmark.m3 { background: linear-gradient(160deg, #ffd978, #f0a92a); }
.lmark.m4 { background: linear-gradient(160deg, #f58a66, #c8492b); }
.lmark.m5 { background: linear-gradient(160deg, #33485a, #0f1b24); color: #f5c04a; }

.minibadge.l1 { background: var(--indigo-soft); color: var(--indigo-ink); }
.minibadge.l2 { background: #e2f4f2; color: #0e7c7b; }
.minibadge.l3 { background: #fbf0d3; color: #8a6210; }
.minibadge.l4 { background: #fbe6de; color: #b3432a; }
.minibadge.l5 { background: #1b2730; color: #f5c04a; }
:root[data-theme="dark"] .minibadge.l2 { background: #0f2e2e; color: #3cc0b8; }
:root[data-theme="dark"] .minibadge.l3 { background: #3a2f12; color: #ffd978; }
:root[data-theme="dark"] .minibadge.l4 { background: #3a1e17; color: #f58a66; }
:root[data-theme="dark"] .minibadge.l5 { background: #05090c; color: #f5c04a; }
.minibadge.l2::before, .minibadge.l3::before, .minibadge.l4::before, .minibadge.l5::before {
  content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; margin-right: 5px; vertical-align: 1px;
}

.lvlink {
  display: flex; align-items: center; justify-content: space-between; width: 100%; margin-top: 10px; padding: 13px 14px;
  border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--card); color: var(--text);
  font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; text-align: left;
}
.lvlink svg { color: var(--muted); }

.bgrid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.bcell { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; padding: 12px 6px; border-radius: var(--r-sm); background: var(--surface); }
.bcell b { font-size: 12.5px; line-height: 1.2; }
.bmed {
  display: grid; place-items: center; width: 46px; height: 46px; border-radius: 50%;
  background: linear-gradient(160deg, #ffd978, #f0a92a); color: #fff; box-shadow: 0 4px 12px rgba(240, 169, 42, .28);
}
.bmed.off { width: 38px; height: 38px; background: var(--surface); color: var(--muted); box-shadow: none; flex-shrink: 0; }
.bnext { display: flex; flex-direction: column; gap: 2px; }
.bnrow { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border); }
.bnrow:last-child { border-bottom: 0; }
.bnrow__mid { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.bnrow__mid b { font-size: 14px; }
.bnrow__bar, .lvbar { display: block; height: 5px; border-radius: 99px; background: var(--surface); overflow: hidden; margin-top: 4px; }
.bnrow__bar i, .lvbar i { display: block; height: 100%; border-radius: inherit; background: var(--muted); opacity: .55; transition: width .6s var(--ease-out); }
.lvbar i { background: var(--agent); opacity: 1; }
.bnrow__n { flex-shrink: 0; font-variant-numeric: tabular-nums; }

.srules .srule { display: flex; gap: 12px; align-items: flex-start; padding: 10px 0; }
.srule div { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
.srule div span { color: var(--muted); font-size: 13px; }
.srule__ic { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 10px; flex-shrink: 0; }
.srule__ic.up { background: var(--agent-soft); color: var(--agent); }
.srule__ic.hold { background: var(--surface); color: var(--muted); }
.srule__ic.reset { background: #fee2e2; color: var(--red); }
:root[data-theme="dark"] .srule__ic.reset { background: #3a1717; }
```

- [ ] **Step 4: Build**

Run the build command. Expected: exits 0. (The components are not mounted yet; the build only type-checks them.)

- [ ] **Step 5: Commit**

```bash
git add src/components/LevelMark.tsx src/components/AchievementsSheet.tsx src/theme.css
git commit -m "Engagement P3: level mark, achievements sheet, streak rules"
git push
```

---

### Task 6: Levels page + customer explainer (`src/components/LevelsSheet.tsx`)

**Files:**
- Create: `src/components/LevelsSheet.tsx`
- Modify: `src/theme.css` (append at end)

- [ ] **Step 1: Write `src/components/LevelsSheet.tsx`**

The path follows mockup H:
- Done levels show their requirement.
- The current level shows its perks with checks.
- The next level shows exact progress, plus its perks with checks.
- Locked levels show their perks with locks.
- Starter has no requirement, so its row shows its only perk as the line.
- When the next level is Royal, one extra progress row shows the cancellation rate, because Royal is the only level with that rule. It is the only string here that is not in the approved copy.

```tsx
import { useState } from "react";
import { Check, ChevronRight, Lock, X } from "lucide-react";
import { useStore } from "../context/AppStore";
import { BADGES, EMPTY_STATS, LEVELS, nextLevelInfo } from "../data/levels";
import { t } from "../lib/i18n";
import { useSwipeDownClose } from "../lib/useSwipeDownClose";
import { LevelMark } from "./LevelMark";
import AchievementsSheet, { StreakRulesSheet } from "./AchievementsSheet";

type RowState = "done" | "cur" | "next" | "lock";

export function LevelsSheet({ onClose }: { onClose: () => void }) {
  const { cleanerStats, achievements } = useStore();
  const [sub, setSub] = useState<"rules" | "badges" | null>(null);
  const sw = useSwipeDownClose(onClose);
  const s = cleanerStats ?? EMPTY_STATS;
  const nx = nextLevelInfo(s);
  return (
    <div className="modal__backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal tall lvsheet" onClick={(e) => e.stopPropagation()}
        ref={sw.ref} onTouchStart={sw.onTouchStart} onTouchMove={sw.onTouchMove} onTouchEnd={sw.onTouchEnd}>
        <div className="between">
          <b style={{ fontSize: 16 }}>{t("Levels")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <p className="tiny muted" style={{ margin: "2px 0 16px" }}>{t("Each level shows on your profile and moves you higher when hosts search.")}</p>

        <div className="lvpath">
          {LEVELS.map((l) => {
            const state: RowState = l.no < s.level ? "done" : l.no === s.level ? "cur" : l.no === s.level + 1 ? "next" : "lock";
            const perks = l.no > 1 && state !== "done" ? l.perks : [];
            return (
              <div key={l.no} className={"lvrow " + state}>
                <div className="lvrow__rail"><LevelMark level={l.no} size={34} /></div>
                <div className="lvrow__body">
                  <div className="lvrow__t">
                    <b>{t(l.name)}</b>
                    {state === "done" && <span className="lvchip done"><Check size={12} strokeWidth={3} />{t("Done")}</span>}
                    {state === "cur" && <span className="lvchip here">{t("You are here")}</span>}
                    <small>{state === "next" ? t("Next · Level {n}", { n: l.no }) : t("Level {n}", { n: l.no })}</small>
                  </div>
                  {state === "next" ? (
                    <div className="lvprog">
                      <div className="lvprog__l"><span>{t("Jobs")}</span><span>{s.jobs} / {l.jobs}</span></div>
                      <span className="lvbar"><i style={{ width: nx.jobsPct + "%" }} /></span>
                      <div className="lvprog__l">
                        <span>{t("Rating")}</span>
                        <span className={nx.ratingOk ? "ok" : ""}>
                          {s.rating.toFixed(1)}{nx.ratingOk && <Check size={13} strokeWidth={3} />}
                          <em>{t("(needs {n})", { n: l.rating.toFixed(1) })}</em>
                        </span>
                      </div>
                      {l.maxCancelRate != null && (
                        <div className="lvprog__l">
                          <span>{t("Cancellations")}</span>
                          <span className={nx.cancelOk ? "ok" : ""}>
                            {(s.cancelRate * 100).toFixed(1)}%{nx.cancelOk && <Check size={13} strokeWidth={3} />}
                            <em>{t("(needs under {n}%)", { n: Math.round(l.maxCancelRate * 100) })}</em>
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="lvrow__rq">{t(l.no === 1 ? l.perks[0] : l.req)}</div>
                  )}
                  {perks.length > 0 && (
                    <ul className="lvperks">
                      {perks.map((p) => (
                        <li key={p} className={state === "lock" ? "no" : ""}>
                          {state === "lock" ? <Lock size={13} /> : <Check size={13} strokeWidth={3} />}<span>{t(p)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <button type="button" className="lvlink" onClick={() => setSub("rules")}>
          <span>{t("How the week streak works")}</span><ChevronRight size={16} />
        </button>
        <button type="button" className="lvlink" onClick={() => setSub("badges")}>
          <span>{t("All badges · {n} of {total}", { n: achievements.length, total: BADGES.length })}</span><ChevronRight size={16} />
        </button>
      </div>
      {sub === "rules" && <StreakRulesSheet onClose={() => setSub(null)} />}
      {sub === "badges" && <AchievementsSheet onClose={() => setSub(null)} />}
    </div>
  );
}

const EXPLAIN: { cls: string; name: string; line: string }[] = [
  { cls: "new", name: "New", line: "Just joined Cinderella" },
  { cls: "l2", name: "Rising", line: "10+ jobs, rated 4.5+" },
  { cls: "l3", name: "Pro", line: "25+ jobs, rated 4.6+" },
  { cls: "l4", name: "Expert", line: "40+ jobs, rated 4.7+" },
  { cls: "l5", name: "Royal", line: "100+ jobs, rated 4.8+, almost never cancels" },
];

/** Customer-facing tag meanings. `level`/`name` highlight the cleaner being viewed. */
export function LevelExplainer({ level, name, onClose }: { level?: number; name?: string; onClose: () => void }) {
  const sw = useSwipeDownClose(onClose);
  return (
    <div className="modal__backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal lvexplain" onClick={(e) => e.stopPropagation()}
        ref={sw.ref} onTouchStart={sw.onTouchStart} onTouchMove={sw.onTouchMove} onTouchEnd={sw.onTouchEnd}>
        <b style={{ fontSize: 16 }}>{t("Cleaner levels")}</b>
        <p className="tiny muted" style={{ margin: "4px 0 10px" }}>{t("Earned only from completed jobs and real ratings on Cinderella. Nobody can buy a level.")}</p>
        {EXPLAIN.map((r, i) => (
          <div key={r.cls} className={"lvx" + (i + 1 === level ? " me" : "")}>
            <span className={"minibadge " + r.cls}>{t(r.name)}</span>
            <span className="lvx__d">{t(r.line)}</span>
            {i + 1 === level && name && <em>{name}</em>}
          </div>
        ))}
        <button className="btn" style={{ marginTop: 16 }} onClick={onClose}>{t("Got it")}</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Append the CSS to the end of `src/theme.css`**

```css
/* ---------- engagement (cleaners): levels path + customer explainer ---------- */
.lvpath { display: flex; flex-direction: column; margin-bottom: 6px; }
.lvrow { position: relative; display: flex; gap: 12px; padding-bottom: 14px; }
.lvrow__rail { position: relative; display: flex; justify-content: center; width: 34px; flex-shrink: 0; }
.lvrow:not(:last-child) .lvrow__rail::after {
  content: ""; position: absolute; top: 38px; bottom: -12px; left: 50%; width: 2px; margin-left: -1px;
  border-radius: 2px; background: var(--border);
}
.lvrow.done .lvrow__rail::after { background: var(--agent); opacity: .4; }
.lvrow.lock .lmark { filter: grayscale(.8); opacity: .5; }
.lvrow__body { flex: 1; min-width: 0; padding-top: 6px; }
.lvrow.cur .lvrow__body, .lvrow.next .lvrow__body {
  padding: 10px 12px; margin-top: -2px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--card);
}
.lvrow.cur .lvrow__body { border-color: var(--agent); box-shadow: 0 0 0 3px var(--agent-soft); }
.lvrow__t { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 15px; }
.lvrow__t small { margin-left: auto; font-size: 12px; font-weight: 700; color: var(--muted); }
.lvrow.lock .lvrow__t b { color: var(--muted); }
.lvchip { display: inline-flex; align-items: center; gap: 3px; padding: 2px 8px; border-radius: 99px; font-size: 11.5px; font-weight: 800; }
.lvchip.done { background: var(--surface); color: var(--muted); }
.lvchip.here { background: var(--agent); color: #fff; }
.lvrow__rq { margin-top: 3px; font-size: 13px; color: var(--muted); }
.lvprog { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
.lvprog__l { display: flex; justify-content: space-between; align-items: center; font-size: 13px; font-weight: 700; }
.lvprog__l > span:last-child { display: inline-flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; }
.lvprog__l .ok { color: var(--green); }
.lvprog__l em { font-style: normal; font-weight: 600; color: var(--muted); }
.lvprog .lvbar { margin: 0 0 6px; }
.lvperks { list-style: none; display: flex; flex-direction: column; gap: 5px; margin: 9px 0 0; padding: 0; }
.lvperks li { display: flex; align-items: flex-start; gap: 7px; font-size: 13px; line-height: 1.35; }
.lvperks li svg { flex-shrink: 0; margin-top: 2px; color: var(--green); }
.lvperks li.no, .lvperks li.no svg { color: var(--muted); }
.lvsheet .lvlink + .lvlink { margin-top: 8px; }

.lvx { display: flex; align-items: center; gap: 10px; padding: 11px 8px; margin: 0 -8px; border-radius: 10px; font-size: 14px; }
.lvx + .lvx { border-top: 1px solid var(--border); }
.lvx.me { background: var(--surface); border-top-color: transparent; }
.lvx.me + .lvx { border-top-color: transparent; }
.lvx .minibadge { flex-shrink: 0; min-width: 70px; text-align: center; }
.lvx__d { flex: 1; min-width: 0; }
.lvx em { font-style: normal; font-size: 12px; font-weight: 800; color: var(--muted); }
```

- [ ] **Step 3: Build**

Run the build command. Expected: exits 0.

- [ ] **Step 4: Commit**

```bash
git add src/components/LevelsSheet.tsx src/theme.css
git commit -m "Engagement P3: levels page and customer level explainer"
git push
```

---

### Task 7: Jobs header: level + streak chips, compact Instant booking

**Files:**
- Modify: `src/components/Mascot.tsx:1157-1166` (`PageHeader`)
- Modify: `src/screens/agent/Jobs.tsx` (imports 1-11; header 96; summary 105-117; remove the instantrow 119-136)
- Modify: `src/theme.css` (`.jobs__summary` at ~2837; remove `.instantrow*` at ~2842-2849; append new rules at the end)

`JobsLevelChips` lives inside `Jobs.tsx`, its only user. Putting it in `LevelMark.tsx` would create an import cycle, because `LevelsSheet` imports `LevelMark`.

- [ ] **Step 1: `PageHeader` accepts children under the title**

In `src/components/Mascot.tsx`, replace:
```tsx
export function PageHeader({ title, scene }: { title: ReactNode; scene: SceneKind }) {
  return (
    <div className="phead">
      <div className="phead__text">
        <h1 className="h1">{title}</h1>
      </div>
```
with:
```tsx
export function PageHeader({ title, scene, children }: { title: ReactNode; scene: SceneKind; children?: ReactNode }) {
  return (
    <div className="phead">
      <div className="phead__text">
        <h1 className="h1">{title}</h1>
        {children}
      </div>
```

- [ ] **Step 2: Jobs imports**

In `src/screens/agent/Jobs.tsx`:
- Replace `import { Check, Zap } from "lucide-react";` with `import { Check, Flame, Zap } from "lucide-react";`.
- After `import { t, tn, LOCALE } from "../../lib/i18n";` add:
```tsx
import { EMPTY_STATS, LEVELS, nextLevelInfo } from "../../data/levels";
import { LevelMark } from "../../components/LevelMark";
import { LevelsSheet } from "../../components/LevelsSheet";
import AchievementsSheet from "../../components/AchievementsSheet";
```

- [ ] **Step 3: Add `JobsLevelChips` and the tip key**

Directly above `export default function Jobs() {` add:
```tsx
const IB_TIP_KEY = "ib-tip-seen";

function JobsLevelChips() {
  const { cleanerStats } = useStore();
  const [open, setOpen] = useState<"levels" | "badges" | null>(null);
  const s = cleanerStats ?? EMPTY_STATS;
  const nx = nextLevelInfo(s);
  // Starts empty and fills on mount so the bar visibly grows.
  const [fill, setFill] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setFill(nx.jobsPct));
    return () => cancelAnimationFrame(id);
  }, [nx.jobsPct]);
  return (
    <>
      <div className="lvchips">
        <button type="button" className="lvc" onClick={() => setOpen("levels")}>
          <LevelMark level={s.level} size={20} />
          <span>{t(LEVELS[s.level - 1].name)}</span>
          {nx.next && <span className="lvc__bar"><i style={{ width: fill + "%" }} /></span>}
        </button>
        {s.streak > 0 && (
          <button type="button" className="lvc lvc--streak" onClick={() => setOpen("badges")} aria-label={t("Week streak: {n}", { n: s.streak })}>
            <Flame size={16} className="lvc__flame" /><span>{s.streak}</span>
          </button>
        )}
      </div>
      {open === "levels" && <LevelsSheet onClose={() => setOpen(null)} />}
      {open === "badges" && <AchievementsSheet onClose={() => setOpen(null)} />}
    </>
  );
}
```

- [ ] **Step 4: First-time Instant booking tip state**

In `Jobs()`, directly after `const instantOn = agentProfile.instantBook !== false;` add:
```tsx
  const [ibTip, setIbTip] = useState(() => {
    try { return localStorage.getItem(IB_TIP_KEY) !== "1"; } catch { return false; }
  });
  useEffect(() => {
    if (!ibTip) return;
    try { localStorage.setItem(IB_TIP_KEY, "1"); } catch { /* private mode */ }
    const id = setTimeout(() => setIbTip(false), 6000);
    return () => clearTimeout(id);
  }, [ibTip]);
```

- [ ] **Step 5: Header chips**

Replace `<PageHeader title={t("Jobs")} scene="jobs" />` with:
```tsx
      <PageHeader title={t("Jobs")} scene="jobs"><JobsLevelChips /></PageHeader>
```

- [ ] **Step 6: Instant booking on the summary line; remove the old card**

Inside `<div className="jobs__summary">`, directly after the `nCancelled` block (the `</>}` just before the closing `</div>`), add:
```tsx
        <span className="ibpill">
          <button type="button" className="ibpill__lbl" onClick={() => setIbTip((v) => !v)}>
            <Zap size={14} />{t("Instant booking")}
          </button>
          <button type="button" className="ibpill__sw" role="switch" aria-checked={instantOn} aria-label={t("Instant booking")}
            onClick={() => setAgentProfile({ ...agentProfile, instantBook: !instantOn })}>
            <span className={"switch sm" + (instantOn ? " on" : "")}><span className="switch__dot" /></span>
          </button>
        </span>
```
Directly after that `jobs__summary` div's closing `</div>`, add:
```tsx
      {ibTip && (
        <div className="ibtip" role="status" onClick={() => setIbTip(false)}>
          {instantOn ? t("Requests within your working hours are confirmed automatically.") : t("You review each request and have 1 hour to accept")}
        </div>
      )}
```
Delete the whole `<button type="button" className="instantrow" ...>...</button>` block (lines 119-136). The key `"Requests within your hours confirm automatically"` is now unused. Leave its Greek entry; it is harmless.

- [ ] **Step 7: CSS**

In `src/theme.css`:
- Add `flex-wrap: wrap; row-gap: 6px;` to `.jobs__summary`.
- Delete the four `.instantrow*` rules (`.instantrow`, `.instantrow__icon`, `.instantrow__txt`, `.instantrow__txt b`).
- Then `grep -rn instantrow src` must return nothing.

Append to the end:
```css
/* ---------- engagement (cleaners): Jobs header chips + compact Instant booking ---------- */
.lvchips { display: flex; gap: 6px; margin-top: 8px; }
.lvc {
  display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px 0 5px;
  border: 1px solid var(--border); border-radius: 99px; background: var(--card); color: var(--text);
  font: inherit; font-size: 13px; font-weight: 800; cursor: pointer;
  transition: transform .15s var(--ease-out);
}
.lvc:active { transform: scale(.96); }
.lvc--streak { gap: 4px; padding: 0 10px 0 8px; }
.lvc__flame { color: #e8603c; fill: rgba(232, 96, 60, .18); }
.lvc__bar { width: 30px; height: 4px; border-radius: 99px; background: var(--surface); overflow: hidden; }
.lvc__bar i { display: block; height: 100%; border-radius: inherit; background: var(--agent); transition: width .9s var(--ease-out); }

.ibpill { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
.ibpill__lbl {
  display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none;
  color: var(--text); font: inherit; font-size: 13px; font-weight: 700; cursor: pointer;
}
.ibpill__lbl svg { color: var(--agent); }
.ibpill__sw { display: inline-flex; padding: 0; border: 0; background: none; cursor: pointer; }
.ibtip {
  position: relative; max-width: 260px; margin: 8px 2px 0 auto; padding: 9px 12px; border-radius: 12px;
  background: var(--text); color: var(--bg); font-size: 13px; line-height: 1.4; cursor: pointer;
  animation: ibtip-in .25s var(--ease-out) both;
}
.ibtip::before {
  content: ""; position: absolute; top: -5px; right: 54px; width: 10px; height: 10px;
  border-radius: 2px; background: inherit; transform: rotate(45deg);
}
@keyframes ibtip-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .ibtip { animation: none; } .lvc__bar i { transition: none; } }
```

- [ ] **Step 8: Build**

Run the build command. Expected: exits 0.

- [ ] **Step 9: Visual check**

Start `npm run dev`, sign in as the E2E cleaner and open `/#/agent/jobs` at 390px wide. Check:
- The level chip and (if streak > 0) the flame chip sit under "Jobs".
- The summary line wraps cleanly with the switch on the right.
- The tip shows once, and not again after a reload.
- Tapping "Instant booking" toggles the tip, and the switch still saves.

Stop the dev server.

- [ ] **Step 10: Commit**

```bash
git add src/components/Mascot.tsx src/screens/agent/Jobs.tsx src/theme.css
git commit -m "Engagement P3: Jobs header level and streak chips, compact Instant booking"
git push
```

---

### Task 8: Earnings level card + Expert invite share

**Files:**
- Modify: `src/data/platform.ts` (`ReferralConfig` ~46-54; `PlatformConfig` ~81-82; `DEFAULT_CONFIG.booking` ~114-116)
- Modify: `src/lib/platformConfig.ts` (`Remote`, `apply`, the select, `r`)
- Modify: `src/data/referral.ts:57` (`rewardForMonth`)
- Modify: `src/screens/agent/Referrals.tsx` (imports 1-14; store line 62; rows 99-103; insert the card between the statgrid (ends 158) and the statements card (160); how-it-works lines 287 and 291; mount the sheets)
- Modify: `supabase/functions/statements/index.ts` (`referralBonuses`, the `if (myCode)` block ~145-152)
- Modify: `src/theme.css` (append at end)

- [ ] **Step 1: `CleanerPerks` in the platform config**

In `src/data/platform.ts`, directly after the `ReferralConfig` interface (its closing `}`), add:
```ts
// Level perks with money attached; admin-editable (platform_settings.rewards.cleanerPerks).
export interface CleanerPerks {
  expertReferrerShare: number; // referrer share for Expert (4) and Royal (5) cleaners
  royalCommissionCut: number;  // taken off the cleaner commission for Royal; applied server-side
}
```
In `PlatformConfig`, replace:
```ts
  referral: ReferralConfig;
  booking: BookingConfig;
}
```
with:
```ts
  referral: ReferralConfig;
  booking: BookingConfig;
  cleanerPerks: CleanerPerks;
}
```
In `DEFAULT_CONFIG`, replace:
```ts
  booking: {
    noticeHours: 2,
  },
};
```
with:
```ts
  booking: {
    noticeHours: 2,
  },
  cleanerPerks: { expertReferrerShare: 0.035, royalCommissionCut: 0.01 },
};
```

- [ ] **Step 2: Read `rewards` from `platform_settings`**

In `src/lib/platformConfig.ts`:

Replace the import line with:
```ts
import { DEFAULT_CONFIG, setConfig, type CleanerPerks, type FeePromo, type PlatformConfig } from "../data/platform";
```
Replace the `Remote` type with:
```ts
type Remote = Pick<PlatformConfig, "monetisationEnabled" | "commissionTiers" | "cleanerCommissionRate" | "proServiceFeeRate" | "propertyPriceEur" | "feePromos"> & { cleanerPerks?: Partial<CleanerPerks> };
```
In `apply`, directly after `feePromos: Array.isArray(r.feePromos) ? r.feePromos : [],` add:
```ts
    cleanerPerks: { ...DEFAULT_CONFIG.cleanerPerks, ...(r.cleanerPerks ?? {}) },
```
In `refreshPlatformConfig`, replace the select string
`"monetisation_enabled, commission_tiers, cleaner_commission_rate, pro_service_fee_rate, property_price_eur"`
with
`"monetisation_enabled, commission_tiers, cleaner_commission_rate, pro_service_fee_rate, property_price_eur, rewards"`.

In the `r` object, directly after `feePromos,` add:
```ts
    cleanerPerks: (data.rewards as { cleanerPerks?: Partial<CleanerPerks> } | null)?.cleanerPerks ?? undefined,
```

- [ ] **Step 3: Check that the app roles can read `platform_settings.rewards`**

If the new column is not readable, the whole settings select fails and the app silently keeps cached values. Run the live SQL recipe with:
```sql
select has_column_privilege('anon', 'platform_settings', 'rewards', 'SELECT') anon_sel,
       has_column_privilege('authenticated', 'platform_settings', 'rewards', 'SELECT') auth_sel
```
Expected: both true. If either is false:
- append `grant select (rewards) on platform_settings to anon, authenticated;` to `supabase/engagement.sql`;
- run that one line live;
- re-check;
- add `supabase/engagement.sql` to this task's commit.

- [ ] **Step 4: `rewardForMonth` takes the referrer share**

In `src/data/referral.ts`, replace:
```ts
export function rewardForMonth(perf: MonthlyPerf): ReferralReward {
```
with:
```ts
export function rewardForMonth(perf: MonthlyPerf, share = getConfig().referral.referrerShare): ReferralReward {
```
and replace:
```ts
    referrerReward: eligible ? +(perf.earnings * R.referrerShare).toFixed(2) : 0,
```
with:
```ts
    referrerReward: eligible ? +(perf.earnings * share).toFixed(2) : 0,
```
Run `grep -rn "rewardForMonth(" src`. Every other caller keeps one argument, so the default applies unchanged.

- [ ] **Step 5: Referrals imports, store and share**

In `src/screens/agent/Referrals.tsx`:

Add these imports after `import { reducedMotion } from "../../lib/feel";`:
```tsx
import { BADGES, EMPTY_STATS, LEVELS, badgeDef, badgeProgress, nextLevelInfo } from "../../data/levels";
import { LevelMark } from "../../components/LevelMark";
import { LevelsSheet } from "../../components/LevelsSheet";
import AchievementsSheet from "../../components/AchievementsSheet";
```

Replace `const { referralCode, referees, jobs, myUid } = useStore();` with:
```tsx
  const { referralCode, referees, jobs, myUid, cleanerStats } = useStore();
```

Directly after `const REFERRAL = getConfig().referral;` add:
```tsx
  // Expert (4) and Royal (5) earn a bigger invite bonus.
  const myShare = (cleanerStats?.level ?? 1) >= 4 ? getConfig().cleanerPerks.expertReferrerShare : REFERRAL.referrerShare;
  const [showLevels, setShowLevels] = useState(false);
  const [showBadges, setShowBadges] = useState(false);
```

In the `rows` map, replace `return { referee: r, perf, reward: rewardForMonth(perf) };` with:
```tsx
    return { referee: r, perf, reward: rewardForMonth(perf, myShare) };
```

- [ ] **Step 6: The `LevelCard` component**

Directly above `export default function Referrals() {` add the component below. It follows mockup B:
- A progress ring (r 26, stroke 5, in a 58 box) with the level mark inside. The ring fills from 0 each time the tab opens (`useCountUp`, already in this file).
- The level line, then the jobs line (hidden when no jobs are left), the rating line and, only when the next level is Royal and the rate is not met, the cancellations line.
- The next level's perks in one line (hidden for Rising, which has none). Royal has no next level, so its own perks show instead.
- "Achievements n/14" with "See all", then a strip of up to 5 badges: earned ones in colour, newest first, then the closest unearned ones in grey.
- Tapping the card opens the Levels sheet. "See all" opens the Achievements sheet and does not open Levels.

```tsx
const RING_R = 26;
const RING_C = 2 * Math.PI * RING_R;

function LevelCard({ active, onLevels, onBadges }: { active: boolean; onLevels: () => void; onBadges: () => void }) {
  const { cleanerStats, achievements } = useStore();
  const s = cleanerStats ?? EMPTY_STATS;
  const nx = nextLevelInfo(s);
  const ring = useCountUp(nx.jobsPct, active, 150, 900);
  const earned = [...achievements].sort((a, b) => b.earnedAt - a.earnedAt);
  const strip = [
    ...earned.map((a) => ({ id: a.badge, on: true })),
    ...badgeProgress(s, new Set(earned.map((a) => a.badge))).map((p) => ({ id: p.def.id, on: false })),
  ].slice(0, 5);
  const perks = nx.next ? nx.next.perks : LEVELS[4].perks;
  return (
    <div className="card lvcard" role="button" tabIndex={0} onClick={onLevels}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onLevels(); } }}>
      <div className="lvcard__top">
        <span className="lvring">
          <svg viewBox="0 0 58 58" width="58" height="58" aria-hidden="true">
            <circle className="lvring__track" cx="29" cy="29" r={RING_R} />
            <circle className="lvring__bar" cx="29" cy="29" r={RING_R}
              strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - ring / 100)} />
          </svg>
          <LevelMark level={s.level} size={30} />
        </span>
        <div className="lvcard__txt">
          <span className="lvcard__lbl">{t("Your level · {n} of 5", { n: s.level })}</span>
          <b className="lvcard__name">{t(LEVELS[s.level - 1].name)}</b>
          {nx.next && nx.jobsLeft > 0 && (
            <span className="lvcard__line">
              {tn(nx.jobsLeft, "{n} more job to reach {level}", "{n} more jobs to reach {level}", { level: t(nx.next.name) })}
            </span>
          )}
          {nx.next && (
            <span className={"lvcard__line" + (nx.ratingOk ? " ok" : "")}>
              {t("Rating {n}", { n: s.reviews ? s.rating.toFixed(1) : "–" })}
              {nx.ratingOk && <Check size={13} strokeWidth={3} />}
              <em>{t("({level} needs {n}+)", { level: t(nx.next.name), n: nx.next.rating.toFixed(1) })}</em>
            </span>
          )}
          {nx.next?.maxCancelRate != null && !nx.cancelOk && (
            <span className="lvcard__line">
              {t("Cancellations")} {(s.cancelRate * 100).toFixed(1)}%
              <em>{t("(needs under {n}%)", { n: Math.round(nx.next.maxCancelRate * 100) })}</em>
            </span>
          )}
        </div>
        <ChevronRight size={16} className="lvcard__chev" />
      </div>
      {perks.length > 0 && (
        <div className="lvcard__perks">
          {nx.next
            ? t("{level} unlocks: {perks}", { level: t(nx.next.name), perks: perks.map((p) => t(p)).join(" · ") })
            : perks.map((p) => t(p)).join(" · ")}
        </div>
      )}
      <div className="lvcard__ach">
        <span>{t("Achievements {n}/{total}", { n: earned.length, total: BADGES.length })}</span>
        <button type="button" className="lvcard__all" onClick={(e) => { e.stopPropagation(); onBadges(); }}>{t("See all")}</button>
      </div>
      <div className="lvcard__badges">
        {strip.map(({ id, on }) => {
          const d = badgeDef(id)!;
          const Icon = d.icon;
          return <span key={id} className={"bmed sm" + (on ? "" : " off")} title={t(d.name)}><Icon size={16} /></span>;
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 7: Mount the card and the sheets**

Directly after the statgrid's closing `</div>` (line 158) and before `{/* statements */}`, add:
```tsx
      <LevelCard active={active} onLevels={() => setShowLevels(true)} onBadges={() => setShowBadges(true)} />
```
Directly before `{/* statements modal */}`, add:
```tsx
      {showLevels && <LevelsSheet onClose={() => setShowLevels(false)} />}
      {showBadges && <AchievementsSheet onClose={() => setShowBadges(false)} />}
```

- [ ] **Step 8: How-it-works example uses the cleaner's own share**

Replace line 287:
```tsx
              <div className="between" style={{ marginTop: 6 }}><span className="muted tiny">{t("Your bonus ({pct}%)", { pct: (REFERRAL.referrerShare * 100).toFixed(1) })}</span><b style={{ color: "var(--green)" }}>€{(2000 * REFERRAL.referrerShare).toFixed(0)}</b></div>
```
with:
```tsx
              <div className="between" style={{ marginTop: 6 }}><span className="muted tiny">{t("Your bonus ({pct}%)", { pct: (myShare * 100).toFixed(1) })}</span><b style={{ color: "var(--green)" }}>€{(2000 * myShare).toFixed(0)}</b></div>
```
Replace lines 290-292 (the `tiny muted` div with "So on a €2,000 month you each get…") with:
```tsx
              <div className="tiny muted">
                {myShare === REFERRAL.refereeShare
                  ? t("So on a €2,000 month you each get €{amount}, for as long as they keep hitting the targets.", { amount: (2000 * myShare).toFixed(0) })
                  : t("So on a €2,000 month you get €{you} and they get €{them}, for as long as they keep hitting the targets.", { you: (2000 * myShare).toFixed(0), them: (2000 * REFERRAL.refereeShare).toFixed(0) })}
              </div>
```

- [ ] **Step 9: CSS (append to the end of `src/theme.css`)**

```css
/* ---------- engagement (cleaners): Earnings level card ---------- */
.lvcard { margin-top: 12px; padding: 14px; cursor: pointer; transition: transform .15s var(--ease-out); }
.lvcard:active { transform: scale(.99); }
.lvcard__top { display: flex; align-items: center; gap: 12px; }
.lvring { position: relative; display: grid; place-items: center; width: 58px; height: 58px; flex-shrink: 0; }
.lvring svg { position: absolute; inset: 0; transform: rotate(-90deg); }
.lvring__track, .lvring__bar { fill: none; stroke-width: 5; }
.lvring__track { stroke: var(--surface); }
.lvring__bar { stroke: #f0a92a; stroke-linecap: round; }
.lvcard__txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.lvcard__lbl { font-size: 12px; font-weight: 700; color: var(--muted); }
.lvcard__name { font-size: 18px; line-height: 1.15; }
.lvcard__line { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 13px; font-weight: 700; }
.lvcard__line.ok svg { color: var(--green); }
.lvcard__line em { font-style: normal; font-weight: 600; color: var(--muted); }
.lvcard__chev { flex-shrink: 0; color: var(--muted); }
.lvcard__perks { margin-top: 10px; padding: 9px 11px; border-radius: 10px; background: var(--surface); font-size: 12.5px; font-weight: 600; line-height: 1.4; }
.lvcard__ach { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; font-size: 13px; font-weight: 800; }
.lvcard__all { padding: 4px 0 4px 10px; border: 0; background: none; color: var(--agent); font: inherit; font-size: 13px; font-weight: 800; cursor: pointer; }
.lvcard__badges { display: flex; gap: 8px; margin-top: 8px; }
.bmed.sm { width: 34px; height: 34px; box-shadow: 0 3px 8px rgba(240, 169, 42, .24); }
.bmed.sm.off { width: 34px; height: 34px; box-shadow: none; }
```

- [ ] **Step 10: `statements` uses the level-based share**

In `supabase/functions/statements/index.ts`, inside `referralBonuses`, replace:
```ts
  if (myCode) {
    const { data } = await admin.from("users").select("id, name, account_no")
      .eq("referred_by_code", myCode).eq("is_agent", true);
    for (const r of data ?? []) {
      if (r.id === uid) continue;
      parts.push({ id: r.id, desc: `Referral: ${r.name || "member"} (Acc. ${r.account_no ?? "-"})`, share: REFERRAL.referrerShare });
    }
  }
```
with:
```ts
  if (myCode) {
    const [{ data }, { data: st }, { data: ps }] = await Promise.all([
      admin.from("users").select("id, name, account_no").eq("referred_by_code", myCode).eq("is_agent", true),
      admin.from("cleaner_stats").select("level").eq("user_id", uid).maybeSingle(),
      admin.from("platform_settings").select("rewards").eq("id", 1).maybeSingle(),
    ]);
    // Expert (4) and Royal (5) get platform_settings.rewards.cleanerPerks.expertReferrerShare.
    const expert = Number((ps?.rewards as { cleanerPerks?: { expertReferrerShare?: number } } | null)?.cleanerPerks?.expertReferrerShare);
    const myShare = Number(st?.level ?? 1) >= 4 && Number.isFinite(expert) ? expert : REFERRAL.referrerShare;
    for (const r of data ?? []) {
      if (r.id === uid) continue;
      parts.push({ id: r.id, desc: `Referral: ${r.name || "member"} (Acc. ${r.account_no ?? "-"})`, share: myShare });
    }
  }
```
Note: the share uses the cleaner's level today, also for past months on a re-downloaded statement. Money is not paid in-app yet (monetisation off), so this matches what the Earnings tab shows.

- [ ] **Step 11: Build**

Run the build command. Expected: exits 0.

- [ ] **Step 12: Deploy `statements`**

First read its current `verify_jwt`:
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
curl -s --ssl-no-revoke https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions \
  -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" \
 | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const f=JSON.parse(s).find(x=>x.slug==='statements');console.log(f&&f.verify_jwt)})"
```
Then deploy, keeping that value (shown here as `VJ`):
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp/supabase/functions
VJ=true   # set to the value printed above
curl -s --ssl-no-revoke -X POST "https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions/deploy?slug=statements" \
  -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" \
  -F "metadata={\"entrypoint_path\":\"statements/index.ts\",\"name\":\"statements\",\"verify_jwt\":$VJ}" \
  -F "file=@statements/index.ts;filename=statements/index.ts" \
  -F "file=@_shared/http.ts;filename=_shared/http.ts"
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
```
Expected: JSON with `"slug":"statements"` and a bumped `version`.

- [ ] **Step 13: Visual check**

Run `npm run dev`, sign in as the E2E cleaner and open `/#/agent/referrals` at 390px wide. Check:
- The level card sits between the stats and "Earnings statements", and the ring fills on open.
- Tapping the card opens Levels; "See all" opens Achievements only.
- Switching to another tab and back refills the ring.

Stop the dev server. Run `npx playwright test e2e/feel.spec.ts` with the E2E command prefix. Expected: 4 passed (the Earnings count-up tests still pass).

- [ ] **Step 14: Commit**

```bash
git add src/data/platform.ts src/lib/platformConfig.ts src/data/referral.ts src/screens/agent/Referrals.tsx supabase/functions/statements/index.ts src/theme.css
git commit -m "Engagement P3: Earnings level card, Expert invite share"
git push
```

---

### Task 9: Level-up overlay + badge toast

**Files:**
- Create: `src/components/LevelUpOverlay.tsx`
- Create: `src/components/BadgeToast.tsx`
- Modify: `src/lib/feel.ts:2` (`Moment`) and `TABLE`
- Modify: `src/App.tsx` (imports near line 101; mount after `<TabBar />` ~line 530)
- Modify: `src/theme.css` (append at end)

Behaviour (spec D):
- **Overlay.** Shows when `cleanerStats.level > levelSeen`, and only on `/agent/jobs` or `/agent/referrals`, so it never interrupts a job, chat or checkout. It also waits while the "You're live" modal or the re-consent gate is up.
  - Content: the jumping mascot with rings and confetti, the new level mark popping in, then the copy.
  - "Keep going" calls `markLevelSeen()`. One haptic + chime through `feel("levelup")`.
- **Toast.** Shows unseen badges one at a time, oldest first, 3 seconds each.
  - It waits while the overlay is due, on `/agent/job/…` and `/confirmed/…`, and while any `.chatview` or `.modal__backdrop` is in the DOM. It re-checks every second while something is queued.
  - When its 3 seconds end, it calls `markBadgesSeen([badge])`. A tap marks it seen and opens the Achievements sheet.
- Both portal into `.phone`, like the confetti in `Confirmed.tsx`.

- [ ] **Step 1: New feel moment**

In `src/lib/feel.ts`, replace:
```ts
export type Moment = "booked" | "sparkling" | "star" | "accepted" | "done" | "refreshed";
```
with:
```ts
export type Moment = "booked" | "sparkling" | "star" | "accepted" | "done" | "refreshed" | "levelup";
```
and in `TABLE`, directly after `refreshed: { buzz: "tick", chime: false },` add:
```ts
  levelup:   { buzz: "buzz", chime: true },
```

- [ ] **Step 2: Write `src/components/LevelUpOverlay.tsx`**

The confetti constants are the same as in `Confirmed.tsx` (brand colours, fixed per index). They are copied rather than shared because `Confirmed.tsx` stays untouched in this phase.

```tsx
import { useEffect, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { Check } from "lucide-react";
import { useStore } from "../context/AppStore";
import { LEVELS } from "../data/levels";
import { t } from "../lib/i18n";
import { feel, reducedMotion } from "../lib/feel";
import Mascot from "./Mascot";
import { LevelMark } from "./LevelMark";

const BRAND = ["#0e7c7b", "#ffc94d", "#e8603c"];
const FALL = Array.from({ length: 42 }, (_, i) => {
  const r = (n: number) => (((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1) + 1) % 1;
  return {
    left: `${(r(1) * 100).toFixed(1)}%`,
    background: BRAND[i % 3],
    "--drift": `${Math.round((r(2) - 0.5) * 120)}px`,
    "--spin": `${Math.round(360 + r(3) * 540) * (i % 2 ? 1 : -1)}deg`,
    animationDuration: `${(1.5 + r(4) * 0.7).toFixed(2)}s`,
    animationDelay: `${Math.round(r(5) * 350)}ms`,
  } as CSSProperties;
});

const LEVEL_UP_PATHS = ["/agent/jobs", "/agent/referrals"];

export default function LevelUpOverlay() {
  const { cleanerStats: s, markLevelSeen, userName } = useStore();
  const { pathname } = useLocation();
  const show = !!s && s.level > s.levelSeen && LEVEL_UP_PATHS.includes(pathname);
  const level = s?.level ?? 1;
  useEffect(() => { if (show) feel("levelup"); }, [show, level]);
  if (!show || !s) return null;

  const still = reducedMotion();
  const lv = LEVELS[s.level - 1];
  const next = s.level < 5 ? LEVELS[s.level] : null;
  const host = document.querySelector(".phone") ?? document.body;
  return createPortal(
    <div className={"lvup" + (still ? " lvup--still" : "")} role="dialog" aria-modal="true" aria-label={t("Level up!")}>
      {!still && (
        <div className="confetti" aria-hidden="true">
          {FALL.map((st, i) => <span key={i} className={"confetti__bit" + (i % 4 === 0 ? " confetti__bit--dot" : "")} style={st} />)}
        </div>
      )}
      <div className="lvup__stage">
        <span className="lvup__rays" aria-hidden="true" />
        <div className={"celebrate" + (still ? " celebrate--still" : "")}>
          {!still && <><span className="celebrate__ring" /><span className="celebrate__ring celebrate__ring--2" /></>}
          <span className="celebrate__shadow" />
          <span className="celebrate__fly"><Mascot mood="jump" size={110} shadow={false} className="celebrate__msc" /></span>
        </div>
        <span className="lvup__mark"><LevelMark level={s.level} size={52} /></span>
      </div>
      <div className="lvup__kick">{t("Level up!")}</div>
      <h2 className="lvup__title">{t(lv.youre)}</h2>
      <p className="lvup__sub">
        {t("{jobs} jobs · {rating} rating · well done, {name}", { jobs: s.jobs, rating: s.rating.toFixed(1), name: userName.split(" ")[0] })}
      </p>
      {lv.perks.length > 0 && (
        <ul className="lvup__perks">
          {lv.perks.map((p) => <li key={p}><Check size={15} strokeWidth={3} /><span>{t(p)}</span></li>)}
        </ul>
      )}
      {next && (
        <p className="lvup__next">{t("Next: {level} at {jobs} jobs and {rating}+", { level: t(next.name), jobs: next.jobs, rating: next.rating.toFixed(1) })}</p>
      )}
      <button type="button" className="btn lvup__btn" onClick={markLevelSeen}>{t("Keep going")}</button>
    </div>,
    host,
  );
}
```

- [ ] **Step 3: Write `src/components/BadgeToast.tsx`**

```tsx
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { useStore } from "../context/AppStore";
import { badgeDef, type BadgeId } from "../data/levels";
import { t } from "../lib/i18n";
import AchievementsSheet from "./AchievementsSheet";

const SHOW_MS = 3000;

export default function BadgeToast() {
  const { cleanerStats, achievements, markBadgesSeen } = useStore();
  const { pathname } = useLocation();
  const [cur, setCur] = useState<BadgeId | null>(null);
  const [sheet, setSheet] = useState(false);
  const [tick, setTick] = useState(0);

  const head = achievements.filter((a) => !a.seenAt).sort((a, b) => a.earnedAt - b.earnedAt)[0]?.badge ?? null;
  const levelUpDue = !!cleanerStats && cleanerStats.level > cleanerStats.levelSeen;
  const quietPath = pathname.startsWith("/agent/job/") || pathname.startsWith("/confirmed");

  // Sheets and chats are DOM-only state here, so re-check once a second while a badge waits.
  useEffect(() => {
    if (!head || cur || sheet) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [head, cur, sheet]);

  useEffect(() => {
    if (!head || cur || sheet || levelUpDue || quietPath) return;
    if (document.querySelector(".chatview, .modal__backdrop")) return;
    setCur(head);
  }, [head, cur, sheet, levelUpDue, quietPath, tick]);

  useEffect(() => {
    if (!cur) return;
    const id = setTimeout(() => { markBadgesSeen([cur]); setCur(null); }, SHOW_MS);
    return () => clearTimeout(id);
  }, [cur]);

  const host = document.querySelector(".phone") ?? document.body;
  const d = cur ? badgeDef(cur) : undefined;
  const Icon = d?.icon;
  return createPortal(
    <>
      {d && Icon && (
        <button key={cur} type="button" className="btoast" role="status"
          onClick={() => { markBadgesSeen([cur!]); setCur(null); setSheet(true); }}>
          <span className="bmed sm"><Icon size={16} /></span>
          <span className="btoast__txt">
            <span className="btoast__kick">{t("New badge")}</span>
            <b>{t(d.name)}</b>
            <span className="btoast__desc">{t(d.desc)}</span>
          </span>
        </button>
      )}
      {sheet && <AchievementsSheet onClose={() => setSheet(false)} />}
    </>,
    host,
  );
}
```

- [ ] **Step 4: Mount for the cleaner role**

In `src/App.tsx`, directly after `import Referrals from "./screens/agent/Referrals";` add:
```tsx
import LevelUpOverlay from "./components/LevelUpOverlay";
import BadgeToast from "./components/BadgeToast";
```
Directly after `<TabBar />` (~line 530) add:
```tsx
      {role === "agent" && !agentLivePending && !reconsent && <><LevelUpOverlay /><BadgeToast /></>}
```
`reconsent` is the existing Shell variable (declared ~line 403) that the `ConsentGate` just below already uses.

- [ ] **Step 5: CSS (append to the end of `src/theme.css`)**

```css
/* ---------- engagement (cleaners): level-up overlay + badge toast ---------- */
.lvup {
  position: absolute; inset: 0; z-index: 120; overflow: hidden;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  padding: 32px 28px calc(28px + env(safe-area-inset-bottom)); text-align: center;
  background: radial-gradient(120% 70% at 50% 28%, #15908e 0%, #0e7c7b 38%, #084f4f 100%); color: #fff;
  animation: lvup-bg .35s var(--ease-out) both;
}
.lvup .confetti { z-index: 3; }
.lvup__stage { position: relative; display: grid; place-items: center; width: 220px; height: 170px; margin-bottom: 6px; }
.lvup__rays {
  position: absolute; inset: -60px; border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, rgba(255, 255, 255, .12) 0 9deg, transparent 9deg 30deg);
  -webkit-mask: radial-gradient(circle, #000 18%, transparent 68%); mask: radial-gradient(circle, #000 18%, transparent 68%);
  animation: lvup-spin 26s linear infinite;
}
.lvup .celebrate { z-index: 1; }
.lvup .celebrate__shadow { background: rgba(0, 0, 0, .22); }
.lvup__mark {
  position: absolute; z-index: 2; right: 46px; bottom: 18px;
  filter: drop-shadow(0 6px 14px rgba(0, 0, 0, .28));
  animation: lvup-pop .6s var(--ease-spring) .55s both;
}
.lvup__kick { font-size: 13px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: #ffd978; }
.lvup__title { margin: 0; font-size: 28px; line-height: 1.15; font-weight: 800; }
.lvup__sub { margin: 2px 0 0; font-size: 14px; color: rgba(255, 255, 255, .82); }
.lvup__perks {
  list-style: none; display: flex; flex-direction: column; gap: 8px; width: 100%; max-width: 300px;
  margin: 16px 0 0; padding: 14px 16px; border-radius: 16px; background: rgba(255, 255, 255, .1); text-align: left;
}
.lvup__perks li { display: flex; align-items: flex-start; gap: 9px; font-size: 14px; font-weight: 600; line-height: 1.35; }
.lvup__perks li svg { flex-shrink: 0; margin-top: 2px; color: #ffd978; }
.lvup__next { margin: 12px 0 0; font-size: 13px; color: rgba(255, 255, 255, .7); }
.lvup__btn { width: 100%; max-width: 300px; margin-top: 22px; background: #fff; color: #0b5f5e; }
.lvup > .lvup__kick, .lvup > .lvup__title, .lvup > .lvup__sub, .lvup > .lvup__perks, .lvup > .lvup__next, .lvup > .lvup__btn {
  animation: lvup-up .5s var(--ease-out) both;
}
.lvup > .lvup__kick { animation-delay: .35s; }
.lvup > .lvup__title { animation-delay: .45s; }
.lvup > .lvup__sub { animation-delay: .55s; }
.lvup > .lvup__perks { animation-delay: .7s; }
.lvup > .lvup__next { animation-delay: .8s; }
.lvup > .lvup__btn { animation-delay: .9s; }
@keyframes lvup-bg { from { opacity: 0; } to { opacity: 1; } }
@keyframes lvup-spin { to { transform: rotate(360deg); } }
@keyframes lvup-pop { from { opacity: 0; transform: scale(.3) rotate(-20deg); } to { opacity: 1; transform: none; } }
@keyframes lvup-up { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }

.btoast {
  position: absolute; z-index: 90; left: 16px; right: 16px; top: calc(14px + env(safe-area-inset-top));
  display: flex; align-items: center; gap: 12px; padding: 11px 14px;
  border: 1px solid var(--border); border-radius: 16px; background: var(--card); color: var(--text);
  box-shadow: 0 10px 30px rgba(0, 0, 0, .16); font: inherit; text-align: left; cursor: pointer;
  animation: btoast 3s var(--ease-out) both;
}
.btoast .bmed { flex-shrink: 0; }
.btoast__txt { display: flex; flex-direction: column; min-width: 0; }
.btoast__kick { font-size: 11.5px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: var(--agent); }
.btoast__txt b { font-size: 14.5px; }
.btoast__desc { font-size: 12.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@keyframes btoast {
  0% { opacity: 0; transform: translateY(-16px) scale(.97); }
  9%, 88% { opacity: 1; transform: none; }
  100% { opacity: 0; transform: translateY(-10px); }
}

@media (prefers-reduced-motion: reduce) {
  .lvup, .lvup__rays, .lvup__mark, .lvup > * { animation: none !important; }
  .btoast { animation: none; }
}
```

- [ ] **Step 6: Build**

Run the build command. Expected: exits 0.

- [ ] **Step 7: Visual check (no data changes on real users)**

Use the E2E cleaner only. With the live SQL recipe, set its seen level one below its level, and leave one badge unseen:
```sql
update cleaner_stats set level_seen = greatest(level - 1, 1) where user_id = '3a64d36e-ecb6-4179-b9f6-f741f5cc30e0' returning level, level_seen
```
If it returns `level = 1`, `level_seen` cannot go lower: skip the overlay checks below and say so in the task report. Then:
```sql
update achievements set seen_at = null where user_id = '3a64d36e-ecb6-4179-b9f6-f741f5cc30e0' and badge = (select badge from achievements where user_id = '3a64d36e-ecb6-4179-b9f6-f741f5cc30e0' order by earned_at desc limit 1) returning badge
```
Run `npm run dev`, sign in as the E2E cleaner at 390px wide. Check:
- On Jobs the overlay shows once, with confetti and the mark popping in. "Keep going" closes it, and a reload does not show it again.
- After the overlay, the badge toast slides in for about 3 seconds and does not come back after a reload.
- Opening a job before the toast shows holds the toast until you return to the tab bar screens.
- With "Reduce motion" emulated in devtools, the overlay shows with no confetti and no motion.

Stop the dev server. Both rows end up seen again through the app's own RPCs, so no clean-up SQL is needed. If a check was interrupted, re-run `select level, level_seen from cleaner_stats where user_id = '3a64d36e-ecb6-4179-b9f6-f741f5cc30e0'` and set `level_seen = level` if they differ.

- [ ] **Step 8: Commit**

```bash
git add src/components/LevelUpOverlay.tsx src/components/BadgeToast.tsx src/lib/feel.ts src/App.tsx src/theme.css
git commit -m "Engagement P3: level-up overlay and badge toast"
git push
```

---

### Task 10: Customer side: level tag, search boost, 2-tile summary, explainer

**Files:**
- Modify: `e2e/guest.spec.ts:172` (allowed columns)
- Modify: `src/data/cleaners.ts` (imports 1-5; `PublicAgentRow` 8-18; the cleaner object ~45-73; `cleanerBadges` ~541-550)
- Modify: `src/screens/customer/CleanerList.tsx` (`score` ~156-167; summary tiles ~219-231)
- Modify (only if approved, Open decision 7): `src/screens/customer/CleanerDetail.tsx` (imports 1-16; state ~51; rating line ~391-405; badgerow ~413-415)

Spec E/F:
- One tag per cleaner, where "New" is today. The level tag replaces "Top rated" and "100+ jobs".
- Starter keeps today's "New" rule (no completed jobs and under 5 reviews); otherwise a Starter has no tag.
- Recommended sort only: `+0.1 × (level − 1)` star-equivalents.
- The list summary has two tiles: average €/h and average rating.

- [ ] **Step 1: Allow `level` in the guest view check**

Task 2 appended `level` to `guest_agents`, and the guest app selects `*`, so `e2e/guest.spec.ts` now sees an extra key. In `e2e/guest.spec.ts`, replace:
```ts
  const allowed = ["id", "name", "agent_profile", "customer_rating", "customer_reviews_count", "company_name", "company_logo"];
```
with:
```ts
  const allowed = ["id", "name", "agent_profile", "customer_rating", "customer_reviews_count", "company_name", "company_logo", "level"];
```

- [ ] **Step 2: `level` on the row and the cleaner**

In `src/data/cleaners.ts`:

After `import { t } from "../lib/i18n";` add:
```ts
import { LEVELS } from "./levels";
```
In `PublicAgentRow`, directly after `company_logo?: string | null;` add:
```ts
  level?: number | null;
```
Replace:
```ts
  const cleaner: Cleaner & { instantBook?: boolean } = {
```
with:
```ts
  const cleaner: Cleaner & { instantBook?: boolean; level?: number } = {
```
and directly after `instantBook: p.instantBook !== false,` add:
```ts
    level: Math.min(5, Math.max(1, Number(r.level) || 1)),
```
Run `grep -n "Cleaner & { instantBook" src/data/cleaners.ts`. If the function's declared return type is also `Cleaner & { instantBook?: boolean }`, widen it the same way.

- [ ] **Step 3: `cleanerBadges` returns the one level tag**

Replace the whole `cleanerBadges` function with:
```ts
// One customer-facing tag per cleaner: the level (2-5), or "New" for a Starter with no track record.
export function cleanerBadges(c: Cleaner & { level?: number }): { label: string; cls: string }[] {
  const lvl = Math.min(5, Math.max(1, c.level ?? 1));
  if (lvl >= 2) return [{ label: LEVELS[lvl - 1].name, cls: "l" + lvl }];
  if (c.jobsDone === 0 && c.reviewsCount < 5) return [{ label: "New", cls: "new" }];
  return [];
}
```
If `getConfig` or `t` in `cleaners.ts` are now unused, TS reports it; remove only the unused import. (Both are used elsewhere in the file today.)

Callers stay unchanged: `CleanerList.tsx:401` takes `[0]`, `CleanerDetail.tsx` maps the list, `DispatchCleanerPicker.tsx:123` maps the list. The labels `"Rising"`, `"Pro"`, `"Expert"`, `"Royal"` go through `t()` at those call sites.

- [ ] **Step 4: Recommended sort boost**

In `src/screens/customer/CleanerList.tsx`, inside `score`, replace:
```ts
      const r = clamp01((bayes - 3) / 2);
```
with:
```ts
      // Level boost: 0.1 star per level above Starter (r spans 2 stars, 3 to 5).
      const lvl = (c as Cleaner & { level?: number }).level ?? 1;
      const r = clamp01((bayes - 3) / 2) + (0.1 * (lvl - 1)) / 2;
```
The boost sits outside the clamp so a Royal with a 5.0 rating still ranks above a Starter with a 5.0 rating. Only `score` changes; the other sorts don't use it.

- [ ] **Step 5: Summary down to two tiles**

In the `clsum__stats` block, replace:
```tsx
              {mixed ? (
                <>
                  <Stat label={t("Weekday avg")} value={<>€{fmt(stats.avg)}<small>{t("/hr")}</small></>} />
                  <Stat label={t("Weekend avg")} value={<>€{fmt(wkendStats.avg)}<small>{t("/hr")}</small></>} />
                </>
              ) : (
                <>
                  <Stat label={t("Avg rate")} value={<>€{fmt(stats.avg)}<small>{t("/hr")}</small></>} />
                  {slot && <Stat label={tn(duration, "Avg for {n} hour", "Avg for {n} hours")} value={<>€{fmt(stats.avg * duration)}</>} />}
                </>
              )}
```
with:
```tsx
              <Stat label={t("Avg rate")} value={mixed
                ? <>€{fmt(stats.avg)}–{fmt(wkendStats.avg)}<small>{t("/hr")}</small></>
                : <>€{fmt(stats.avg)}<small>{t("/hr")}</small></>} />
```
A weekday + weekend booking still shows both averages, as a range in the one tile. If TS then reports `duration` or `slot` unused, check with `grep -n "duration\|slot" src/screens/customer/CleanerList.tsx` and remove only a declaration that has no other use.

- [ ] **Step 6: Ask before touching `CleanerDetail.tsx`**

`src/screens/customer/CleanerDetail.tsx` is on the never-stage list. Ask the user (Open decision 7):

> "Task 10 needs a small edit in CleanerDetail.tsx: move the level tag onto the rating line and make it open the level explainer. The file is on the never-stage list. OK to edit and commit only these lines?"

- If **no**: skip Step 7. The profile's badgerow already shows the level tag through `cleanerBadges`.
- If **yes**: first run `git status --short src/screens/customer/CleanerDetail.tsx`.
  - If it prints nothing (no other local work in the file; true on 2026-12-28), do Step 7 and stage the file by name.
  - If it prints `M`, stop and ask the user how to commit. Do not use interactive staging (`git add -p`).

- [ ] **Step 7 (only if approved): Tag on the rating line opens the explainer**

In `src/screens/customer/CleanerDetail.tsx`, after `import { t, tn, LOCALE, fmtDate } from "../../lib/i18n";` add:
```tsx
import { LevelExplainer } from "../../components/LevelsSheet";
```
Directly after `const [showReviews, setShowReviews] = useState(false);` add:
```tsx
  const [showLevels, setShowLevels] = useState(false);
```
Inside the rating row (`<div className="row" style={{ gap: 8, marginTop: 4, flexWrap: "wrap" }}>`), directly before its closing `</div>` (after the `cleaner.jobsDone > 0` block), add:
```tsx
            {cleanerBadges(cleaner).slice(0, 1).map((b) => (
              <button key={b.label} type="button" className={"minibadge lvtag " + b.cls} onClick={() => setShowLevels(true)}>{t(b.label)}</button>
            ))}
```
Delete the badgerow:
```tsx
          <div className="badgerow" style={{ marginTop: 6 }}>
            {cleanerBadges(cleaner).map((b) => <span key={b.label} className={"minibadge " + b.cls}>{t(b.label)}</span>)}
          </div>
```
Directly after the `showReviews` sheet's render block (search `{showReviews &&`), add:
```tsx
      {showLevels && createPortal(
        <LevelExplainer level={(cleaner as { level?: number }).level ?? 1} name={cleaner.name.split(" ")[0]} onClose={() => setShowLevels(false)} />,
        document.querySelector(".phone") ?? document.body,
      )}
```
Append to the end of `src/theme.css`:
```css
.minibadge.lvtag { border: 0; font: inherit; font-size: inherit; font-weight: inherit; cursor: pointer; }
```
Check the existing `.minibadge` rule (theme.css ~2057) first and copy its `font-size`/`font-weight` values into this rule instead of `inherit` if a plain `<button>` renders the tag differently from the `<span>`.

- [ ] **Step 8: Build**

Run the build command. Expected: exits 0.

- [ ] **Step 9: Live check of the guest view**

Run the guest spec with the E2E command prefix: `npx playwright test e2e/guest.spec.ts`. Expected: all pass.

- [ ] **Step 10: Visual check**

Run `npm run dev` and, as the E2E customer at 390px wide, open the cleaner list. Check:
- Each card has at most one tag, in the level colour (Rising teal, Pro gold, Expert coral, Royal dark), or "New".
- The summary shows two tiles.
- If Step 7 was done: the profile shows the tag on the rating line, and tapping it opens "Cleaner levels" with that cleaner's row highlighted.

Stop the dev server.

- [ ] **Step 11: Commit**

```bash
git add e2e/guest.spec.ts src/data/cleaners.ts src/screens/customer/CleanerList.tsx
# only if Step 7 was approved and done:
#   git add src/theme.css src/screens/customer/CleanerDetail.tsx
git commit -m "Engagement P3: customer level tag, Recommended boost, 2-tile summary"
git push
```

---

### Task 11: Account: "How levels work" + "Sunday recap" switch

**Files:**
- Modify: `src/screens/customer/Account.tsx` (lucide import line 3; store destructure ~179; state ~267; Notifications modal "Offers and promotions" row ~1327-1336; Settings `extraRows` "Deactivate cleaner mode" row ~1383; modals `{showOff && (` ~1451)

Both rows show only for cleaners (`agentActivated`).
- **"Sunday recap"** goes in the Notifications sheet, next to the other push switches. It is push-only, so its Email column is an empty cell. Like the other push switches, it is disabled while push is off on the device.
- **"How levels work"** goes in the Settings sheet and opens the Levels page (H).

- [ ] **Step 1: Imports, store and state**

In the lucide import on line 3, add `Award` as the first name: `import { Award, Bell, Building2, ...`.

After `import SettingsSheet from "../../components/SettingsSheet";` add:
```tsx
import { LevelsSheet } from "../../components/LevelsSheet";
```
In the store destructure, replace `promoPush, setPromoPush,` with:
```tsx
promoPush, setPromoPush, recapPush, setRecapPush,
```
Directly after `const [showOff, setShowOff] = useState(false);` add:
```tsx
  const [showLevels, setShowLevels] = useState(false);
```

- [ ] **Step 2: "Sunday recap" row in Notifications**

In the Notifications modal, the "Offers and promotions" row ends with:
```tsx
                  <div role="switch" aria-checked={marketingOptIn} aria-label={t("Email")} className={"switch" + (marketingOptIn ? " on" : "")} onClick={() => setMarketingOptIn(!marketingOptIn)}><div className="switch__dot" /></div>
                </div>
              </div>
```
Directly after those lines (still inside `card setgroup`), add:
```tsx
              {agentActivated && (
                <div className="setrow">
                  <div className="setrow__main">
                    <span className="setrow__ic"><CalendarClock size={17} /></span>
                    <span className="setrow__label">{t("Sunday recap")}</span>
                  </div>
                  <div className="setrow__cols">
                    <div role="switch" aria-checked={recapPush} aria-label={t("Push")} aria-disabled={!pushEnabled} className={"switch" + (recapPush && pushEnabled ? " on" : "") + (pushEnabled ? "" : " is-disabled")} onClick={() => pushEnabled && setRecapPush(!recapPush)}><div className="switch__dot" /></div>
                    <span />
                  </div>
                </div>
              )}
```

- [ ] **Step 3: "How levels work" row in Settings**

In the `SettingsSheet` `extraRows`, directly **before** `{agentActivated && (` that opens the "Deactivate cleaner mode" row, add:
```tsx
            {agentActivated && (
              <div className="setrow setrow--tap" onClick={() => setShowLevels(true)}>
                <div className="setrow__main">
                  <span className="setrow__ic"><Award size={17} /></span>
                  <span className="setrow__label">{t("How levels work")}</span>
                </div>
                <span className="dayrow__chev"><ChevronRight size={16} /></span>
              </div>
            )}
```
Directly before `{showOff && (` in the MODALS section, add:
```tsx
      {showLevels && <LevelsSheet onClose={() => setShowLevels(false)} />}
```
The Settings sheet stays open underneath; closing Levels returns to it. Check that `LevelsSheet` renders above the Settings sheet (both use `.modal__backdrop`; the later one in the DOM wins). If `SettingsSheet` portals itself and ends up on top, render the Levels sheet with `createPortal(..., document.querySelector(".phone") ?? document.body)` instead (`createPortal` is already imported in Account.tsx).

- [ ] **Step 4: Build**

Run the build command. Expected: exits 0.

- [ ] **Step 5: Visual check**

Run `npm run dev`. As the E2E cleaner:
- Account → Notifications shows "Sunday recap" with one switch under Push. Toggle it off and reload; it stays off. Toggle it back on.
- Account → Settings → "How levels work" opens the Levels page above Settings.

As the E2E customer: neither row shows. Stop the dev server.

- [ ] **Step 6: Commit**

```bash
git add src/screens/customer/Account.tsx
git commit -m "Engagement P3: Settings How levels work, Sunday recap switch"
git push
```

---

### Task 12: Sunday recap push (`supabase/functions/cleaner-recap/index.ts`)

**Files:**
- Create: `supabase/functions/cleaner-recap/index.ts`
- Modify: `supabase/engagement_cron.sql` (append)

The recap goes out on Sundays at 19:00 Cyprus time to cleaners who completed at least one job that week (Monday to Sunday, Cyprus dates).
- Recipients must have `users.recap_push` on. `pushToUser` also respects `users.push_notifications`.
- A `cleaner_recaps (user_id, week)` row is claimed before sending, so each cleaner gets at most one recap per week, even if the cron fires twice.
- Tapping the push opens Earnings (`/agent/referrals`).
- The cron fires at 16:00 and 17:00 UTC; the function only sends when it is 19:xx in Cyprus. That covers both summer (UTC+3) and winter (UTC+2) time.
- The function is deployed with `verify_jwt` on and accepts only the service role, like `beds24-poll`.
- `{"dryRun":true}` works on any day. It reads this week's recipients and returns sample copy without claiming or sending anything.

Approved copy (parts that don't apply are left out):
- Title: "Your week: {jobs} jobs, €{earned} earned"
- Body: "{rating} average rating. Streak now {n} weeks. Only {n} jobs to {level}. Next week: {n} jobs booked."

The rules for the optional body parts:
- **Rating** is the average of this week's reviews. It is left out if there were none.
- **Streak** is left out when it is 0.
- **Next level** is left out at Royal, or when the job count is already met and only the rating is missing.
- **Next week** is left out when nothing is booked.

- [ ] **Step 1: Write the function**

```ts
// cleaner-recap: Sunday 19:00 Cyprus push to cleaners with at least one completed
// job this week (Mon-Sun, Cyprus dates). pg_cron calls it at 16:00 and 17:00 UTC;
// only the call that lands on 19:xx Cyprus time sends. One recap per cleaner per
// week (cleaner_recaps claim). {"dryRun":true} returns sample copy and the
// recipient count on any day, and claims or sends nothing.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, serve } from "../_shared/http.ts";
import { pushToUser } from "../_shared/push.ts";
import { nicosiaLocalToUtc, nicosiaOffsetHours } from "../_shared/tz.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

// Must match LEVELS in src/data/levels.ts and the Greek in src/data/i18n-el.ts.
const LEVELS = [
  { en: "Starter", el: "Ξεκίνημα", jobs: 0 },
  { en: "Rising", el: "Άνοδος", jobs: 10 },
  { en: "Pro", el: "Pro", jobs: 25 },
  { en: "Expert", el: "Expert", jobs: 40 },
  { en: "Royal", el: "Royal", jobs: 100 },
];

const RECAP_HOUR = 19;

// Deployed with verify_jwt on, so the gateway has checked the signature and the role claim is trusted.
function isServiceRole(req: Request): boolean {
  const auth = req.headers.get("authorization") ?? "";
  const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  try {
    const p = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p)).role === "service_role";
  } catch { return false; }
}

const addDays = (ymd: string, n: number) =>
  new Date(Date.parse(ymd + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

const money = (n: number) => {
  const c = Math.round(n * 100) / 100;
  return Number.isInteger(c) ? String(c) : c.toFixed(2);
};

interface Recap {
  jobs: number;
  earned: number;
  rating: number | null;
  streak: number;
  toNext: { n: number; level: number } | null;
  nextWeek: number;
}

function recapCopy(r: Recap, lang: string): { title: string; body: string } {
  const pl = (n: number, one: string, other: string) => (n === 1 ? one : other).replace("{n}", String(n));
  const parts: string[] = [];
  if (lang === "el") {
    if (r.rating !== null) parts.push(`Μέση βαθμολογία ${r.rating.toFixed(1)}.`);
    if (r.streak > 0) parts.push(`Σερί ${pl(r.streak, "{n} εβδομάδα", "{n} εβδομάδες")}.`);
    if (r.toNext) parts.push(`Μόνο ${pl(r.toNext.n, "{n} εργασία", "{n} εργασίες")} ακόμα για το επίπεδο ${LEVELS[r.toNext.level - 1].el}.`);
    if (r.nextWeek > 0) parts.push(`Επόμενη εβδομάδα: ${pl(r.nextWeek, "{n} κλεισμένη εργασία", "{n} κλεισμένες εργασίες")}.`);
    return { title: `Η εβδομάδα σου: ${pl(r.jobs, "{n} εργασία", "{n} εργασίες")}, €${money(r.earned)} κέρδη`, body: parts.join(" ") };
  }
  if (r.rating !== null) parts.push(`${r.rating.toFixed(1)} average rating.`);
  if (r.streak > 0) parts.push(`Streak now ${pl(r.streak, "{n} week", "{n} weeks")}.`);
  if (r.toNext) parts.push(`Only ${pl(r.toNext.n, "{n} job", "{n} jobs")} to ${LEVELS[r.toNext.level - 1].en}.`);
  if (r.nextWeek > 0) parts.push(`Next week: ${pl(r.nextWeek, "{n} job", "{n} jobs")} booked.`);
  return { title: `Your week: ${pl(r.jobs, "{n} job", "{n} jobs")}, €${money(r.earned)} earned`, body: parts.join(" ") };
}

const SAMPLE: Recap = { jobs: 6, earned: 342.5, rating: 4.8, streak: 5, toNext: { n: 4, level: 3 }, nextWeek: 3 };

serve("cleaner-recap", async (req) => {
  if (!isServiceRole(req)) return json({ error: "forbidden" }, 403);
  const opts = await req.json().catch(() => ({})) as { dryRun?: boolean };

  const now = Date.now();
  const local = new Date(now + nicosiaOffsetHours(now) * 3600e3);
  const today = local.toISOString().slice(0, 10);
  if (!opts.dryRun && (local.getUTCDay() !== 0 || local.getUTCHours() !== RECAP_HOUR)) {
    return json({ skipped: "not Sunday 19:00 Cyprus time" });
  }
  const monday = addDays(today, -((local.getUTCDay() + 6) % 7));
  const sunday = addDays(monday, 6);
  const nextMonday = addDays(monday, 7);
  const nextSunday = addDays(monday, 13);

  const { data: jobRows, error: jErr } = await admin.from("jobs")
    .select("cleaner_uid, date, status, duration_hours, rate_per_hour, cleaner_pay")
    .not("cleaner_uid", "is", null)
    .in("status", ["completed", "booked"])
    .gte("date", monday).lte("date", nextSunday);
  if (jErr) return json({ error: jErr.message }, 500);

  const done = new Map<string, { jobs: number; earned: number }>();
  const booked = new Map<string, number>();
  for (const j of (jobRows ?? []) as { cleaner_uid: string; date: string; status: string; duration_hours: number | null; rate_per_hour: number | null; cleaner_pay: number | null }[]) {
    if (j.status === "completed" && j.date <= sunday) {
      const d = done.get(j.cleaner_uid) ?? { jobs: 0, earned: 0 };
      d.jobs += 1;
      d.earned += Number(j.cleaner_pay ?? (Number(j.rate_per_hour) || 0) * (Number(j.duration_hours) || 0)) || 0;
      done.set(j.cleaner_uid, d);
    } else if (j.status === "booked" && j.date >= nextMonday) {
      booked.set(j.cleaner_uid, (booked.get(j.cleaner_uid) ?? 0) + 1);
    }
  }
  const uids = [...done.keys()];
  if (!uids.length) return json(opts.dryRun ? { dryRun: true, week: monday, recipients: 0, en: recapCopy(SAMPLE, "en"), el: recapCopy(SAMPLE, "el") } : { sent: 0, recipients: 0 });

  const [y, m, d] = monday.split("-").map(Number);
  const weekStartUtc = new Date(nicosiaLocalToUtc(y, m, d, 0, 0)).toISOString();
  const [{ data: users }, { data: stats }, { data: reviews }] = await Promise.all([
    admin.from("users").select("id, lang, recap_push").in("id", uids),
    admin.from("cleaner_stats").select("user_id, jobs, level, streak").in("user_id", uids),
    admin.from("reviews").select("cleaner_id, rating").in("cleaner_id", uids).gte("created_at", weekStartUtc),
  ]);
  const userOf = new Map(((users ?? []) as { id: string; lang: string | null; recap_push: boolean | null }[]).map((u) => [u.id, u]));
  const statOf = new Map(((stats ?? []) as { user_id: string; jobs: number; level: number; streak: number }[]).map((s) => [s.user_id, s]));
  const ratings = new Map<string, number[]>();
  for (const r of (reviews ?? []) as { cleaner_id: string; rating: number | null }[]) {
    if (r.rating == null) continue;
    ratings.set(r.cleaner_id, [...(ratings.get(r.cleaner_id) ?? []), Number(r.rating)]);
  }

  const recipients = uids.filter((uid) => userOf.get(uid)?.recap_push !== false);
  if (opts.dryRun) {
    return json({ dryRun: true, week: monday, recipients: recipients.length, en: recapCopy(SAMPLE, "en"), el: recapCopy(SAMPLE, "el") });
  }

  let sent = 0;
  for (const uid of recipients) {
    const { error: claimErr } = await admin.from("cleaner_recaps").insert({ user_id: uid, week: monday });
    if (claimErr) continue;
    const s = statOf.get(uid);
    const level = Math.min(5, Math.max(1, Number(s?.level) || 1));
    const left = level < 5 ? LEVELS[level].jobs - (Number(s?.jobs) || 0) : 0;
    const rs = ratings.get(uid) ?? [];
    const copy = recapCopy({
      jobs: done.get(uid)!.jobs,
      earned: done.get(uid)!.earned,
      rating: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
      streak: Number(s?.streak) || 0,
      toNext: left > 0 ? { n: left, level: level + 1 } : null,
      nextWeek: booked.get(uid) ?? 0,
    }, userOf.get(uid)?.lang ?? "en");
    sent += await pushToUser(admin, uid, copy.title, copy.body, "/agent/referrals") > 0 ? 1 : 0;
  }
  return json({ sent, recipients: recipients.length });
});
```

- [ ] **Step 2: Append the cron job to `engagement_cron.sql`**

Append to `supabase/engagement_cron.sql`:
```sql

-- Sunday recap: 16:00 and 17:00 UTC; cleaner-recap sends only when it is 19:xx in Cyprus,
-- so exactly one of the two calls sends, in both summer and winter time.
select cron.unschedule('cleaner-recap') where exists (select 1 from cron.job where jobname = 'cleaner-recap');
select cron.schedule('cleaner-recap', '0 16,17 * * 0', $$
  select net.http_post(
    url := 'https://cpudfwfepexswgmqdbnm.functions.supabase.co/cleaner-recap',
    headers := jsonb_build_object(
      'Authorization', 'Bearer <SERVICE_ROLE_KEY>',
      'Content-Type', 'application/json'
    )
  )
$$);
```

- [ ] **Step 3: Deploy the function**

It is a new function, so `verify_jwt` is `true`. `push.ts` imports `./email.ts`, so ship that too.
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp/supabase/functions
curl -s --ssl-no-revoke -X POST "https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions/deploy?slug=cleaner-recap" \
  -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" \
  -F "metadata={\"entrypoint_path\":\"cleaner-recap/index.ts\",\"name\":\"cleaner-recap\",\"verify_jwt\":true}" \
  -F "file=@cleaner-recap/index.ts;filename=cleaner-recap/index.ts" \
  -F "file=@_shared/http.ts;filename=_shared/http.ts" \
  -F "file=@_shared/push.ts;filename=_shared/push.ts" \
  -F "file=@_shared/email.ts;filename=_shared/email.ts" \
  -F "file=@_shared/tz.ts;filename=_shared/tz.ts"
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
```
Expected: JSON with `"slug":"cleaner-recap"` and `"verify_jwt":true`. If it reports a missing module, check the imports at the top of `_shared/email.ts` and add any other `_shared` file it imports as another `-F` line.

- [ ] **Step 4: Verify with dryRun only**

Load the service role key into a shell variable without printing it, then call the function with `dryRun`:
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
SRK=$(curl -s --ssl-no-revoke "https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/api-keys?reveal=true" \
  -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" \
  | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const k=JSON.parse(s).find(x=>x.name==='service_role');process.stdout.write(k?k.api_key:'')})")
curl -s --ssl-no-revoke -X POST https://cpudfwfepexswgmqdbnm.functions.supabase.co/cleaner-recap \
  -H "Authorization: Bearer $SRK" -H "Content-Type: application/json" -d '{"dryRun":true}'
curl -s --ssl-no-revoke -o /dev/null -w "%{http_code}\n" -X POST https://cpudfwfepexswgmqdbnm.functions.supabase.co/cleaner-recap \
  -H "Content-Type: application/json" -d '{"dryRun":true}'
```
Expected:
- The first call returns `{"dryRun":true,"week":"<this Monday>","recipients":<n>,"en":{"title":"Your week: 6 jobs, €342.50 earned","body":"4.8 average rating. Streak now 5 weeks. Only 4 jobs to Pro. Next week: 3 jobs booked."},"el":{...}}`.
- The second call (no token) returns `401` from the gateway.

Never call it without `dryRun`.

- [ ] **Step 5: Apply the cron job with the key substituted**

The key is substituted only in the piped request and never written to disk or printed:
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
SRK="$SRK" node -e "const sql=require('fs').readFileSync('supabase/engagement_cron.sql','utf8');const i=sql.indexOf('-- Sunday recap');process.stdout.write(JSON.stringify({query:sql.slice(i).split('<SERVICE_ROLE_KEY>').join(process.env.SRK)}))" \
 | curl -s --ssl-no-revoke -X POST https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/database/query \
   -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" -H "Content-Type: application/json" --data-binary @-
unset SRK
```
Expected: a row with the job id.

Verify without printing the command text:
```sql
select jobname, schedule, active, position('<SERVICE_ROLE_KEY>' in command) = 0 key_set from cron.job where jobname = 'cleaner-recap'
```
Expected: one row with `0 16,17 * * 0`, `active` true and `key_set` true.

- [ ] **Step 6: Confirm the committed file still has the placeholder**

```bash
grep -c "<SERVICE_ROLE_KEY>" supabase/engagement_cron.sql
```
Expected: `1`.

- [ ] **Step 7: Commit**

```bash
git add supabase/functions/cleaner-recap/index.ts supabase/engagement_cron.sql
git commit -m "Engagement P3: Sunday recap push"
git push
```

---

### Task 13: Admin: perk amounts + priority support flag

**Files:**
- Modify: `supabase/functions/admin-api/index.ts` (`saveSettings` ~1846-1882; `supportList` ~2120-2143; `case "saveSettings"` pick ~2492-2496)
- Modify: `admin/src/screens/Overview.tsx` (`CommissionSettings` ~262-352)
- Modify: `admin/src/screens/Support.tsx` (row user cell ~51)

The two paid-perk amounts are edited in Overview → Fees → Cleaners. They are stored in `platform_settings.rewards.cleanerPerks`, which the app (Task 8), `statements` (Task 8) and the price triggers (Task 2) already read. Validation runs on the server:
- Expert invite bonus: 0–20%.
- Royal fee cut: 0–10%.

Support conversations from Expert and Royal cleaners get an amber "priority" pill.

- [ ] **Step 1: `saveSettings` validates and saves `rewards`**

In `saveSettings`, directly **after**:
```ts
  if (!Number.isFinite(price) || price < 0 || price > 999) throw new Error("Property price must be €0–999");
```
add:
```ts
  const perks: Row = cur.rewards?.cleanerPerks ?? {};
  const perkPct = (v: unknown, fallback: number, max: number, label: string) => {
    const n = v === undefined ? fallback : Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`${label} must be 0–${max * 100}%`);
    return Math.round(n * 10000) / 10000;
  };
  const rewards = {
    ...(cur.rewards ?? {}),
    cleanerPerks: {
      ...perks,
      expertReferrerShare: perkPct(p.cleanerPerks?.expertReferrerShare, Number(perks.expertReferrerShare ?? 0.035), 0.2, "Expert invite bonus"),
      royalCommissionCut: perkPct(p.cleanerPerks?.royalCommissionCut, Number(perks.royalCommissionCut ?? 0.01), 0.1, "Royal fee cut"),
    },
  };
```
In the `.update({...})` call, replace:
```ts
      property_price_eur: Math.round(price * 100) / 100,
```
with:
```ts
      property_price_eur: Math.round(price * 100) / 100, rewards,
```

- [ ] **Step 2: Log `rewards` in the audit row**

In `case "saveSettings"`, replace:
```ts
          property_price_eur: s.property_price_eur,
        });
```
with:
```ts
          property_price_eur: s.property_price_eur, rewards: s.rewards,
        });
```

- [ ] **Step 3: `supportList` flags Expert+ cleaners**

In `supportList`, directly **after**:
```ts
  const users = await userMap(ids);
```
add:
```ts
  const priority = new Set<string>(ids.length
    ? ((await q(admin.from("cleaner_stats").select("user_id").in("user_id", ids).gte("level", 4))) as Row[]).map((s) => s.user_id)
    : []);
```
In the `list` map, replace:
```ts
    awaiting: !c.last.from_admin && !resolved.has(c.user_id),
  }));
```
with:
```ts
    awaiting: !c.last.from_admin && !resolved.has(c.user_id),
    priority: priority.has(c.user_id),
  }));
```

- [ ] **Step 4: Deploy admin-api (keep `verify_jwt` false)**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
curl -s --ssl-no-revoke https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions \
  -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" \
 | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const f=JSON.parse(s).find(x=>x.slug==='admin-api');console.log(f&&f.verify_jwt)})"
```
Expected: `false`. Deploy with that value:
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp/supabase/functions
curl -s --ssl-no-revoke -X POST "https://api.supabase.com/v1/projects/cpudfwfepexswgmqdbnm/functions/deploy?slug=admin-api" \
  -H "Authorization: Bearer $(cat ~/.claude/secrets/supabase_token.txt)" \
  -F "metadata={\"entrypoint_path\":\"admin-api/index.ts\",\"name\":\"admin-api\",\"verify_jwt\":false}" \
  -F "file=@admin-api/index.ts;filename=admin-api/index.ts" \
  -F "file=@_shared/http.ts;filename=_shared/http.ts" \
  -F "file=@_shared/email.ts;filename=_shared/email.ts" \
  -F "file=@_shared/push.ts;filename=_shared/push.ts" \
  -F "file=@_shared/verify.ts;filename=_shared/verify.ts"
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp
```
Expected: JSON with `"slug":"admin-api"`, `"verify_jwt":false` and a bumped `version`.

- [ ] **Step 5: Overview → Fees → Cleaners perk rows**

In `CommissionSettings`, directly **after**:
```tsx
  const [propPrice, setPropPrice] = useState("14.99");
```
add:
```tsx
  const [expertPct, setExpertPct] = useState("3.5");
  const [royalPct, setRoyalPct] = useState("1");
```
Directly **after**:
```tsx
  const priceWas = Number(cur?.property_price_eur ?? 14.99);
```
add:
```tsx
  const expertWas = asPct(cur?.rewards?.cleanerPerks?.expertReferrerShare ?? 0.035);
  const royalWas = asPct(cur?.rewards?.cleanerPerks?.royalCommissionCut ?? 0.01);
```
In the `useEffect`, directly **after**:
```tsx
    setPropPrice(Number(cur.property_price_eur ?? 14.99).toFixed(2));
```
add:
```tsx
    setExpertPct(String(asPct(cur.rewards?.cleanerPerks?.expertReferrerShare ?? 0.035)));
    setRoyalPct(String(asPct(cur.rewards?.cleanerPerks?.royalCommissionCut ?? 0.01)));
```
In `dirty`, replace:
```tsx
    || Number(propPrice) !== priceWas;
```
with:
```tsx
    || Number(propPrice) !== priceWas || Number(expertPct) !== expertWas || Number(royalPct) !== royalWas;
```
In `save()`, replace:
```tsx
        propertyPriceEur: Number(propPrice),
      });
```
with:
```tsx
        propertyPriceEur: Number(propPrice),
        cleanerPerks: { expertReferrerShare: Number(expertPct) / 100, royalCommissionCut: Number(royalPct) / 100 },
      });
```
In the Cleaners `FeeGroup`, directly **after** the "Commission" `FeeRow` (it ends with `onPct={setCleanerPct} />`), add:
```tsx
        <FeeRow title="Expert invite bonus" hint="Expert and Royal inviters"
          pct={expertPct} was={expertWas} changed={Number(expertPct) !== expertWas}
          onPct={setExpertPct} />
        <FeeRow title="Royal fee cut" hint="off the commission"
          pct={royalPct} was={royalWas} changed={Number(royalPct) !== royalWas}
          onPct={setRoyalPct} />
```

- [ ] **Step 6: Support priority pill**

In `admin/src/screens/Support.tsx`, replace:
```tsx
                    <td onClick={(e) => e.stopPropagation()}><UserLink u={r.user} id={r.user_id} /></td>
```
with:
```tsx
                    <td onClick={(e) => e.stopPropagation()}>
                      <UserLink u={r.user} id={r.user_id} />
                      {r.priority && <span className="pill amber" style={{ marginLeft: 6 }}>priority</span>}
                    </td>
```

- [ ] **Step 7: Admin build**

Run the admin build command. Expected: exits 0.

- [ ] **Step 8: Check the saved value and the validation**

Run `npm run dev` in `admin/` and sign in as admin. Overview → Fees → Cleaners shows "Expert invite bonus 3.5%" and "Royal fee cut 1%".
- Set "Royal fee cut" to 15 and Save. Expected: the error "Royal fee cut must be 0–10%", and nothing saved.
- Set it back to 1 (no Save needed).

Then confirm the live row is unchanged:
```sql
select rewards from platform_settings where id = 1
```
Expected: `{"cleanerPerks":{"expertReferrerShare":0.035,"royalCommissionCut":0.01}}`.

Open Support. No pill shows unless an Expert+ cleaner has a conversation (today nobody is Expert, so none is expected). Stop the dev server.

- [ ] **Step 9: Commit**

```bash
git add supabase/functions/admin-api/index.ts admin/src/screens/Overview.tsx admin/src/screens/Support.tsx
git commit -m "Engagement P3: admin perk amounts, priority support flag"
git push
```

---

### Task 14: Greek for every new string

**Files:**
- Modify: `src/data/i18n-el.ts` (the end of the `EL` object)

Terms follow the existing dictionary: jobs = "εργασίες", hosts = "πελάτες", Cinderella fee = "προμήθεια Cinderella", support = "υποστήριξη".
- Pro, Expert and Royal stay in Latin letters, like "Pro" elsewhere in the app.
- Starter = "Ξεκίνημα" and Rising = "Άνοδος" are neutral nouns, which avoids gendered titles.
- The names must match the `LEVELS` copy in `supabase/functions/cleaner-recap/index.ts`.
- Level names always appear as "το επίπεδο {level}", so the article doesn't depend on the name.

The user still owes a Greek review of Phase 1; add Phase 3 to that review list in the handover note.

- [ ] **Step 1: Add the entries**

The file ends with:
```ts
  "Your email": "Το email σου",
};

export default EL;
```
Directly before that closing `};`, add:
```ts
  // Engagement Phase 3 (cleaners)
  "Starter": "Ξεκίνημα",
  "Rising": "Άνοδος",
  "Pro": "Pro",
  "Expert": "Expert",
  "Royal": "Royal",
  "You're a Starter": "Είσαι στο επίπεδο Ξεκίνημα",
  "You're Rising": "Τώρα είσαι στο επίπεδο Άνοδος",
  "You're a Pro": "Τώρα είσαι στο επίπεδο Pro",
  "You're an Expert": "Τώρα είσαι στο επίπεδο Expert",
  "You're Royal": "Τώρα είσαι στο επίπεδο Royal",
  "10+ jobs · rated 4.5+": "10+ εργασίες · βαθμολογία 4.5+",
  "25+ jobs · rated 4.6+": "25+ εργασίες · βαθμολογία 4.6+",
  "40+ jobs · rated 4.7+": "40+ εργασίες · βαθμολογία 4.7+",
  "100+ jobs · rated 4.8+ · under 3% cancellations": "100+ εργασίες · βαθμολογία 4.8+ · ακυρώσεις κάτω από 3%",
  '"New" tag so hosts give you a first try': "Ετικέτα «Νέα», για να σου δώσουν οι πελάτες μια πρώτη ευκαιρία",
  '"Pro" tag on your profile': "Ετικέτα «Pro» στο προφίλ σου",
  "Higher in search": "Πιο ψηλά στην αναζήτηση",
  '"Expert" tag on your profile': "Ετικέτα «Expert» στο προφίλ σου",
  "Even higher in search": "Ακόμα πιο ψηλά στην αναζήτηση",
  "Priority support from Cinderella": "Υποστήριξη προτεραιότητας από τη Cinderella",
  "Bigger invite bonus": "Μεγαλύτερο μπόνους πρόσκλησης",
  '"Royal" tag · top spot in search': "Ετικέτα «Royal» · πρώτη θέση στην αναζήτηση",
  "Lower Cinderella fee": "Χαμηλότερη προμήθεια Cinderella",
  "Just joined Cinderella": "Μόλις μπήκε στη Cinderella",
  "10+ jobs, rated 4.5+": "10+ εργασίες, βαθμολογία 4.5+",
  "25+ jobs, rated 4.6+": "25+ εργασίες, βαθμολογία 4.6+",
  "40+ jobs, rated 4.7+": "40+ εργασίες, βαθμολογία 4.7+",
  "100+ jobs, rated 4.8+, almost never cancels": "100+ εργασίες, βαθμολογία 4.8+, σχεδόν ποτέ δεν ακυρώνει",
  "First clean": "Πρώτος καθαρισμός",
  "10 cleans": "10 καθαρισμοί",
  "50 cleans": "50 καθαρισμοί",
  "100 cleans": "100 καθαρισμοί",
  "250 cleans": "250 καθαρισμοί",
  "4-week streak": "Σερί 4 εβδομάδων",
  "12-week streak": "Σερί 12 εβδομάδων",
  "26-week streak": "Σερί 26 εβδομάδων",
  "5-star run": "Σερί 5 αστεριών",
  "Rock solid": "Βράχος",
  "Weekend hero": "Ήρωας του Σαββατοκύριακου",
  "Turnover pro": "Ειδικός στις αλλαγές επισκεπτών",
  "Regulars": "Μόνιμοι πελάτες",
  "Team builder": "Δημιουργός ομάδας",
  "Complete your first job": "Ολοκλήρωσε την πρώτη σου εργασία",
  "Completed jobs milestones": "Ορόσημα ολοκληρωμένων εργασιών",
  "Week streak milestones": "Ορόσημα εβδομαδιαίου σερί",
  "10 five-star reviews in a row": "10 αξιολογήσεις 5 αστεριών στη σειρά",
  "25 jobs in a row with no cancellation by you": "25 εργασίες στη σειρά χωρίς ακύρωση από σένα",
  "10 jobs on Saturdays or Sundays": "10 εργασίες Σάββατο ή Κυριακή",
  "25 cleans of Airbnb / Booking properties": "25 καθαρισμοί σε ακίνητα Airbnb / Booking",
  "5 different hosts book you again": "5 διαφορετικοί πελάτες σε κλείνουν ξανά",
  "A cleaner you invited completes their first good month": "Κάποιος που προσκάλεσες κάνει τον πρώτο του καλό μήνα",
  "(needs under {n}%)": "(χρειάζεται κάτω από {n}%)",
  "(needs {n})": "(χρειάζεται {n})",
  "({level} needs {n}+)": "(το επίπεδο {level} χρειάζεται {n}+)",
  "+1 week": "+1 εβδομάδα",
  "Achievements": "Επιτεύγματα",
  "Achievements {n}/{total}": "Επιτεύγματα {n}/{total}",
  "All badges · {n} of {total}": "Όλα τα σήματα · {n} από {total}",
  "At least 1 completed job, and you cancelled none": "Τουλάχιστον 1 ολοκληρωμένη εργασία, χωρίς καμία ακύρωση από σένα",
  "Back to 0": "Πίσω στο 0",
  "Cleaner levels": "Επίπεδα καθαριστών",
  "Each level shows on your profile and moves you higher when hosts search.": "Κάθε επίπεδο φαίνεται στο προφίλ σου και σε ανεβάζει πιο ψηλά όταν οι πελάτες ψάχνουν.",
  "Earned only from completed jobs and real ratings on Cinderella. Nobody can buy a level.": "Κερδίζονται μόνο από ολοκληρωμένες εργασίες και πραγματικές αξιολογήσεις στη Cinderella. Κανείς δεν μπορεί να αγοράσει επίπεδο.",
  "How levels work": "Πώς λειτουργούν τα επίπεδα",
  "How the week streak works": "Πώς λειτουργεί το εβδομαδιαίο σερί",
  "Keep going": "Συνέχισε",
  "Level up!": "Ανέβηκες επίπεδο!",
  "Level {n}": "Επίπεδο {n}",
  "Levels": "Επίπεδα",
  "New badge": "Νέο σήμα",
  "Next up": "Επόμενα",
  "Next · Level {n}": "Επόμενο · Επίπεδο {n}",
  "Next: {level} at {jobs} jobs and {rating}+": "Επόμενο: το επίπεδο {level} με {jobs} εργασίες και {rating}+",
  "No jobs came in, or you were on time off": "Δεν ήρθαν εργασίες ή ήσουν σε άδεια",
  "Paused (stays the same, never lost)": "Σε παύση (μένει ίδιο, δεν χάνεται)",
  "Rating {n}": "Βαθμολογία {n}",
  "Requests within your working hours are confirmed automatically.": "Τα αιτήματα μέσα στις ώρες εργασίας σου επιβεβαιώνονται αυτόματα.",
  "See all": "Όλα",
  "So on a €2,000 month you get €{you} and they get €{them}, for as long as they keep hitting the targets.": "Έτσι, σε έναν μήνα με €2.000 παίρνεις €{you} και το άτομο που προσκάλεσες €{them}, για όσο συνεχίζει να πετυχαίνει τους στόχους.",
  "Sunday recap": "Κυριακάτικη σύνοψη",
  "Week streak: {n}": "Εβδομαδιαίο σερί: {n}",
  "You are here": "Είσαι εδώ",
  "You cancelled a job or didn't show up": "Ακύρωσες εργασία ή δεν εμφανίστηκες",
  "Your level · {n} of 5": "Το επίπεδό σου · {n} από 5",
  "{jobs} jobs · {rating} rating · well done, {name}": "{jobs} εργασίες · βαθμολογία {rating} · μπράβο, {name}",
  "{level} unlocks: {perks}": "Το επίπεδο {level} ξεκλειδώνει: {perks}",
  "{n} more job to reach {level}": "Ακόμα {n} εργασία για το επίπεδο {level}",
  "{n} more jobs to reach {level}": "Ακόμα {n} εργασίες για το επίπεδο {level}",
  "{n} of {goal}": "{n} από {goal}",
  "{n} of {total} earned": "{n} από {total} κερδισμένα",
```

- [ ] **Step 2: Check for missing keys**

This scans the new and changed files for literal `t(...)`/`tn(...)` keys and for the `LEVELS`/`BADGES` copy, then lists any key that `EL` lacks:
```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && node -e '
const fs=require("fs");
const files=["src/data/levels.ts","src/components/LevelMark.tsx","src/components/LevelsSheet.tsx","src/components/AchievementsSheet.tsx","src/components/LevelUpOverlay.tsx","src/components/BadgeToast.tsx","src/screens/agent/Jobs.tsx","src/screens/agent/Referrals.tsx","src/screens/customer/Account.tsx","src/screens/customer/CleanerList.tsx","src/data/cleaners.ts"];
const el=fs.readFileSync("src/data/i18n-el.ts","utf8");
const has=(k)=>el.includes(JSON.stringify(k)+":")||el.includes("\x27"+k+"\x27:");
const keys=new Set();
for(const f of files){const s=fs.readFileSync(f,"utf8");
  for(const m of s.matchAll(/\bt\(\s*"([^"]*)"/g)) keys.add(m[1]);
  for(const m of s.matchAll(/\btn\([^,]+,\s*"([^"]*)",\s*"([^"]*)"/g)){keys.add(m[1]);keys.add(m[2]);}
  if(f.endsWith("LevelsSheet.tsx")) for(const m of s.matchAll(/\b(?:name|line):\s*"([^"]+)"/g)) keys.add(m[1]);
  if(f.endsWith("levels.ts")){
    for(const m of s.matchAll(/\b(?:name|youre|req|desc|jobsDesc|streakDesc)\s*[:=]\s*"([^"]+)"/g)) keys.add(m[1]);
    for(const m of s.matchAll(/perks:\s*\[([^\]]*)\]/g)) for(const p of m[1].matchAll(/\x27([^\x27]+)\x27|"([^"]+)"/g)) keys.add(p[1]||p[2]);
  }}
const miss=[...keys].filter((k)=>!has(k));
console.log(miss.length?"MISSING:\n"+miss.join("\n"):"all keys present");
'
```
Expected: `all keys present`. Add any missing key with a Greek value in the same style and re-run.

- [ ] **Step 3: Build**

Run the build command. Expected: exits 0. A duplicate key fails the build with "An object literal cannot have multiple properties with the same name"; remove the new duplicate line, since the older entry wins.

- [ ] **Step 4: Visual check in Greek**

Run `npm run dev`, sign in as the E2E cleaner, switch the language to Ελληνικά (Account → Settings → Language). Open the Jobs chips, the Levels page, Achievements, the Earnings card and Notifications. Check that no English is left in the new UI and no text overflows at 390px. Switch back to English. Stop the dev server.

- [ ] **Step 5: Commit**

```bash
git add src/data/i18n-el.ts
git commit -m "Engagement P3: Greek strings"
git push
```

---

### Task 15: E2E `levels.spec.ts` + final regression

**Files:**
- Create: `e2e/levels.spec.ts`

This covers spec Testing: "Level chip and sheets", plus the level-up overlay, the Earnings card, both Settings rows and the customer list tag.
- The spec pins the E2E cleaner's `cleaner_stats` to Pro (level 3, streak 2) through service-role REST, and restores the original row afterwards.
- It marks that cleaner's achievements seen, so no badge toast covers the chips.
- It never touches real users.

- [ ] **Step 1: Write the spec**

```ts
import { expect, test, type Page } from "@playwright/test";
import { env, rest } from "./db";
import { acceptConsents, go, signIn } from "./helpers";

// The app tour is first-run per device and every test starts in a fresh browser context.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByRole("button", { name: "Skip tour" }), async (b) => { await b.click(); });
});

// The E2E cleaner is pinned to Pro for the whole file; the original row is put back afterwards.
const PINNED = { level: 3, level_seen: 3, streak: 2, best_streak: 2, jobs: 30, rating: 4.7, reviews: 12, cancels: 0, cancel_rate: 0 };
let original: Record<string, unknown> | null = null;

test.beforeAll(async () => {
  const id = env.cleaner.id;
  [original = null] = await rest("GET", `cleaner_stats?user_id=eq.${id}&select=*`);
  if (original) await rest("PATCH", `cleaner_stats?user_id=eq.${id}`, PINNED);
  else await rest("POST", "cleaner_stats", { user_id: id, ...PINNED });
  await rest("PATCH", `achievements?user_id=eq.${id}&seen_at=is.null`, { seen_at: new Date().toISOString() });
});

test.afterAll(async () => {
  const id = env.cleaner.id;
  if (original) await rest("PATCH", `cleaner_stats?user_id=eq.${id}`, original);
  else await rest("DELETE", `cleaner_stats?user_id=eq.${id}`);
});

async function openAccount(page: Page) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
}

test("Jobs level chip opens Levels, with streak rules and badges inside", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/jobs");

  const level = page.locator(".lvc:not(.lvc--streak)");
  await expect(level).toContainText("Pro");
  await expect(page.getByRole("button", { name: "Week streak: 2" })).toBeVisible();

  await level.click();
  const sheet = page.locator(".lvsheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".lvrow.cur")).toContainText("Pro");
  await expect(sheet.locator(".lvrow.cur")).toContainText("You are here");
  await expect(sheet.locator(".lvrow.next")).toContainText("Expert");

  await sheet.getByRole("button", { name: "How the week streak works" }).click();
  const rules = page.locator(".srules");
  await expect(rules).toContainText("Back to 0");
  await rules.getByRole("button", { name: "Close" }).click();
  await expect(rules).toHaveCount(0);

  await sheet.getByRole("button", { name: /^All badges · \d+ of 14$/ }).click();
  await expect(page.locator(".achsheet")).toContainText("Achievements");
});

test("Jobs streak chip opens Achievements", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/jobs");
  await page.getByRole("button", { name: "Week streak: 2" }).click();
  await expect(page.locator(".achsheet")).toContainText(/\d+ of 14 earned/);
});

test("Earnings level card opens Levels, and See all opens Achievements", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/referrals");
  const card = page.locator(".lvcard");
  await expect(card).toContainText("Your level · 3 of 5");
  await expect(card).toContainText("10 more jobs to reach Expert");

  await card.getByRole("button", { name: "See all" }).click();
  await expect(page.locator(".achsheet")).toBeVisible();
  await page.locator(".achsheet").getByRole("button", { name: "Close" }).click();

  await card.click();
  await expect(page.locator(".lvsheet")).toBeVisible();
});

test("Level-up overlay shows once and Keep going marks it seen", async ({ page }) => {
  await rest("PATCH", `cleaner_stats?user_id=eq.${env.cleaner.id}`, { level_seen: 2 });
  await signIn(page, env.cleaner);
  await go(page, "/agent/jobs");

  const overlay = page.locator(".lvup");
  await expect(overlay).toContainText("Level up!");
  await expect(overlay).toContainText("You're a Pro");
  await overlay.getByRole("button", { name: "Keep going" }).click();
  await expect(overlay).toHaveCount(0);
  await expect.poll(async () => (await rest("GET", `cleaner_stats?user_id=eq.${env.cleaner.id}&select=level_seen`))[0].level_seen).toBe(3);

  await page.reload();
  await expect(page.locator(".lvc:not(.lvc--streak)")).toBeVisible();
  await expect(page.locator(".lvup")).toHaveCount(0);
});

test("Settings How levels work and Notifications Sunday recap show for cleaners", async ({ page }) => {
  await signIn(page, env.cleaner);
  await go(page, "/agent/jobs");

  await openAccount(page);
  await page.locator(".setrow", { hasText: "Notifications" }).click();
  await expect(page.locator(".setrow", { hasText: "Sunday recap" }).locator(".switch")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.goto(page.url());

  await openAccount(page);
  await page.locator(".setrow", { hasText: "Settings" }).click();
  await page.locator(".setrow", { hasText: "How levels work" }).click();
  await expect(page.locator(".lvsheet")).toBeVisible();
});

test("Customer list shows the cleaner's level tag", async ({ page }) => {
  const [row] = await rest("GET", `public_agents?id=eq.${env.cleaner.id}&select=level`);
  expect(row.level).toBe(3);

  await signIn(page, env.customer);
  if (await page.locator("button.legalrow").first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await acceptConsents(page);
  }
  await go(page, "/book");
  await page.getByRole("button", { name: "Next week" }).click();
  await page.locator(".bk-day:not([disabled]):not(.wknd):not(.today)").first().click();
  await page.locator(".bk-tgroup", { hasText: "Morning" }).click();
  await page.locator(".bk-chip", { hasText: /^10:00$/ }).click();
  await page.locator(".bk-chip--dur", { hasText: /^2h$/ }).click();
  await page.getByRole("button", { name: "See available cleaners" }).click();

  const card = page.locator(".clcard", { hasText: "E2E Cleaner" });
  await expect(card.locator(".minibadge.l3")).toHaveText("Pro");
  await expect(card).not.toContainText("Top rated");
});
```

Notes for the engineer:
- `public_agents.id` is the column name the view uses for the cleaner id. If Task 2 Step 1 showed a different name (for example `uid`), use it in the last test.
- If the Notifications sheet doesn't close on Escape, the `page.goto(page.url())` reload closes it anyway. Keep both lines.

- [ ] **Step 2: Run the new spec**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && NODE_OPTIONS=--use-system-ca E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/levels.spec.ts
```
Expected: 6 passed.
- If a locator misses, compare it against the markup from Tasks 5-11, and fix the spec, not the UI, unless the UI is wrong against the mockup.
- After the run, check the restore worked:
```sql
select level, level_seen, streak, jobs from cleaner_stats where user_id = '3a64d36e-ecb6-4179-b9f6-f741f5cc30e0'
```
Expected: the values from before the run (or no row, if there was none).

- [ ] **Step 3: Run the regression specs**

```bash
cd /c/Users/schrysostomou/Desktop/App/cinderella-mvp && NODE_OPTIONS=--use-system-ca E2E_ENV_FILE=~/.claude/secrets/cinderella_e2e.env npx playwright test e2e/guest.spec.ts e2e/feel.spec.ts e2e/engagement.spec.ts e2e/booking.spec.ts
```
Expected: all pass. `booking.spec` also proves the signed-in booking price is unchanged; the Royal cut only applies at level 5.

- [ ] **Step 4: Final builds**

Run the build command and the admin build command. Expected: both exit 0.

- [ ] **Step 5: Commit**

```bash
git add e2e/levels.spec.ts
git commit -m "Engagement P3: levels e2e"
git push
```

- [ ] **Step 6: Final review against the spec**

Walk spec "Phase 3 — Cleaners" (lines 132-214) and tick each point against the live app:

| Spec point | Where |
|---|---|
| 3.1 levels, never drop, jobs + rating, Royal cancels | Task 1 `recompute_cleaner_stats` (`greatest(s.level, ...)`) |
| 3.1 priority support flag | Task 13 |
| 3.1 Expert invite share, Royal fee cut, editable | Tasks 2, 8, 13 |
| 3.2 week streak +1 / paused / reset | Task 1 `jobs_engagement`, Task 5 rules sheet |
| 3.3 14 badges | Task 1 `award_cleaner_badges` + `engagement_nightly`, Task 4 `BADGES` |
| A Jobs header, Instant booking switch + tip | Task 7 |
| B Earnings level card | Task 8 |
| C Achievements sheet + streak rules link | Task 5 |
| D level-up overlay, badge toast, never over live job/chat/payment | Task 9 |
| E customer tag, 2-tile summary, profile explainer | Task 10 (profile only if approved) |
| F Recommended boost | Task 10 |
| G Sunday recap + switch | Tasks 11, 12 |
| H Levels page, 3 entry points, customer explainer | Tasks 6, 7, 8, 11 |

Then check the remaining spec sections:
- **Data model:** RLS select-own, server-only writes, `level` appended last on both views.
- **Testing:** no real pushes or emails were sent; the recap was checked with `dryRun` only.

Report any gaps to the user before closing.

- [ ] **Step 7: Update the vault notes**

- In `C:\Users\schrysostomou\Documents\Obsidian Vault\projects\Cinderella.md`, add a dated log entry: Phase 3 shipped, the commit range, new tables and functions, the cron jobs, the perk defaults and open items. Open items: the CleanerDetail decision if declined, and the Greek review.
- In `projects\Cinderella - Engagement Design Handover.md`, mark Phase 3 done and add the Phase 3 strings to the Greek review list.

---

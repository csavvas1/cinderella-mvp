# Business Accounts — Phase 1 (Foundation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business can sign up (or switch an existing account to business), register a cleaning company, submit it for admin review, and, once approved, switch into an empty "Business" side of the app. Admins review companies, set a per-company commission override, and suspend companies.

**Architecture:** Everything company-related lives in new Postgres tables (`companies`, `company_members`, `company_invites`, `schedule_requests`). All four are created now, but Phase 1 only uses `companies`. RLS and a guard trigger (modelled on `users_agent_status_guard`) stop owners from setting their own status or commission. The client gets a third role, `"business"`, with its own tab bar and placeholder screens. Business customers (`users.business_customer` set) are priced on the `business` commission tier, both in the `enforce_booking_price` trigger and in the client mirror (`priceJob`). The admin dashboard gets a Companies queue backed by new `admin-api` actions.

**Tech Stack:** Vite + React 18 + TypeScript PWA, Supabase (Postgres + RLS + Deno edge functions), admin dashboard in `admin/` (react-router + lucide), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-14-business-accounts-design.md`

---

## Conventions (read once)

- Repo root: `C:/Users/schrysostomou/Desktop/App/cinderella-mvp`. Prefix every bash command with `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp &&`.
- Run SQL: `node C:/Users/schrysostomou/.claude/scripts/sb_sql.mjs <file.sql> 2>/dev/null` or `... sb_sql.mjs -e "select 1" 2>/dev/null`. Status `201` means OK. Never print the token file.
- Deploy edge function: `SUPABASE_ACCESS_TOKEN=$(cat C:/Users/schrysostomou/.claude/secrets/supabase_token.txt) NODE_TLS_REJECT_UNAUTHORIZED=0 npx supabase functions deploy admin-api --project-ref cpudfwfepexswgmqdbnm --yes`
- Typecheck app: `npx tsc --noEmit -p tsconfig.json`. Typecheck admin: `cd admin && npx tsc --noEmit`. Build: `npm run build`.
- UI strings go through `t()` from `src/lib/i18n`. Greek translations go in `src/data/i18n-el.ts` (Task 10).
- New CSS goes at the **end** of `src/theme.css`. Reuse existing classes (`setrow`, `segmini`, `wolt__pill`, `card`, `input`, `flabel`, `btn`) wherever possible.
- Read a file before editing it. Never use `sed` on TSX/TS.
- Commit after every task; push to `main` (Vercel auto-deploys).

## File map

| File | Status | Responsibility |
|---|---|---|
| `supabase/business_accounts.sql` | create | All Phase 1 schema: tables, guard, RLS, realtime, users columns, `company_id` columns, business tier in `enforce_booking_price` |
| `src/types.ts` | modify | `Role` gains `"business"` |
| `src/data/platform.ts` | modify | `setCustomerKind`; commission helpers default to the signed-in customer's kind |
| `src/lib/profile.ts` | modify | `businessCustomer` / `accountKind` / `launchSide: "business"` mapping |
| `src/lib/company.ts` | create | `Company` type, `CompanyRow`, `rowToCompany`, `companyToRow` |
| `src/lib/supabase.ts` | modify | `company-docs` uploads go to the private bucket |
| `src/context/AppStore.tsx` | modify | business customer state, company fetch/save/submit, `companyUnlocked`, business role guard |
| `src/screens/Login.tsx` | modify | "Signing up for a business?" switch + company name / VAT |
| `src/screens/customer/Account.tsx` | modify | Business details row, Register company entry, launch-side option |
| `src/screens/business/RegisterCompany.tsx` | create | Intro sheet (like `BecomeCleaner`) |
| `src/screens/business/CompanySetup.tsx` | create | Company profile form + submit for review (like `CleanerSetup`) |
| `src/screens/business/Jobs.tsx`, `Calendar.tsx`, `Team.tsx` | create | Phase 1 placeholders for the business tabs |
| `src/components/AppBar.tsx` | modify | Customer ⇄ Business toggle |
| `src/components/TabBar.tsx` | modify | `businessContent()` |
| `src/App.tsx` | modify | `BUSINESS_TABS`, routes, role guard, URL sync |
| `supabase/functions/admin-api/index.ts` | modify | `companies`, `companyDetail`, `decideCompany`, `setCompanyCommission`, `setCompanySuspended`; `navCounts.companies` |
| `admin/src/screens/Companies.tsx`, `CompanyDetail.tsx` | create | Admin queue + detail |
| `admin/src/App.tsx`, `admin/src/ui.tsx` | modify | Nav, routes, counts, status pill tones |
| `src/data/i18n-el.ts` | modify | Greek strings |
| `e2e/business.spec.ts` | create | Register → approve → business side |
| `e2e/db.ts` | modify | `cleanup()` deletes the test customer's company |

---

### Task 1: Database schema (`supabase/business_accounts.sql`)

**Files:**
- Create: `supabase/business_accounts.sql`

- [ ] **Step 1: Confirm the live trigger bodies have not drifted**

Run:
```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && node C:/Users/schrysostomou/.claude/scripts/sb_sql.mjs -e "select md5(pg_get_functiondef('public.enforce_booking_price'::regproc)) a, md5(pg_get_functiondef('public.users_protect_columns'::regproc)) b, (select count(*) from information_schema.tables where table_name in ('companies','company_members','company_invites','schedule_requests')) existing" 2>/dev/null
```
Expected: `201`, `existing` = 0. Then print both function definitions (`select pg_get_functiondef(...)`) and compare them with the "before" logic in Step 2. If either function has changed since 2026-12-14, merge the new lines into the Step 2 versions before running it. Step 2 replaces both functions wholesale.

- [ ] **Step 2: Write the migration**

Create `supabase/business_accounts.sql`:

```sql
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
create or replace function companies_guard() returns trigger
language plpgsql set search_path = public as $$  -- NOT security definer: is_server_role() would then always be true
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
    select case when business_customer is not null then 'business' else 'residential' end, coalesce(pro, false)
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
```

- [ ] **Step 3: Run it**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && node C:/Users/schrysostomou/.claude/scripts/sb_sql.mjs supabase/business_accounts.sql 2>/dev/null`
Expected: `201 []`

- [ ] **Step 4: Verify**

Run:
```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && node C:/Users/schrysostomou/.claude/scripts/sb_sql.mjs -e "select (select count(*) from information_schema.tables where table_schema='public' and table_name in ('companies','company_members','company_invites','schedule_requests')) tables, (select count(*) from pg_policies where tablename in ('companies','company_members','company_invites','schedule_requests')) policies, (select count(*) from information_schema.columns where table_name='users' and column_name in ('account_kind','business_customer')) user_cols, (select count(*) from information_schema.columns where column_name='company_id' and table_name in ('jobs','bookings')) cid_cols, (select count(*) from pg_publication_tables where pubname='supabase_realtime' and tablename='companies') rt, position('business_customer' in pg_get_functiondef('public.enforce_booking_price'::regproc))>0 tier, position('account_kind' in pg_get_functiondef('public.users_protect_columns'::regproc))>0 protect" 2>/dev/null
```
Expected: `tables 4, policies 6, user_cols 2, cid_cols 2, rt 1, tier true, protect true`.

Run it a second time (Step 3) to prove idempotency. Expected: `201 []` again.

Next, a behavioural check that an owner cannot approve themselves. It runs as the `authenticated` role, impersonating a non-agent user with no company. It ends with a deliberate exception, so the whole transaction rolls back and nothing is written:

```bash
cat > C:/Users/schrysostomou/.claude/selftest_companies.sql <<'SQL'
begin;
select set_config('request.jwt.claims', json_build_object('role','authenticated','sub',
  (select id from users where not coalesce(is_agent,false) and id not in (select owner_id from companies) limit 1))::text, true);
select set_config('role', 'authenticated', true);
insert into companies (owner_id, legal_name, status, commission_override, approved_at)
  values (auth.uid(), 'SELFTEST', 'approved', 0, now());
update companies set status = 'approved', commission_override = 0, approved_at = now() where owner_id = auth.uid();
do $$ begin
  raise exception 'SELFTEST %', (select status || '/' || coalesce(commission_override::text,'null') || '/' || coalesce(approved_at::text,'null')
                                 from companies where owner_id = auth.uid());
end $$;
SQL
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && node C:/Users/schrysostomou/.claude/scripts/sb_sql.mjs C:/Users/schrysostomou/.claude/selftest_companies.sql 2>/dev/null; rm C:/Users/schrysostomou/.claude/selftest_companies.sql
```
Expected: a non-201 status whose message contains `SELFTEST setup/null/null`. If it shows `approved`, `0` or a timestamp, the guard is broken: fix `companies_guard` before going on. If the message is about RLS (`new row violates row-level security policy`), the owner insert policy is wrong: fix it. Then run `select count(*) from companies where legal_name='SELFTEST'`. Expected: `0`.

- [ ] **Step 5: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add supabase/business_accounts.sql && git commit -m "feat(db): business accounts foundation schema" && git push
```

---

### Task 2: Client business tier (pricing mirror)

**Files:**
- Modify: `src/data/platform.ts:138-143,164,174,220,242`
- Modify: `src/lib/profile.ts` (`ProfileFields`, `UsersRow`, `rowToProfile`, `profileToRow`)
- Modify: `src/context/AppStore.tsx:11,110-130,767,994,1285-1304`
- Modify: `src/screens/customer/Bookings.tsx:839,919`
- Modify: `src/screens/customer/CleanerDetail.tsx:81,166`

- [ ] **Step 1: `platform.ts` — customer kind module state**

After `setCustomerPro` (line 143) add:

```ts
// Signed-in customer's account kind (business when users.business_customer is set).
let customerKind: AccountKind = "residential";
export function setCustomerKind(kind: AccountKind): void {
  customerKind = kind;
}
```

Then change the default parameter in `commissionRate` (164), `regularCommissionRate` (174), `nextCommissionTier` (220) and `priceJob` (242) from

```ts
  accountKind: AccountKind = "residential",
```
to
```ts
  accountKind: AccountKind = customerKind,
```
Default parameters are evaluated on each call, so they pick up the current value.

- [ ] **Step 2: Remove the explicit `"residential"` arguments**

Replace `"residential"` with `undefined` in these five calls so they fall back to the default:
- `src/context/AppStore.tsx:994`: `priceJob(basePay, undefined, customerMonthHours(acct.bookings, date))`
- `src/screens/customer/Bookings.tsx:839`: `priceJob(+(rate * duration).toFixed(2), undefined, monthHrs(date))`
- `src/screens/customer/Bookings.tsx:919`: `priceJob(subtotal, undefined, monthHrs(date))`
- `src/screens/customer/CleanerDetail.tsx:81`: `priceJob(pay, undefined, mHrs)`
- `src/screens/customer/CleanerDetail.tsx:166`: `priceJob(basePay, undefined, mHrs)`

Verify that none are left: Grep `"residential"` in `src` should match only `platform.ts` (the type and the `let customerKind` initial value).

- [ ] **Step 3: `profile.ts` — map the new columns**

In `ProfileFields` add:
```ts
  businessCustomer?: { companyName: string; vatNo?: string } | null;
  accountKind?: "customer" | "staff";   // read-only (server sets it)
```
Change `launchSide` to `"customer" | "agent" | "business" | "ask"`.

In `UsersRow` add:
```ts
  business_customer?: { company_name?: string; vat_no?: string | null } | null;
  account_kind?: string | null;
```

In `rowToProfile` add:
```ts
    businessCustomer: row.business_customer?.company_name
      ? { companyName: row.business_customer.company_name, vatNo: row.business_customer.vat_no ?? undefined }
      : null,
    accountKind: row.account_kind === "staff" ? "staff" : "customer",
```

In `profileToRow` add (never write `accountKind`; the server owns it):
```ts
  if (patch.businessCustomer !== undefined) {
    out.business_customer = patch.businessCustomer
      ? { company_name: patch.businessCustomer.companyName.trim(), vat_no: patch.businessCustomer.vatNo?.trim() || null }
      : null;
  }
```
If `out` is typed so that it rejects the new key, add `business_customer` to that type the same way `launch_side` is declared.

- [ ] **Step 4: `AppStore.tsx` — account data + derivation**

1. Import (line 11): add `setCustomerKind` to the `../data/platform` import.
2. In `interface AccountData` (110–130) add:
   ```ts
   businessCustomer?: { companyName: string; vatNo?: string } | null;
   accountKind?: "customer" | "staff";
   ```
   Change `launchSide?: "customer" | "agent" | "ask"` to `launchSide?: "customer" | "agent" | "business" | "ask"`. Make the same change to the store type's `launchSide` / `setLaunchSide` (~465).
3. After `setCustomerPro(!!acct.pro);` (767) add:
   ```ts
   setCustomerKind(acct.businessCustomer ? "business" : "residential");
   ```
4. In the hydrate merge (1285–1304), after `pro: profile?.pro ?? base.pro,` add:
   ```ts
          businessCustomer: profile ? profile.businessCustomer ?? null : base.businessCustomer,
          accountKind: profile?.accountKind ?? base.accountKind,
   ```
5. Expose these in the store type and value (next to `referredByCode`, ~2946):
   ```ts
   // type
   businessCustomer: { companyName: string; vatNo?: string } | null;
   setBusinessCustomer: (b: { companyName: string; vatNo?: string } | null) => void;
   // value
   businessCustomer: acct.businessCustomer ?? null,
   setBusinessCustomer: (b) => { patchAcct({ businessCustomer: b }); writeProfile({ businessCustomer: b }); },
   ```

- [ ] **Step 5: Typecheck**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npx tsc --noEmit -p tsconfig.json`
Expected: no output.

- [ ] **Step 6: Verify the server and client agree on the tier**

Run:
```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && node C:/Users/schrysostomou/.claude/scripts/sb_sql.mjs -e "select commission_tiers->'business' biz, commission_tiers->'residential' res from platform_settings where id=1" 2>/dev/null
```
Expected: `biz` = `[{"id":"biz-base","rate":0,"minMonthlyHours":0}]`. The client reads the same `commissionTiers.business` through `getConfig()`, so a business customer sees a 0 % fee on both sides.

- [ ] **Step 7: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add src/data/platform.ts src/lib/profile.ts src/context/AppStore.tsx src/screens/customer/Bookings.tsx src/screens/customer/CleanerDetail.tsx && git commit -m "feat: price business customers on the business commission tier" && git push
```

---

### Task 3: Business customer at signup + in My details

**Files:**
- Modify: `src/screens/Login.tsx:173-186,310-324`
- Modify: `src/context/AppStore.tsx:334,1369-1394`
- Modify: `src/components/DetailsModal.tsx`
- Modify: `src/screens/customer/Account.tsx:1129-1136`

- [ ] **Step 1: Store `signup` accepts business details**

In the store type (line 334) change `signup` to:
```ts
  signup: (email: string, password: string, name: string, phone?: string, referredByCode?: string,
    business?: { companyName: string; vatNo?: string } | null) => Promise<{ error?: string }>;
```

In `doSignup` (1369):
1. Add the sixth parameter `business?: { companyName: string; vatNo?: string } | null` to the signature.
2. Replace the seed line (1378) with:
   ```ts
   const biz = business?.companyName.trim() ? { companyName: business.companyName.trim(), vatNo: business.vatNo?.trim() || undefined } : null;
   setAccounts((p) => ({ ...p, [uid]: { ...emptyAccount(name || "New user", code, false, phone?.trim() || ""), businessCustomer: biz } }));
   ```
3. In the `users` update object (1388–1391) add:
   ```ts
   business_customer: biz ? { company_name: biz.companyName, vat_no: biz.vatNo ?? null } : null,
   ```

- [ ] **Step 2: Login — the switch and two fields**

In `Login.tsx` add state next to `name` / `surname`:
```ts
const [isBiz, setIsBiz] = useState(false);
const [bizName, setBizName] = useState("");
const [bizVat, setBizVat] = useState("");
```

In `submit()`, inside `if (mode === "up") {`, after the name check (178) add:
```ts
      if (isBiz && !bizName.trim()) { setErr(t("Enter your company name.")); return; }
```
and change the signup call (185) to:
```ts
      ? await signup(email, password, fullName, "", refCode || undefined, isBiz ? { companyName: bizName, vatNo: bizVat } : null)
```

In the sign-up block, replace `<div style={{ height: 10 }} />` at line 322 (the spacer straight after the name/surname row) with:
```tsx
                <div style={{ height: 10 }} />
                <div className="row between" role="switch" aria-checked={isBiz} tabIndex={0} data-testid="su-biz-switch"
                  onClick={() => setIsBiz((v) => !v)}
                  onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setIsBiz((v) => !v); } }}
                  style={{ cursor: "pointer" }}>
                  <b style={{ fontSize: 14 }}>{t("Signing up for a business?")}</b>
                  <div className={"switch" + (isBiz ? " on" : "")}><div className="switch__dot" /></div>
                </div>
                {isBiz && (
                  <>
                    <div style={{ height: 10 }} />
                    <label className="flabel" htmlFor="su-biz-name">{t("Company name")}</label>
                    <input id="su-biz-name" className="input" autoComplete="organization" value={bizName} onChange={(e) => setBizName(e.target.value)} />
                    <div style={{ height: 10 }} />
                    <label className="flabel" htmlFor="su-biz-vat">{t("VAT number (optional)")}</label>
                    <input id="su-biz-vat" className="input" value={bizVat} onChange={(e) => setBizVat(e.target.value)} />
                  </>
                )}
                <div style={{ height: 10 }} />
```

- [ ] **Step 3: DetailsModal — "Business" row**

In `src/components/DetailsModal.tsx`:
1. `type Editing = null | "phone" | "password" | "business";`
2. Add two props (to both the destructuring and the type):
   ```ts
   business: { companyName: string; vatNo?: string } | null;
   onSaveBusiness: (b: { companyName: string; vatNo?: string } | null) => void;
   ```
3. Add drafts after `phoneDraft`:
   ```ts
   const [bizName, setBizName] = useState(business?.companyName ?? "");
   const [bizVat, setBizVat] = useState(business?.vatNo ?? "");
   ```
4. Directly after the PHONE block (after line 103) insert:
   ```tsx
        {/* BUSINESS — books on the business commission tier */}
        {editing === "business" ? (
          <div className="card">
            <div className="label">{t("Company name")}</div>
            <input className="input" value={bizName} onChange={(e) => setBizName(e.target.value)} autoFocus />
            <div className="label">{t("VAT number (optional)")}</div>
            <input className="input" value={bizVat} onChange={(e) => setBizVat(e.target.value)} />
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button className="btn sm secondary grow" onClick={() => setEditing(null)}>{t("Cancel")}</button>
              <button className="btn sm grow" disabled={!bizName.trim()} style={{ opacity: bizName.trim() ? 1 : 0.5 }}
                onClick={() => { onSaveBusiness({ companyName: bizName.trim(), vatNo: bizVat.trim() || undefined }); setEditing(null); }}>{t("Save")}</button>
            </div>
            {business && (
              <button className="btn sm secondary" style={{ marginTop: 8 }}
                onClick={() => { onSaveBusiness(null); setBizName(""); setBizVat(""); setEditing(null); }}>{t("I don't book for a business")}</button>
            )}
          </div>
        ) : (
          <DetailRow label={t("Business")}
            value={business ? business.companyName + (business.vatNo ? ` · ${business.vatNo}` : "") : t("Not set")}
            onEdit={() => { setBizName(business?.companyName ?? ""); setBizVat(business?.vatNo ?? ""); setEditing("business"); }} />
        )}
   ```

- [ ] **Step 4: Account passes the props**

In `Account.tsx` add `businessCustomer, setBusinessCustomer` to the `useStore()` destructuring and change the `<DetailsModal ... />` call (1129–1136) to:
```tsx
<DetailsModal email={userEmail} phone={userPhone} business={businessCustomer} onSaveBusiness={setBusinessCustomer}
  onClose={() => setEditProfile(false)} onSavePhone={setUserPhone} onChangePassword={changePassword} />
```

- [ ] **Step 5: Typecheck**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npx tsc --noEmit -p tsconfig.json`
Expected: no output.

- [ ] **Step 6: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add src/screens/Login.tsx src/context/AppStore.tsx src/components/DetailsModal.tsx src/screens/customer/Account.tsx && git commit -m "feat: business customer option at signup and in My details" && git push
```

---

### Task 4: Company state (`company.ts` + store)

**Files:**
- Modify: `src/types.ts:1`
- Create: `src/lib/company.ts`
- Modify: `src/context/AppStore.tsx` (inFeed ~201, AccountData, store type ~463, hydrate 1176-1184 / 1285-1317 / 1344-1348, realtime ~1854-1867, value ~2956)
- Modify: `src/components/NotificationBell.tsx:57-84,102`

- [ ] **Step 1: Role**

`src/types.ts:1`:
```ts
export type Role = "customer" | "agent" | "business";
```

- [ ] **Step 2: Create `src/lib/company.ts`**

```ts
export type CompanyStatus = "setup" | "review" | "approved" | "changes_requested" | "suspended";

export interface CompanyRateCard { weekday?: number; weekend?: number }
export interface CompanyPayout { iban: string; holder: string }

export interface Company {
  id: string;
  legalName: string;
  displayName: string;
  regNo?: string;
  vatNo?: string;
  logoUrl?: string;
  cities: string[];
  rateCard: CompanyRateCard;
  payout?: CompanyPayout | null;
  insuranceUrl?: string;
  status: CompanyStatus;
  reviewNote?: string;
  commissionOverride?: number | null;
  approvedAt?: string;
}

export interface CompanyRow {
  id: string;
  owner_id: string;
  legal_name: string;
  display_name: string;
  reg_no: string | null;
  vat_no: string | null;
  logo_url: string | null;
  cities: string[] | null;
  rate_card: CompanyRateCard | null;
  payout: CompanyPayout | null;
  insurance_url: string | null;
  status: CompanyStatus;
  review_note: string | null;
  commission_override: number | string | null;
  approved_at: string | null;
}

export function rowToCompany(r: CompanyRow): Company {
  return {
    id: r.id,
    legalName: r.legal_name ?? "",
    displayName: r.display_name ?? "",
    regNo: r.reg_no ?? undefined,
    vatNo: r.vat_no ?? undefined,
    logoUrl: r.logo_url ?? undefined,
    cities: r.cities ?? [],
    rateCard: r.rate_card ?? {},
    payout: r.payout ?? null,
    insuranceUrl: r.insurance_url ?? undefined,
    status: r.status,
    reviewNote: r.review_note ?? undefined,
    commissionOverride: r.commission_override == null ? null : Number(r.commission_override),
    approvedAt: r.approved_at ?? undefined,
  };
}

// Only owner-editable columns. status/review_note/commission_override/approved_at are
// set by the server (companies_guard ignores client writes to them).
export function companyToRow(p: Partial<Company>): Partial<CompanyRow> {
  const o: Partial<CompanyRow> = {};
  if (p.legalName !== undefined) o.legal_name = p.legalName.trim();
  if (p.displayName !== undefined) o.display_name = p.displayName.trim();
  if (p.regNo !== undefined) o.reg_no = p.regNo.trim() || null;
  if (p.vatNo !== undefined) o.vat_no = p.vatNo.trim() || null;
  if (p.logoUrl !== undefined) o.logo_url = p.logoUrl || null;
  if (p.cities !== undefined) o.cities = p.cities;
  if (p.rateCard !== undefined) o.rate_card = p.rateCard;
  if (p.payout !== undefined) o.payout = p.payout;
  if (p.insuranceUrl !== undefined) o.insurance_url = p.insuranceUrl || null;
  return o;
}

export const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

export function companyChecklist(c: Company) {
  return {
    details: !!c.legalName.trim() && !!c.displayName.trim(),
    logo: !!c.logoUrl,
    cities: c.cities.length > 0,
    rates: (c.rateCard.weekday ?? 0) > 0 && (c.rateCard.weekend ?? 0) > 0,
    payout: !!c.payout && IBAN_RE.test(c.payout.iban) && !!c.payout.holder.trim(),
    insurance: !!c.insuranceUrl,                       // optional
  };
}

export function companyReady(c: Company): boolean {
  const k = companyChecklist(c);
  return k.details && k.logo && k.cities && k.rates && k.payout;
}
```

- [ ] **Step 3: AccountData + store type**

1. Import: `import { type Company, type CompanyRow, rowToCompany, companyToRow } from "../lib/company";`
2. `interface AccountData` gets `company?: Company | null;`
3. In the store type after `submitForReview` (~463) add:
   ```ts
   company: Company | null;
   companyUnlocked: boolean;                       // approved (or approved before and not suspended)
   registerCompany: () => Promise<{ error?: string }>;
   saveCompany: (patch: Partial<Company>) => Promise<{ error?: string }>;
   submitCompany: () => Promise<{ error?: string }>;
   ```
4. After `agentUnlocked` (772) add:
   ```ts
   const company = acct.company ?? null;
   const companyUnlocked = !!company && company.status !== "suspended" && (company.status === "approved" || !!company.approvedAt);
   ```

- [ ] **Step 4: Hydrate**

1. Between the consents fetch (ends ~1182) and the addresses block (~1184) add:
   ```ts
       let company: Company | null | undefined;
       try {
         const { data } = await supabase.from("companies").select("*").eq("owner_id", uid).maybeSingle();
         company = data ? rowToCompany(data as CompanyRow) : null;
       } catch { /* keep cached */ }
   ```
2. In the merge (1285–1317) add `company: company !== undefined ? company : base.company,`
3. In the launch block (1344–1348) add a branch before `else if (pref === "customer")`:
   ```ts
       else if (pref === "business" && company && company.status !== "suspended" && (company.status === "approved" || company.approvedAt)) setRole("business");
   ```

- [ ] **Step 5: Realtime**

In the realtime channel (~1854–1867), after the consents `.on(...)`, add:
```ts
      .on("postgres_changes", { event: "*", schema: "public", table: "companies", filter: `owner_id=eq.${uid}` },
        (p) => { if (p.new && (p.new as CompanyRow).id) patchAcct({ company: rowToCompany(p.new as CompanyRow) }); })
```
Use the same `uid` variable and the same `patchAcct` the other `.on` handlers in that channel use. If those handlers call a different setter, use that one.

- [ ] **Step 6: Store value**

After `submitForReview` in the value (~2971) add:
```ts
    company,
    companyUnlocked,
    registerCompany: async () => {
      if (company) return {};
      if (!isRealUser) {
        patchAcct({ company: { id: "demo-company", legalName: "", displayName: userName, cities: [], rateCard: {}, status: "setup" } });
        return {};
      }
      const { data, error } = await supabase.from("companies")
        .insert({ owner_id: currentKey, display_name: userName }).select("*").single();
      if (error) return { error: error.message };
      patchAcct({ company: rowToCompany(data as CompanyRow) });
      return {};
    },
    saveCompany: async (patch) => {
      if (!company) return { error: t("Register your company first.") };
      patchAcct({ company: { ...company, ...patch } });
      if (!isRealUser) return {};
      const { error } = await supabase.from("companies").update(companyToRow(patch)).eq("id", company.id);
      return error ? { error: error.message } : {};
    },
    submitCompany: async () => {
      if (!company) return { error: t("Register your company first.") };
      if (!isRealUser) {
        patchAcct({ company: { ...company, status: "review" } });
        const key = currentKey;
        setTimeout(() => setAccounts((p) => {
          const a = p[key]; if (!a?.company) return p;
          return { ...p, [key]: { ...a, company: { ...a.company, status: "approved", approvedAt: new Date().toISOString() } } };
        }), 2500);
        return {};
      }
      const { error } = await supabase.from("companies").update({ status: "review" }).eq("id", company.id);
      if (error) return { error: error.message };
      patchAcct({ company: { ...company, status: "review", reviewNote: undefined } });
      return {};
    },
```
`userName` is the name the store already exposes as `userName`. If the local variable has a different name in scope, use that.

- [ ] **Step 7: Role guard for suspended companies**

Next to the existing `agentUnlocked` guard effect in `AppStore` (search `role === "agent" && !agentUnlocked`; if it exists only in `App.tsx`, skip this step, because Task 7 adds it there):
```ts
  if (role === "business" && !companyUnlocked) setRole("customer");
```

- [ ] **Step 8: Notifications on the business side**

Owner notifications are written with audience `"customer"` (there is no `"business"` audience). The bell must therefore treat the business role as the customer feed.

1. `AppStore.tsx` `inFeed` (~201):
   ```ts
   function inFeed(role: Role, n: { audience: string; kind: string }): boolean {
     const aud = role === "business" ? "customer" : role;
     return (n.audience === aud || n.kind === "broadcast") && !bellHidesForAgent(role, n.kind);
   }
   ```
2. `src/components/NotificationBell.tsx`: below the `useStore()` line (57) add
   ```ts
   const aud = role === "business" ? "customer" : role;
   ```
   then replace `markNotificationsRead(role)` (66) with `markNotificationsRead(aud)` and `clearNotifications(role)` (102) with `clearNotifications(aud)`. In `openNotif` change line 72 to
   ```ts
   nav(role === "agent" ? "/agent/jobs" : role === "business" ? "/business/jobs" : "/book");
   ```
   and make the `else` branch (79–84) business-aware:
   ```ts
   } else if (role === "business") {
     nav("/business/jobs");
   } else {
   ```
   (keep the existing customer body inside the final `else`).

- [ ] **Step 9: Typecheck**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npx tsc --noEmit -p tsconfig.json`
Expected: errors only where `role` is compared exhaustively. The `"business"` role isn't wired until Task 7, so fix any `Record<Role, …>` maps by adding a `business` key that mirrors `customer`. Re-run until clean.

- [ ] **Step 10: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add src/types.ts src/lib/company.ts src/context/AppStore.tsx src/components/NotificationBell.tsx && git commit -m "feat: company state, register/save/submit in the store" && git push
```

---

### Task 5: Register company + company setup checklist

**Files:**
- Modify: `src/lib/supabase.ts:38-47`
- Create: `src/screens/business/CompanySetup.tsx`
- Create: `src/screens/business/RegisterCompany.tsx`

Both screens copy the look of `src/components/CleanerSetup.tsx` / `BecomeCleaner.tsx` (same CSS classes: `setupscreen`, `setuphead`, `setupring`, `setupnote`, `setsteps`, `setstep`, `setupfoot`, `photochoice`, `citychips`). No new CSS in this task.

- [ ] **Step 1: Private bucket for company documents**

In `src/lib/supabase.ts` replace lines 38–47 (comment + `priv` line) with:
```ts
// Upload a photo under <uid>/<folder>/. ID, dispute evidence and company
// documents go to the private `evidence` bucket and come back as a signed URL;
// everything else (profile photos, job proofs, company logos) stays in the
// public `proofs` bucket.
export async function uploadUserFile(folder: string, file: Blob, name: string): Promise<{ url: string; path: string }> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) throw new Error("Please sign in first.");
  ({ file, name } = await shrinkImage(file, name));
  const path = `${uid}/${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${name.replace(/[^\w.]+/g, "_")}`;
  const priv = folder === "id" || folder === "dispute" || folder === "company-docs";
```
No storage SQL is needed. The existing `proofs` / `evidence` policies only require the first path folder to be `auth.uid()`, and `shrinkImage` passes PDFs through untouched.

- [ ] **Step 2: Create `src/screens/business/CompanySetup.tsx`**

```tsx
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Building2, Camera, ChevronRight, Euro, EyeOff, FileText, Image as ImageIcon, MapPin, ShieldCheck, Wallet, X } from "lucide-react";
import { useStore } from "../../context/AppStore";
import { uploadUserFile } from "../../lib/supabase";
import { CY_CITIES } from "../../data/addressPresets";
import { IBAN_RE, companyChecklist, companyReady, type Company } from "../../lib/company";
import { t } from "../../lib/i18n";

type Editor = null | "details" | "logo" | "cities" | "rates" | "payout" | "insurance";

function DoneTick() {
  return (
    <span className="donetick" aria-label={t("Done")}>
      <svg viewBox="0 0 24 24" width="24" height="24" role="img">
        <path d="M12 1.5 15 4l3.7-.3 1.2 3.5L23 9.4l-1.5 3.4L23 16.2l-3.1 2.2-1.2 3.5L15 21.6 12 24l-3-2.4-3.7.3-1.2-3.5L1 16.2l1.5-3.4L1 9.4l3.1-2.2L5.3 3.7 9 4Z" fill="currentColor" />
        <path d="M8.6 12.4 11 14.8l4.6-5.2" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function Sheet({ title, onClose, children, compact }: { title: string; onClose: () => void; children: ReactNode; compact?: boolean }) {
  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className={compact ? "modal" : "modal tall"} onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 14 }}>
          <b style={{ fontSize: 16 }}>{title}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const RING = 2 * Math.PI * 30;

export default function CompanySetup({ onClose }: { onClose: () => void }) {
  const { company, saveCompany, submitCompany, setRole } = useStore();
  const [editor, setEditor] = useState<Editor>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitErr, setSubmitErr] = useState("");
  const logoInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);

  // drafts, re-seeded each time a sheet opens
  const [legal, setLegal] = useState("");
  const [display, setDisplay] = useState("");
  const [regNo, setRegNo] = useState("");
  const [vatNo, setVatNo] = useState("");
  const [wkday, setWkday] = useState("");
  const [wkend, setWkend] = useState("");
  const [holder, setHolder] = useState("");
  const [iban, setIban] = useState("");

  // close + jump into Business mode the moment the admin approves (review -> approved),
  // but stay open when an already-approved owner opens this screen to edit details
  const prevStatus = useRef(company?.status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = company?.status;
    if (was === "review" && company?.status === "approved") { onClose(); setRole("business"); }
  }, [company?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!company) return null;
  const c = company;
  const k = companyChecklist(c);
  const ready = companyReady(c);
  const st = c.status;
  const inReview = st === "review";
  const approved = st === "approved";
  const suspended = st === "suspended";

  function open(e: Exclude<Editor, null>) {
    setErr("");
    if (e === "details") { setLegal(c.legalName); setDisplay(c.displayName); setRegNo(c.regNo ?? ""); setVatNo(c.vatNo ?? ""); }
    if (e === "rates") { setWkday(c.rateCard.weekday ? String(c.rateCard.weekday) : ""); setWkend(c.rateCard.weekend ? String(c.rateCard.weekend) : ""); }
    if (e === "payout") { setHolder(c.payout?.holder ?? ""); setIban(c.payout?.iban ?? ""); }
    setEditor(e);
  }

  async function save(patch: Partial<Company>) {
    setErr(""); setBusy(true);
    const res = await saveCompany(patch);
    setBusy(false);
    if (res.error) { setErr(res.error); return; }
    setEditor(null);
  }

  async function onFilePicked(e: ChangeEvent<HTMLInputElement>, folder: "company-logo" | "company-docs") {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setErr(""); setBusy(true);
    try {
      const { url } = await uploadUserFile(folder, f, f.name);
      const res = await saveCompany(folder === "company-logo" ? { logoUrl: url } : { insuranceUrl: url });
      if (res.error) setErr(res.error);
      else setEditor(null);
    } catch (er) {
      setErr((er as Error).message || t("Upload failed."));
    } finally {
      setBusy(false);
    }
  }

  function toggleCity(city: string) {
    const cities = c.cities.includes(city) ? c.cities.filter((x) => x !== city) : [...c.cities, city];
    void saveCompany({ cities });
  }

  const ibanClean = iban.replace(/\s+/g, "").toUpperCase();
  const ibanOk = IBAN_RE.test(ibanClean);
  const wkdayN = Number(wkday.replace(",", "."));
  const wkendN = Number(wkend.replace(",", "."));
  const ratesOk = wkdayN > 0 && wkendN > 0;

  const steps: { key: string; label: string; sub: string; icon: ReactNode; done: boolean; open: () => void }[] = [
    { key: "details", label: t("Company details"), icon: <Building2 size={18} />, done: k.details,
      sub: k.details ? c.legalName : t("Legal name, display name, registration"), open: () => open("details") },
    { key: "logo", label: t("Logo"), icon: <Camera size={18} />, done: k.logo,
      sub: k.logo ? t("Added") : t("Shown to customers next to your cleaners"), open: () => open("logo") },
    { key: "cities", label: t("Cities served"), icon: <MapPin size={18} />, done: k.cities,
      sub: k.cities ? c.cities.join(", ") : t("Where your team works"), open: () => open("cities") },
    { key: "rates", label: t("Team rate card"), icon: <Euro size={18} />, done: k.rates,
      sub: k.rates ? t("€{a}/h weekday · €{b}/h weekend", { a: String(c.rateCard.weekday), b: String(c.rateCard.weekend) }) : t("Default hourly price for your staff"), open: () => open("rates") },
    { key: "payout", label: t("Payout bank details"), icon: <Wallet size={18} />, done: k.payout,
      sub: k.payout && c.payout ? `${c.payout.holder} · ••••${c.payout.iban.slice(-4)}` : t("Where we send your company's earnings"), open: () => open("payout") },
    { key: "insurance", label: t("Insurance (optional)"), icon: <FileText size={18} />, done: k.insurance,
      sub: k.insurance ? t("Uploaded") : t("Public liability certificate"), open: () => open("insurance") },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const nextKey = steps.find((s) => !s.done)?.key;

  async function submit() {
    setSubmitErr(""); setSubmitBusy(true);
    const res = await submitCompany();
    setSubmitBusy(false);
    if (res.error) setSubmitErr(res.error);
  }

  const title = approved ? t("Your company")
    : suspended ? t("Company suspended")
    : inReview ? t("Application sent")
    : st === "changes_requested" ? t("A few changes needed")
    : ready ? t("Ready to submit")
    : t("Set up your company");

  const ui = (
    <div className="setupscreen" role="dialog" aria-modal="true" aria-label={t("Company setup")}>
      <div className="setupscreen__top"><button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button></div>
      <div className="setuphead">
        <div className="setuphead__txt">
          <div className="setuphead__eyebrow">{t("Company setup")}</div>
          <div className="setuphead__title">{title}</div>
        </div>
        <div className={"setupring" + (doneCount === steps.length ? " is-full" : "")} role="img" aria-label={t("{done} of {total}", { done: doneCount, total: steps.length })}>
          <svg viewBox="0 0 68 68" width="68" height="68">
            <circle className="setupring__track" cx="34" cy="34" r="30" fill="none" strokeWidth="6" />
            <circle className="setupring__fill" cx="34" cy="34" r="30" fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={RING} strokeDashoffset={RING * (1 - doneCount / steps.length)} />
          </svg>
          <span className="setupring__t"><b>{doneCount}/{steps.length}</b><small>{t("steps")}</small></span>
        </div>
      </div>

      {inReview ? (
        <div className="card setupscreen__review">
          <div className="reviewspin" />
          <b style={{ display: "block", marginTop: 12, fontSize: 16 }}>{t("Under review")}</b>
          <p className="sub" style={{ marginTop: 4 }}>{t("We'll notify you once your company is approved.")}</p>
        </div>
      ) : suspended ? (
        <div className="setupnote setupnote--changes"><span className="setupnote__ic"><AlertCircle size={16} /></span><div><b>{t("Suspended")}</b>{c.reviewNote || t("Your company is paused. Contact support to resolve this.")}</div></div>
      ) : st === "changes_requested" ? (
        <div className="setupnote setupnote--changes"><span className="setupnote__ic"><AlertCircle size={16} /></span><div><b>{t("Changes requested")}</b>{c.reviewNote}</div></div>
      ) : approved ? (
        <div className="setupnote"><span className="setupnote__ic"><ShieldCheck size={16} /></span><div><b>{t("Approved")}</b>{t("Changes you make here apply straight away.")}</div></div>
      ) : (
        <div className="setupnote"><span className="setupnote__ic"><EyeOff size={16} /></span><div><b>{t("Not visible yet")}</b>{t("Customers can't see your team until your company is approved.")}</div></div>
      )}

      <div className="card setsteps">
        {steps.map((s, i) => (
          <button key={s.key} type="button" onClick={s.open} style={{ animationDelay: `${80 + i * 35}ms` }}
            className={"setstep" + (s.done ? " is-done" : "") + (!inReview && !approved && s.key === nextKey ? " is-next" : "")}>
            <span className="setstep__ic">{s.icon}</span>
            <span className="setstep__txt"><span className="setstep__label">{s.label}</span><span className="setstep__sub">{s.sub}</span></span>
            <span className="setstep__end">{s.done ? <DoneTick /> : <ChevronRight size={18} />}</span>
          </button>
        ))}
      </div>

      <div className="setupfoot">
        {submitErr && <div className="loginerr" style={{ marginBottom: 10 }}>{submitErr}</div>}
        {(st === "setup" || st === "changes_requested") && (
          <>
            <button className="btn agent" disabled={!ready || submitBusy} onClick={submit}>{submitBusy ? t("Submitting…") : t("Submit for review")}</button>
            <div style={{ height: 8 }} />
          </>
        )}
        <button className="btn secondary" onClick={onClose}>{st === "setup" || st === "changes_requested" ? t("Finish later") : t("Close")}</button>
      </div>

      {editor === "details" && (
        <Sheet title={t("Company details")} onClose={() => setEditor(null)}>
          <div className="label">{t("Legal name")}</div>
          <input className="input" value={legal} onChange={(e) => setLegal(e.target.value)} placeholder="Sparkle Cleaning Ltd" autoFocus />
          <div className="label">{t("Display name")}</div>
          <input className="input" value={display} onChange={(e) => setDisplay(e.target.value)} placeholder="Sparkle" />
          <div className="row" style={{ gap: 8 }}>
            <div className="grow">
              <div className="label">{t("Registration no.")}</div>
              <input className="input" value={regNo} onChange={(e) => setRegNo(e.target.value)} placeholder="HE 123456" />
            </div>
            <div className="grow">
              <div className="label">{t("VAT no.")}</div>
              <input className="input" value={vatNo} onChange={(e) => setVatNo(e.target.value)} placeholder="CY12345678X" />
            </div>
          </div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn" disabled={busy || !legal.trim() || !display.trim()}
            onClick={() => save({ legalName: legal, displayName: display, regNo, vatNo })}>{busy ? t("Saving…") : t("Save")}</button>
        </Sheet>
      )}

      {editor === "logo" && (
        <Sheet title={t("Logo")} onClose={() => setEditor(null)} compact>
          <input ref={logoInput} type="file" accept="image/*" hidden onChange={(e) => onFilePicked(e, "company-logo")} />
          {c.logoUrl && <img className="photochoice__prev" src={c.logoUrl} alt="" />}
          <button className="photochoice" disabled={busy} onClick={() => logoInput.current?.click()}>
            <span className="photochoice__ic"><ImageIcon size={18} /></span>
            <span>{busy ? t("Uploading…") : c.logoUrl ? t("Replace logo") : t("Choose logo")}</span>
          </button>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
        </Sheet>
      )}

      {editor === "cities" && (
        <Sheet title={t("Cities served")} onClose={() => setEditor(null)} compact>
          <div className="citychips">
            {CY_CITIES.map((city) => (
              <button key={city} type="button" className={"citychip" + (c.cities.includes(city) ? " active" : "")} onClick={() => toggleCity(city)}>{city}</button>
            ))}
          </div>
          <div style={{ height: 14 }} />
          <button className="btn" onClick={() => setEditor(null)}>{t("Done")}</button>
        </Sheet>
      )}

      {editor === "rates" && (
        <Sheet title={t("Team rate card")} onClose={() => setEditor(null)} compact>
          <p className="sub" style={{ marginTop: 0 }}>{t("Default hourly price for every staff member. You can override it per person later.")}</p>
          <div className="row" style={{ gap: 8 }}>
            <div className="grow">
              <div className="label">{t("Weekday €/h")}</div>
              <input className="input" inputMode="decimal" value={wkday} onChange={(e) => setWkday(e.target.value)} placeholder="15" />
            </div>
            <div className="grow">
              <div className="label">{t("Weekend €/h")}</div>
              <input className="input" inputMode="decimal" value={wkend} onChange={(e) => setWkend(e.target.value)} placeholder="18" />
            </div>
          </div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn" disabled={busy || !ratesOk} onClick={() => save({ rateCard: { weekday: wkdayN, weekend: wkendN } })}>{busy ? t("Saving…") : t("Save")}</button>
        </Sheet>
      )}

      {editor === "payout" && (
        <Sheet title={t("Payout bank details")} onClose={() => setEditor(null)} compact>
          <div className="label">{t("Account holder name")}</div>
          <input className="input" value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Sparkle Cleaning Ltd" />
          <div className="label">{t("IBAN")}</div>
          <input className="input" value={iban} onChange={(e) => setIban(e.target.value)} placeholder="CY00 0000 0000 0000 0000 0000 0000" autoCapitalize="characters" />
          {iban.trim() && !ibanOk && <div className="loginerr" style={{ marginTop: 8 }}>{t("That IBAN doesn't look right.")}</div>}
          <div className="note" style={{ marginTop: 12 }}>{t("Company earnings are paid to this account weekly.")}</div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn" disabled={busy || !ibanOk || !holder.trim()}
            onClick={() => save({ payout: { iban: ibanClean, holder: holder.trim() } })}>{busy ? t("Saving…") : t("Save")}</button>
        </Sheet>
      )}

      {editor === "insurance" && (
        <Sheet title={t("Insurance (optional)")} onClose={() => setEditor(null)} compact>
          <p className="sub" style={{ marginTop: 0 }}>{t("Upload your public liability certificate. Only our team can see it.")}</p>
          <input ref={docInput} type="file" accept="image/*,application/pdf" hidden onChange={(e) => onFilePicked(e, "company-docs")} />
          <button className="photochoice" disabled={busy} onClick={() => docInput.current?.click()}>
            <span className="photochoice__ic"><FileText size={18} /></span>
            <span>{busy ? t("Uploading…") : c.insuranceUrl ? t("Replace document") : t("Upload document")}</span>
          </button>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
        </Sheet>
      )}
    </div>
  );

  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}
```

Notes:
- If `t()` rejects numbers in its interpolation map, the `{done}/{total}` call above matches CleanerSetup exactly, so it is fine. The rate-card subtitle passes strings on purpose.
- Before writing, check that `.photochoice__prev`, `.photochoice`, `.citychip` and `.citychips` exist in `src/theme.css` (they are used by CleanerSetup): `grep -n "photochoice\|citychip" src/theme.css`.

- [ ] **Step 3: Create `src/screens/business/RegisterCompany.tsx`**

```tsx
import { useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../../context/AppStore";
import { APP_NAME } from "../../data/brand";
import { CLEANER_DOC_IDS } from "../../data/legal";
import ConsentGate from "../../components/ConsentGate";
import CompanySetup from "./CompanySetup";
import { t } from "../../lib/i18n";

type Step = "intro" | "consent" | "setup";

export default function RegisterCompany({ onClose }: { onClose: () => void }) {
  const { company, hasAcceptedCurrent, recordConsent, registerCompany } = useStore();
  const [step, setStep] = useState<Step>(company ? "setup" : "intro");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function create() {
    setErr(""); setBusy(true);
    const res = await registerCompany();
    setBusy(false);
    if (res.error) { setErr(res.error); setStep("intro"); return; }
    setStep("setup");
  }

  function next() {
    if (hasAcceptedCurrent(CLEANER_DOC_IDS)) void create();
    else setStep("consent");
  }

  if (step === "setup") return <CompanySetup onClose={onClose} />;

  let ui;
  if (step === "consent") {
    ui = (
      <ConsentGate
        title={t("Service Provider Agreement")}
        intro={t("Your company joins as an independent service provider and vouches for the staff it adds. Please read and accept before continuing.")}
        docIds={CLEANER_DOC_IDS}
        confirmLabel={t("I agree, register my company")}
        onCancel={onClose}
        onConfirm={() => { recordConsent(CLEANER_DOC_IDS); void create(); }}
      />
    );
  } else {
    ui = (
      <div className="modal__backdrop" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div style={{ textAlign: "center", marginBottom: 8 }}><b style={{ fontSize: 18 }}>{t("Register your cleaning company")}</b></div>
          <p className="sub" style={{ textAlign: "center" }}>{t("Bring your team to {app}. Customers book your cleaners, you run the schedule.", { app: APP_NAME })}</p>
          <div className="actfeat"><div><b>{t("Your team, one account")}</b><div className="tiny muted">{t("Invite staff by email. They get a work-only app.")}</div></div></div>
          <div className="actfeat"><div><b>{t("You stay in control")}</b><div className="tiny muted">{t("Set schedules, approve changes, reassign jobs.")}</div></div></div>
          <div className="actfeat"><div><b>{t("Your brand on every booking")}</b><div className="tiny muted">{t("Customers see each cleaner with your company badge.")}</div></div></div>
          <div className="actfeat"><div><b>{t("One weekly payout")}</b><div className="tiny muted">{t("All your team's earnings go to the company account.")}</div></div></div>
          <div className="note" style={{ marginTop: 14 }}>{t("We review every company before its team goes live.")}</div>
          {err && <div className="loginerr" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ height: 14 }} />
          <button className="btn agent" disabled={busy} onClick={next}>{busy ? t("Creating…") : t("Get started")}</button>
          <div style={{ height: 8 }} />
          <button className="btn secondary" onClick={onClose}>{t("Maybe later")}</button>
        </div>
      </div>
    );
  }

  const host = document.querySelector(".phone");
  return host ? createPortal(ui, host) : ui;
}
```

- [ ] **Step 4: Typecheck**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npx tsc --noEmit -p tsconfig.json`
Expected: no output. Errors about `setRole("business")` mean Task 4 Step 1 was skipped.

- [ ] **Step 5: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add src/lib/supabase.ts src/screens/business/CompanySetup.tsx src/screens/business/RegisterCompany.tsx && git commit -m "feat: register company intro + company setup checklist" && git push
```

---

### Task 6: Customer ⇄ Business toggle (AppBar) + Account entry points

**Files:**
- Modify: `src/components/AppBar.tsx`
- Modify: `src/screens/customer/Account.tsx`

The rule from the spec: one person is either an independent cleaner or a company owner, never both (the `companies_guard` trigger enforces it server-side). So the AppBar's second toggle button is **"Business"** when the user has a company and is not an agent, and the existing **"Agent"** button otherwise.

- [ ] **Step 1: Replace `src/components/AppBar.tsx`**

```tsx
import { useState } from "react";
import { useStore } from "../context/AppStore";
import NotificationBell from "./NotificationBell";
import BecomeCleaner from "./BecomeCleaner";
import CleanerSetup from "./CleanerSetup";
import CompanySetup from "../screens/business/CompanySetup";
import { t } from "../lib/i18n";

export default function AppBar() {
  const { role, setRole, agentActivated, agentUnlocked, agentProfile, accountOpen, openAccount, agentBadge, customerBadge, supportUnread,
    company, companyUnlocked } = useStore();
  const [becoming, setBecoming] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [companySetupOpen, setCompanySetupOpen] = useState(false);
  const agent = role === "agent";
  const biz = role === "business";
  const bizMode = !!company && !agentActivated;
  return (
    <div className="appbar">
      <div className="appbar__row">
        <button
          className={"profilebtn" + (accountOpen ? " active" : "")}
          onClick={openAccount}
          title={t("Account")}
          aria-label={t("Account")}
        >
          {agentProfile.photoUrl ? (
            <img className="profilebtn__img" src={agentProfile.photoUrl} alt={t("Account")} />
          ) : (
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c0-3.9 3.6-6.5 8-6.5s8 2.6 8 6.5" />
            </svg>
          )}
          {supportUnread > 0 && !accountOpen && <span className="notifbadge notifbadge--ondark">{supportUnread > 9 ? "9+" : supportUnread}</span>}
        </button>
        <div className="roletoggle">
          <button className={"roletoggle__cust" + (!agent && !biz ? " active" : "")} onClick={() => setRole("customer")}>
            <span>{t("Customer")}</span>
            {/* only when AWAY (agent/business view) — in customer view the Calendar pill shows it */}
            {(agent || biz) && customerBadge > 0 && <span className="notifbadge">{customerBadge > 9 ? "9+" : customerBadge}</span>}
          </button>
          {bizMode ? (
            <button className={"roletoggle__agent" + (biz ? " active agent" : "")}
              onClick={() => (companyUnlocked ? setRole("business") : setCompanySetupOpen(true))}>
              <span>{t("Business")}</span>
            </button>
          ) : (
            <button className={"roletoggle__agent" + (agent ? " active agent" : "")}
              onClick={() => (!agentActivated ? setBecoming(true) : agentUnlocked ? setRole("agent") : setSetupOpen(true))}>
              <span>{t("Agent")}</span>
              {/* Only surface the count here when the agent is AWAY (customer view).
                  On the agent side the Jobs pill already shows it, so showing both
                  would duplicate the number — one badge, on the side you're not in. */}
              {!agent && agentBadge > 0 && <span className="notifbadge">{agentBadge > 9 ? "9+" : agentBadge}</span>}
            </button>
          )}
        </div>
        <NotificationBell />
      </div>
      {becoming && <BecomeCleaner onClose={() => setBecoming(false)} />}
      {setupOpen && <CleanerSetup onClose={() => setSetupOpen(false)} />}
      {companySetupOpen && <CompanySetup onClose={() => setCompanySetupOpen(false)} />}
    </div>
  );
}
```

- [ ] **Step 2: Account — imports, store, state**

In `src/screens/customer/Account.tsx`:
1. Add `Building2` to the lucide import on line 3 (keep it alphabetical: after `Bell`).
2. Below the `DetailsModal` import (line 7) add:
   ```tsx
   import RegisterCompany from "../business/RegisterCompany";
   ```
3. In the `useStore()` destructure (181–195), after `supportUnread, openSupport,` add `company, companyUnlocked,`.
4. Next to `const [showProps, setShowProps] = useState(false);` (239) add:
   ```tsx
   const [companyOpen, setCompanyOpen] = useState(false);
   ```
   `RegisterCompany` already jumps straight to `CompanySetup` when a company exists (Task 5 Step 3), so one modal state covers both "register" and "manage".

- [ ] **Step 3: Account — company row**

At the top of the general group card (the `<div className="card setgroup acct-grp">` on line 1143), insert **before** the "My properties" row:

```tsx
        {/* COMPANY — register, or manage an existing one. Hidden for independent cleaners. */}
        {!agentActivated && (
          <div className="setrow setrow--tap" onClick={() => setCompanyOpen(true)}>
            <div className="setrow__main">
              <span className="setrow__ic"><Building2 size={17} /></span>
              {company ? (
                <div style={{ minWidth: 0 }}>
                  <div className="setrow__label">{company.displayName || t("Your company")}</div>
                  <div className="setrow__sub">
                    {company.status === "approved" ? t("Approved")
                      : company.status === "review" ? t("Under review")
                      : company.status === "changes_requested" ? t("Changes requested")
                      : company.status === "suspended" ? t("Suspended")
                      : t("Setup not finished")}
                  </div>
                </div>
              ) : (
                <span className="setrow__label">{t("Register your cleaning company")}</span>
              )}
            </div>
            <span className="dayrow__chev"><ChevronRight size={16} /></span>
          </div>
        )}
```

- [ ] **Step 4: Account — render the modal**

Directly above `{role === "agent" ? <>{cleanerSection}{customerSection}</> : <>{customerSection}{cleanerSection}</>}` (line 1139) add:

```tsx
      {companyOpen && <RegisterCompany onClose={() => setCompanyOpen(false)} />}
```

- [ ] **Step 5: Account — "Open on launch" offers Business**

Replace the settings launch block (1296–1308) with:

```tsx
              {(agentActivated || companyUnlocked) && (
                <div className="setrow">
                  <div className="setrow__main">
                    <span className="setrow__ic"><Smartphone size={17} /></span>
                    <span className="setrow__label">{t("Open on launch")}</span>
                  </div>
                  <div className="segmini">
                    {([
                      { v: "customer", t: t("Customer") },
                      agentActivated ? { v: "agent", t: t("Cleaner") } : { v: "business", t: t("Business") },
                    ] as const).map((o) => (
                      <button key={o.v} className={launchSide === o.v ? "active" : ""} onClick={() => setLaunchSide(o.v)}>{o.t}</button>
                    ))}
                  </div>
                </div>
              )}
```

If TypeScript complains that `setLaunchSide` does not accept `"business"`, Task 4 Step 1 (`launchSide` type) was skipped. Fix it there, not here.

- [ ] **Step 6: Typecheck**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npx tsc --noEmit -p tsconfig.json`
Expected: no output.

- [ ] **Step 7: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add src/components/AppBar.tsx src/screens/customer/Account.tsx && git commit -m "feat: business toggle in app bar + company row in account" && git push
```

---

### Task 7: Business tab bar, routes and placeholder screens

**Files:**
- Create: `src/screens/business/Jobs.tsx`, `src/screens/business/Calendar.tsx`, `src/screens/business/Team.tsx`
- Modify: `src/components/TabBar.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: Placeholder screens**

`src/screens/business/Jobs.tsx`:
```tsx
import Mascot, { PageHeader } from "../../components/Mascot";
import { t } from "../../lib/i18n";

export default function BusinessJobs() {
  return (
    <div className="pad">
      <PageHeader title={t("Team jobs")} scene="jobs" />
      <div className="emptyjobs">
        <Mascot mood="sleepy" size={96} style={{ marginBottom: 14 }} />
        <b style={{ fontSize: 16 }}>{t("No team jobs yet")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("Once your staff join, every booking for your team shows up here.")}</p>
      </div>
    </div>
  );
}
```

`src/screens/business/Calendar.tsx`:
```tsx
import Mascot, { PageHeader } from "../../components/Mascot";
import { t } from "../../lib/i18n";

export default function BusinessCalendar() {
  return (
    <div className="pad">
      <PageHeader title={t("Team calendar")} scene="calendar" />
      <div className="emptyjobs">
        <Mascot mood="sleepy" size={96} style={{ marginBottom: 14 }} />
        <b style={{ fontSize: 16 }}>{t("Nothing scheduled")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("Your team's schedules and bookings will appear here.")}</p>
      </div>
    </div>
  );
}
```

`src/screens/business/Team.tsx`:
```tsx
import Mascot, { PageHeader } from "../../components/Mascot";
import { t } from "../../lib/i18n";

export default function BusinessTeam() {
  return (
    <div className="pad">
      <PageHeader title={t("Team")} scene="hello" />
      <div className="emptyjobs">
        <Mascot mood="sleepy" size={96} style={{ marginBottom: 14 }} />
        <b style={{ fontSize: 16 }}>{t("Inviting staff is coming soon")}</b>
        <p className="sub" style={{ marginTop: 4, maxWidth: 240 }}>{t("You'll add your cleaners here by email. They'll get a work-only app.")}</p>
      </div>
    </div>
  );
}
```

Check `mood="sleepy"` is a valid `Mascot` mood (it is used in `src/screens/agent/Jobs.tsx:124`).

- [ ] **Step 2: TabBar — team icon**

In `src/components/TabBar.tsx`, add a case to the `Icon` switch **before** `default:` (line 39):

```tsx
    case "team": // Business team (two people)
      return filled
        ? <svg viewBox="0 0 24 24" width="24" height="24"><circle cx="9" cy="8" r="3.4" fill="currentColor" /><path d="M2.5 19.5c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6Z" fill="currentColor" /><circle cx="17" cy="8.8" r="2.7" fill="currentColor" /><path d="M16.6 13.4c2.8.2 4.9 2.3 4.9 5.6h-4.3" fill="currentColor" /></svg>
        : <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.4" /><path d="M2.5 19.5c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6Z" /><circle cx="17" cy="8.8" r="2.7" /><path d="M16.6 13.4c2.8.2 4.9 2.3 4.9 5.6h-4.3" /></svg>;
```

- [ ] **Step 3: TabBar — `businessContent()`**

After `agentContent()` (ends line 150) add:

```tsx
  function businessContent() {
    const jobsActive = isActive("/business/jobs");
    const calActive = isActive("/business/calendar");
    const msgActive = isActive("/messages");
    const teamActive = isActive("/business/team");
    // active tab index (Jobs=0, Calendar=1, Messages=2, Team=3)
    const activeIdx = teamActive ? 3 : msgActive ? 2 : calActive ? 1 : 0;
    const rel = (i: number) => i - activeIdx;
    return (
      <>
        <button data-rel={rel(0)} aria-current={jobsActive ? "page" : undefined} className={"wolt__pill wolt__pill--agent" + (jobsActive ? " active" : "") + popCls("b-jobs")}
          onClick={() => tap("b-jobs", () => (jobsActive ? scrollTop() : nav("/business/jobs")))}>
          <span className="ic"><Icon name="jobs" filled /></span>
          <span>{t("Jobs")}</span>
        </button>
        <button data-rel={rel(1)} aria-current={calActive ? "page" : undefined} className={"wolt__round" + (calActive ? " active" : "") + popCls("b-cal")} onClick={() => tap("b-cal", () => nav("/business/calendar"))} aria-label={t("Calendar")} title={t("Calendar")}>
          <span className="ic"><Icon name="calendar" filled={false} /></span>
        </button>
        <button data-rel={rel(2)} aria-current={msgActive ? "page" : undefined} className={"wolt__round wolt__round--badged" + (msgActive ? " active" : "") + popCls("b-msg")} onClick={() => tap("b-msg", () => nav("/messages"))} aria-label={t("Messages")} title={t("Messages")}>
          <span className="ic"><Icon name="messages" filled={false} /></span>
          {unreadMessages > 0 && <span className="notifbadge notifbadge--ondark">{unreadMessages > 9 ? "9+" : unreadMessages}</span>}
        </button>
        <button data-rel={rel(3)} aria-current={teamActive ? "page" : undefined} className={"wolt__round" + (teamActive ? " active" : "") + popCls("b-team")} onClick={() => tap("b-team", () => nav("/business/team"))} aria-label={t("Team")} title={t("Team")}>
          <span className="ic"><Icon name="team" filled={false} /></span>
        </button>
      </>
    );
  }
```

Then replace line 159:
```tsx
      {agent ? agentContent() : role === "business" ? businessContent() : customerContent()}
```

- [ ] **Step 4: App.tsx — tabs, imports, page map**

In `src/App.tsx`:
1. After `const AGENT_TABS = [...]` add:
   ```tsx
   const BUSINESS_TABS = ["/business/jobs", "/business/calendar", "/messages", "/business/team"];
   ```
2. Add to `TAB_PAGE`:
   ```tsx
     "/business/jobs": () => <BusinessJobs />, "/business/calendar": () => <BusinessCalendar />, "/business/team": () => <BusinessTeam />,
   ```
3. After `import Referrals from "./screens/agent/Referrals";` add:
   ```tsx
   import BusinessJobs from "./screens/business/Jobs";
   import BusinessCalendar from "./screens/business/Calendar";
   import BusinessTeam from "./screens/business/Team";
   ```
4. In the store destructure (line 118) add `companyUnlocked` after `agentUnlocked`.
5. Line 156:
   ```tsx
   const tabs = role === "agent" ? AGENT_TABS : role === "business" ? BUSINESS_TABS : CUSTOMER_TABS;
   ```

- [ ] **Step 5: App.tsx — landing, lock, URL sync, fallback**

1. Landing nav (326–328):
   ```tsx
   nav(role === "agent" ? "/agent/jobs" : role === "business" ? "/business/jobs" : "/book", { replace: true });
   ```
2. Lock effect (330–333) — add the business line and the dependency:
   ```tsx
   if (role === "agent" && !agentUnlocked) setRole("customer");
   if (role === "business" && !companyUnlocked) setRole("customer");
   ```
   deps: `[role, agentUnlocked, companyUnlocked]`.
3. URL sync (341–346):
   ```tsx
   useEffect(() => {
     const onAgent = pathname.startsWith("/agent");
     const onBiz = pathname.startsWith("/business");
     if (role === "agent" && !onAgent) nav("/agent/jobs");
     if (role === "business" && !onBiz && !pathname.startsWith("/messages")) nav("/business/jobs");
     if (role === "customer" && (onAgent || onBiz)) nav("/book");
   }, [role]);
   ```
4. Book-form clear (358–360): `if (role !== "customer") sessionStorage.removeItem("book-form");`
5. Routes: `TAB_PAGE` already renders the three business tabs through the existing tab-page mechanism. Check how `/agent/jobs` gets rendered in the `<Routes>` block (437–447). If the agent tabs have explicit `<Route>` entries, add matching ones:
   ```tsx
   <Route path="/business/jobs" element={<BusinessJobs />} />
   <Route path="/business/calendar" element={<BusinessCalendar />} />
   <Route path="/business/team" element={<BusinessTeam />} />
   ```
   If they don't (the swipe pager renders `TAB_PAGE[path]`), skip this.
6. Fallback route:
   ```tsx
   <Route path="*" element={<Navigate to={role === "agent" ? "/agent/jobs" : role === "business" ? "/business/jobs" : "/book"} replace />} />
   ```
7. `PromoBanner` (395) stays `role === "customer"`. No change.

- [ ] **Step 6: Review the remaining `role` checks**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && grep -rn "role === \"agent\"\|role !== \"agent\"\|role === \"customer\"" src --include=*.tsx`
Expected: every hit treats `"business"` sensibly. In particular, `src/screens/customer/Messages.tsx` (145, 163, 209, 213) uses `role !== "agent"` for customer behaviour, which is correct for an owner in Phase 1 (they message as a customer). No change needed. Fix any hit where `"business"` would fall into agent-only logic.

- [ ] **Step 7: Typecheck + build**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npx tsc --noEmit -p tsconfig.json && npm run build`
Expected: tsc prints nothing; build ends with `✓ built in`.

- [ ] **Step 8: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add src/screens/business/Jobs.tsx src/screens/business/Calendar.tsx src/screens/business/Team.tsx src/components/TabBar.tsx src/App.tsx && git commit -m "feat: business side shell — tab bar, routes, placeholders" && git push
```

---

### Task 8: admin-api company actions

**Files:**
- Modify: `supabase/functions/admin-api/index.ts`

Action names follow the file's existing camelCase convention (`companies`, `companyDetail`, `decideCompany`, `setCompanyCommission`, `setCompanySuspended`) instead of the spec's snake_case names; they map 1:1. Per-staff suspend (`company_staff_suspend` in the spec) ships in Phase 5, once staff exist.

The service role bypasses `companies_guard` (`is_server_role()`), so admin-api may write `status`, `review_note`, `commission_override` and `approved_at`. Owner notifications use audience `"customer"` (see Task 6).

- [ ] **Step 1: Header comment**

In the action list at the top of the file (lines 7–11), change the last line from

```ts
//        | "reports" | "report" | "resolveReport" | "errors" | "adminLog" | "finance" | "dac7" | "dac7Remind", ...params }
```

to

```ts
//        | "reports" | "report" | "resolveReport" | "errors" | "adminLog" | "finance" | "dac7" | "dac7Remind"
//        | "companies" | "companyDetail" | "decideCompany" | "setCompanyCommission" | "setCompanySuspended", ...params }
```

- [ ] **Step 2: Add the company functions**

Insert directly **after** the closing `}` of `decideApplication` (the function that ends with `return { id, decision, note: note || null };`):

```ts
// ---- Companies (business accounts) ----------------------------------------
const COMPANY_STATUSES = ["setup", "review", "changes_requested", "approved", "suspended"];
const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

async function ownersOf(ids: string[]): Promise<Record<string, Row>> {
  if (!ids.length) return {};
  const rows: Row[] = await q(admin.from("users").select("id, name, email, phone, account_no").in("id", ids));
  return Object.fromEntries(rows.map((u) => [u.id, u]));
}

async function companies(p: Row) {
  const status = p.status === "all" ? null : COMPANY_STATUSES.includes(p.status) ? p.status : "review";
  let query = admin.from("companies")
    .select("id, owner_id, legal_name, display_name, logo_url, cities, status, commission_override, created_at, approved_at")
    .order("created_at", { ascending: true }).limit(200);
  if (status) query = query.eq("status", status);
  const rows: Row[] = await q(query);
  const owners = await ownersOf([...new Set(rows.map((r) => r.owner_id as string))]);
  return rows.map((r) => ({ ...r, owner: owners[r.owner_id] ?? null }));
}

async function companyDetail(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const c: Row | null = await q(admin.from("companies").select("*").eq("id", p.id).maybeSingle());
  if (!c) throw new Error("Company not found");
  const owners = await ownersOf([c.owner_id]);
  const [insurance] = c.insurance_url ? await signEvidence([c.insurance_url]) : [null];
  return { ...c, insurance_url: insurance, owner: owners[c.owner_id] ?? null };
}

function companyMissing(c: Row): string | null {
  if (!String(c.legal_name ?? "").trim() || !String(c.display_name ?? "").trim()) return "Company details missing";
  if (!c.logo_url) return "Logo missing";
  if (!Array.isArray(c.cities) || !c.cities.length) return "Cities missing";
  if (!(Number(c.rate_card?.weekday) > 0) || !(Number(c.rate_card?.weekend) > 0)) return "Rate card missing";
  if (!IBAN_RE.test(String(c.payout?.iban ?? "")) || !String(c.payout?.holder ?? "").trim()) return "Payout details missing";
  return null;
}

async function decideCompany(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const id = p.id as string;
  const decision = p.decision === "approve" ? "approve" : p.decision === "changes" ? "changes" : null;
  if (!decision) throw new Error("bad decision");
  const note = String(p.note ?? "").trim().slice(0, 600);
  const c: Row | null = await q(admin.from("companies").select("*").eq("id", id).maybeSingle());
  if (!c) throw new Error("Company not found");
  if (decision === "approve") {
    const missing = companyMissing(c);
    if (missing) throw new Error(missing);
    await q(admin.from("companies").update({
      status: "approved", review_note: null, approved_at: c.approved_at ?? new Date().toISOString(),
    }).eq("id", id));
    await notify(c.owner_id, "customer", "company_approved", "Your company is approved",
      "You can now switch to Business and start adding your team.");
  } else {
    if (!note) throw new Error("Add a note for the company");
    await q(admin.from("companies").update({ status: "changes_requested", review_note: note }).eq("id", id));
    await notify(c.owner_id, "customer", "company_changes", "Changes requested", note, {}, false);
  }
  return { id, name: c.display_name as string, decision, note: note || null };
}

async function setCompanyCommission(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const v = p.value === null || p.value === "" || p.value === undefined ? null : Number(p.value);
  if (v !== null && !(Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error("Commission must be between 0% and 100%");
  const c: Row | null = await q(admin.from("companies").select("id, display_name, commission_override").eq("id", p.id).maybeSingle());
  if (!c) throw new Error("Company not found");
  await q(admin.from("companies").update({ commission_override: v }).eq("id", p.id));
  return { id: c.id as string, name: c.display_name as string, from: c.commission_override, to: v };
}

async function setCompanySuspended(p: Row) {
  if (!isUuid(p.id)) throw new Error("bad id");
  const on = p.suspended === true;
  const reason = String(p.reason ?? "").trim().slice(0, 600);
  const c: Row | null = await q(admin.from("companies").select("id, owner_id, display_name, approved_at").eq("id", p.id).maybeSingle());
  if (!c) throw new Error("Company not found");
  if (on) {
    if (!reason) throw new Error("Add a reason");
    await q(admin.from("companies").update({ status: "suspended", review_note: reason }).eq("id", p.id));
    await notify(c.owner_id, "customer", "company_suspended", "Company suspended", reason, {}, false);
  } else {
    await q(admin.from("companies").update({ status: c.approved_at ? "approved" : "review", review_note: null }).eq("id", p.id));
    await notify(c.owner_id, "customer", "company_unsuspended", "Your company is active again",
      "Your team is visible to customers again.");
  }
  return { id: c.id as string, name: c.display_name as string, suspended: on, reason: reason || null };
}
```

- [ ] **Step 3: `navCounts` gets a `companies` count**

Replace the whole `navCounts` function with:

```ts
async function navCounts() {
  const [bookings, test, supportMsgs, supportResolved, reports, apps, comps] = await Promise.all([
    q(admin.from("bookings").select("user_id, refund").eq("refund->>status", "pending").limit(10000)),
    testUserIds(),
    q(admin.from("support_messages").select("user_id, from_admin").order("created_at", { ascending: false }).limit(5000)),
    q(admin.from("support_threads").select("user_id").not("resolved_at", "is", null)),
    admin.from("user_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
    admin.from("users").select("id", { count: "exact", head: true }).eq("is_agent", true).eq("agent_status", "review"),
    admin.from("companies").select("id", { count: "exact", head: true }).eq("status", "review"),
  ]) as [Row[], Set<string>, Row[], Row[], { count: number | null }, { count: number | null }, { count: number | null }];
  const real = bookings.filter((b) => !test.has(b.user_id));
  const resolved = new Set(supportResolved.map((t) => t.user_id));
  const last = new Map<string, Row>();
  for (const m of supportMsgs) if (!last.has(m.user_id)) last.set(m.user_id, m);
  return {
    support: [...last.values()].filter((m) => !m.from_admin && !resolved.has(m.user_id)).length,
    refunds: real.length,
    reports: reports.count ?? 0,
    applications: apps.count ?? 0,
    companies: comps.count ?? 0,
  };
}
```

- [ ] **Step 4: Switch cases**

Directly after the `case "decideApplication": { ... }` block, add:

```ts
      case "companies": return json(await companies(body));
      case "companyDetail": return json(await companyDetail(body));
      case "decideCompany": {
        const r = await decideCompany(body);
        await logAction(uid, "decide_company", "company", r.id, { company: r.name, decision: r.decision, note: r.note });
        return json(r);
      }
      case "setCompanyCommission": {
        const r = await setCompanyCommission(body);
        await logAction(uid, "set_company_commission", "company", r.id, { company: r.name, from: r.from, to: r.to });
        return json(r);
      }
      case "setCompanySuspended": {
        const r = await setCompanySuspended(body);
        await logAction(uid, r.suspended ? "suspend_company" : "unsuspend_company", "company", r.id, { company: r.name, reason: r.reason });
        return json(r);
      }
```

- [ ] **Step 5: Check `"company"` is an accepted audit target type**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && grep -n "async function logAction" -A 4 supabase/functions/admin-api/index.ts`

Expected: `targetType` is typed `string`. If it is a string-literal union, add `"company"` to it.

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && node C:/Users/schrysostomou/.claude/scripts/sb_sql.mjs -e "select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.admin_actions'::regclass" 2>/dev/null`

Expected: `201` and no check constraint on `target_type`. If one exists, append to `supabase/business_accounts.sql` an `alter table public.admin_actions drop constraint <name>, add constraint <name> check (target_type in (<old values>, 'company'));` built from the printed definition, and run just that statement.

- [ ] **Step 6: Deploy**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && SUPABASE_ACCESS_TOKEN=$(cat C:/Users/schrysostomou/.claude/secrets/supabase_token.txt) NODE_TLS_REJECT_UNAUTHORIZED=0 npx supabase functions deploy admin-api --project-ref cpudfwfepexswgmqdbnm --yes`

Expected: `Deployed Functions on project cpudfwfepexswgmqdbnm: admin-api`. A type error fails the bundle step — fix and redeploy. (The real behavioural check is the admin UI smoke test in Task 9 and the e2e in Task 11.)

- [ ] **Step 7: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add supabase/functions/admin-api/index.ts && git commit -m "feat(admin-api): company review, commission override, suspend" && git push
```

---

### Task 9: Admin dashboard — Companies queue + detail

**Files:**
- Create: `admin/src/screens/Companies.tsx`
- Create: `admin/src/screens/CompanyDetail.tsx`
- Modify: `admin/src/App.tsx`
- Modify: `admin/src/ui.tsx`
- Modify: `admin/src/screens/Overview.tsx`

Admin markup conventions (from `Reports.tsx`, `Applications.tsx`, `UserDetail.tsx`): tabs are `<div className="tabs"><button className={on ? "on" : ""}>Label<span className="n">3</span></button></div>`; buttons are `btn` / `btn primary`; errors are `<div className="err">`; suspend reasons are collected with `prompt()` like `UserDetail`. `Pill` takes `s`; `fmtDay(d)` / `fmtTime(s)` take ISO strings.

- [ ] **Step 1: Status pill tones (`admin/src/ui.tsx`)**

Replace the `TONE` map with:

```ts
const TONE: Record<string, string> = {
  confirmed: "green", approved: "green", verified: "green", upcoming: "green",
  awaiting: "amber", pending: "amber", submitted: "amber", review: "amber",
  completed: "teal",
  cancelled: "red", declined: "red", rejected: "red", suspended: "red",
  modified: "purple", changes_requested: "purple",
};
```

(`setup` falls through to the default grey.)

- [ ] **Step 2: Create `admin/src/screens/Companies.tsx`**

```tsx
import { useNavigate, useSearchParams } from "react-router-dom";
import { Row, useApi } from "../api";
import { Card, Loading, Pill, fmtDay } from "../ui";

const TABS: [string, string][] = [
  ["review", "In review"], ["changes_requested", "Changes requested"], ["approved", "Approved"],
  ["suspended", "Suspended"], ["setup", "Setup"], ["all", "All"],
];

export const pct = (v: unknown) => v == null ? "" : String(Math.round(Number(v) * 1000) / 10);

export default function Companies() {
  const [sp, setSp] = useSearchParams();
  const status = sp.get("status") ?? "review";
  const { data, error, loading } = useApi<Row[]>("companies", { status }, 60_000);
  const nav = useNavigate();
  return (
    <>
      <h1>Companies</h1>
      <Card>
        <div className="tabs">
          {TABS.map(([k, label]) => (
            <button key={k} className={status === k ? "on" : ""} onClick={() => setSp({ status: k })}>{label}</button>
          ))}
        </div>
        <Loading error={error} loading={loading && !data} />
        {data && !data.length && <div className="muted">No companies here.</div>}
        {data && data.length > 0 && (
          <div className="tablewrap">
            <table>
              <thead>
                <tr><th>Company</th><th>Owner</th><th>Cities</th><th>Commission</th><th>Status</th><th>Created</th></tr>
              </thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id} className="click" onClick={() => nav(`/companies/${c.id}`)}>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        {c.logo_url && <img src={c.logo_url} alt="" style={{ width: 28, height: 28, borderRadius: 6, objectFit: "cover" }} />}
                        <div><b>{c.display_name || "—"}</b><div className="small muted">{c.legal_name}</div></div>
                      </div>
                    </td>
                    <td>{c.owner?.name || c.owner?.email || "—"}</td>
                    <td className="small">{(c.cities ?? []).join(", ") || "—"}</td>
                    <td>{c.commission_override == null ? <span className="muted">default</span> : `${pct(c.commission_override)}%`}</td>
                    <td><Pill s={c.status} /></td>
                    <td className="small">{fmtDay(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
```

- [ ] **Step 3: Create `admin/src/screens/CompanyDetail.tsx`**

```tsx
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Row, call, useApi } from "../api";
import { Card, KV, Loading, Pill, UserLink, fmtTime } from "../ui";
import { pct } from "./Companies";

export default function CompanyDetail() {
  const { id = "" } = useParams();
  const { data: c, error, loading, reload } = useApi<Row>("companyDetail", { id });
  const [note, setNote] = useState("");
  const [rate, setRate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run(action: string, params: Row) {
    setBusy(true); setErr(null);
    try { await call(action, { id, ...params }); setNote(""); setRate(null); reload(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  if (!c) return <Loading error={error} loading={loading} />;
  const rateVal = rate ?? pct(c.commission_override);
  const iban = String(c.payout?.iban ?? "");
  const reviewable = c.status === "review" || c.status === "changes_requested";

  function suspend() {
    const reason = prompt(`Suspend ${c!.display_name}? Its team stops being bookable.\n\nReason (sent to the owner):`);
    if (!reason?.trim()) return;
    run("setCompanySuspended", { suspended: true, reason });
  }

  return (
    <>
      <Link to="/companies" className="row small"><ArrowLeft size={15} /> Companies</Link>
      <div className="between mb">
        <div className="row" style={{ gap: 12 }}>
          {c.logo_url && <img src={c.logo_url} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: "cover" }} />}
          <h1 style={{ margin: 0 }}>{c.display_name || c.legal_name || "Company"}</h1>
        </div>
        <Pill s={c.status} />
      </div>

      <Card title="Details">
        <KV items={[
          ["Owner", <UserLink u={c.owner} id={c.owner_id} />],
          ["Legal name", c.legal_name || "—"],
          ["Display name", c.display_name || "—"],
          ["Registration no.", c.reg_no || "—"],
          ["VAT no.", c.vat_no || "—"],
          ["Cities", (c.cities ?? []).join(", ") || "—"],
          ["Rate card", c.rate_card?.weekday ? `€${c.rate_card.weekday}/h weekday · €${c.rate_card.weekend}/h weekend` : "—"],
          ["Payout", iban ? `${c.payout?.holder ?? ""} · ••••${iban.slice(-4)}` : "—"],
          ["Insurance", c.insurance_url ? <a href={c.insurance_url} target="_blank" rel="noreferrer">Open document</a> : "—"],
          ["Created", fmtTime(c.created_at)],
          ["Approved", c.approved_at ? fmtTime(c.approved_at) : "—"],
          ["Last note", c.review_note || "—"],
        ]} />
      </Card>

      {reviewable && (
        <Card title="Review">
          <textarea className="mb" rows={2} maxLength={600} value={note} placeholder="Note to the company (required for changes)"
            onChange={(e) => setNote(e.target.value)} style={{ width: "100%" }} />
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => run("decideCompany", { decision: "approve", note })}>Approve</button>
            <button className="btn" disabled={busy || !note.trim()} onClick={() => run("decideCompany", { decision: "changes", note })}>Request changes</button>
          </div>
        </Card>
      )}

      <Card title="Commission override">
        <div className="small muted mb">Empty = the platform business tier applies.</div>
        <div className="row">
          <input className="pct" inputMode="decimal" value={rateVal} placeholder="12.5"
            onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ""))} /> %
          <button className="btn primary" disabled={busy || rate === null || rate === ""}
            onClick={() => run("setCompanyCommission", { value: Number(rate) / 100 })}>Save</button>
          <button className="btn" disabled={busy || c.commission_override == null}
            onClick={() => run("setCompanyCommission", { value: null })}>Clear</button>
        </div>
      </Card>

      <Card title="Suspension">
        {c.status === "suspended"
          ? <button className="btn" disabled={busy} onClick={() => { if (confirm(`Lift the suspension on ${c.display_name}?`)) run("setCompanySuspended", { suspended: false }); }}>Unsuspend</button>
          : <button className="btn" disabled={busy} onClick={suspend}>Suspend company</button>}
      </Card>

      {err && <div className="err">{err}</div>}
    </>
  );
}
```

- [ ] **Step 4: Nav, counts and routes (`admin/src/App.tsx`)**

1. Add `Building2` to the lucide import on line 4.
2. Import the screens next to the other screen imports:

```tsx
import Companies from "./screens/Companies";
import CompanyDetail from "./screens/CompanyDetail";
```

3. Change the `Counts` type:

```ts
type Counts = { support: number; refunds: number; reports: number; applications: number; companies: number };
```

4. Directly after the Users `NavLink`, add:

```tsx
<NavLink to="/companies"><Building2 size={17} /> Companies<Badge n={c?.companies} /></NavLink>
```

5. In `<Routes>`, before the `path="*"` route, add:

```tsx
<Route path="/companies" element={<Companies />} />
<Route path="/companies/:id" element={<CompanyDetail />} />
```

- [ ] **Step 5: Overview hint (`admin/src/screens/Overview.tsx`)**

Add above `function ApplicationsCard()`:

```tsx
function CompaniesWaiting() {
  const { data } = useApi<Row[]>("companies", { status: "review" }, 60_000);
  if (!data?.length) return null;
  return <Link to="/companies" className="small">{data.length} {data.length === 1 ? "company" : "companies"} in review →</Link>;
}
```

In `ApplicationsCard`, change `<Card title={`Applications (${waiting.length})`}>` to `<Card title={`Applications (${waiting.length})`} right={<CompaniesWaiting />}>`. `Link`, `Row` and `useApi` are already imported in this file.

- [ ] **Step 6: Typecheck admin**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp/admin && npx tsc --noEmit`
Expected: no output.

- [ ] **Step 7: Smoke-test in the browser**

Run `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp/admin && npm run dev` in the background, open the printed URL, sign in as an admin, open **Companies**. Expected: tabs render, the list loads (empty is fine), no console errors, nav badge shows nothing when no company is in review. Stop the dev server.

- [ ] **Step 8: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add admin/src/screens/Companies.tsx admin/src/screens/CompanyDetail.tsx admin/src/App.tsx admin/src/ui.tsx admin/src/screens/Overview.tsx && git commit -m "feat(admin): companies review queue and detail" && git push
```

---

### Task 10: Greek strings

**Files:**
- Modify: `src/data/i18n-el.ts`

The dictionary is a flat object `const EL: Record<string, string> = { ... }` that ends with `};` followed by `export default EL;`. Keys are the exact English strings passed to `t()`, including `{placeholders}`. A duplicate key is a TypeScript error ("An object literal cannot have multiple properties with the same name"), so check first.

- [ ] **Step 1: List the strings that are still missing**

Run:
```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && grep -rhoE 't\("[^"]+"' src/screens/business src/screens/Login.tsx src/screens/customer/Account.tsx src/components/AppBar.tsx src/components/TabBar.tsx src/App.tsx src/context/AppStore.tsx | sed 's/^t("//; s/"$//' | sort -u | while IFS= read -r k; do grep -qF "  \"$k\":" src/data/i18n-el.ts || echo "$k"; done
```
Expected: the keys in Step 2 (it may print fewer if some were added since 2026-12-14, or a few extra if a task introduced a string not listed here). Anything printed that is not in Step 2 needs a translation added as well. Anything in Step 2 that is not printed already exists: leave it out.

- [ ] **Step 2: Add the entries**

Insert these lines directly before the closing `};` of the `EL` object (after the current last entry):

```ts
  // ---------- business accounts ----------
  "All your team's earnings go to the company account.": "Όλα τα κέρδη της ομάδας σου πηγαίνουν στον λογαριασμό της εταιρείας.",
  "Approved": "Εγκρίθηκε",
  "Bring your team to {app}. Customers book your cleaners, you run the schedule.": "Φέρε την ομάδα σου στο {app}. Οι πελάτες κλείνουν τους καθαριστές σου, εσύ οργανώνεις το πρόγραμμα.",
  "Changes you make here apply straight away.": "Οι αλλαγές που κάνεις εδώ ισχύουν αμέσως.",
  "Choose logo": "Επιλογή λογότυπου",
  "Cities served": "Πόλεις εξυπηρέτησης",
  "Company details": "Στοιχεία εταιρείας",
  "Company earnings are paid to this account weekly.": "Τα κέρδη της εταιρείας καταβάλλονται σε αυτόν τον λογαριασμό κάθε εβδομάδα.",
  "Company name": "Επωνυμία εταιρείας",
  "Company setup": "Ρύθμιση εταιρείας",
  "Company suspended": "Η εταιρεία έχει ανασταλεί",
  "Creating…": "Δημιουργία…",
  "Customers can't see your team until your company is approved.": "Οι πελάτες δεν βλέπουν την ομάδα σου μέχρι να εγκριθεί η εταιρεία σου.",
  "Customers see each cleaner with your company badge.": "Οι πελάτες βλέπουν κάθε καθαριστή με το σήμα της εταιρείας σου.",
  "Default hourly price for every staff member. You can override it per person later.": "Προεπιλεγμένη ωριαία τιμή για κάθε μέλος του προσωπικού. Μπορείς να την αλλάξεις ανά άτομο αργότερα.",
  "Default hourly price for your staff": "Προεπιλεγμένη ωριαία τιμή για το προσωπικό σου",
  "Display name": "Εμφανιζόμενο όνομα",
  "Enter your company name.": "Συμπλήρωσε την επωνυμία της εταιρείας σου.",
  "Get started": "Ας ξεκινήσουμε",
  "I agree, register my company": "Συμφωνώ, καταχώρισε την εταιρεία μου",
  "I don't book for a business": "Δεν κάνω κρατήσεις για επιχείρηση",
  "IBAN": "IBAN",
  "Insurance (optional)": "Ασφάλιση (προαιρετικό)",
  "Invite staff by email. They get a work-only app.": "Προσκάλεσε προσωπικό μέσω email. Θα έχουν εφαρμογή μόνο για εργασία.",
  "Inviting staff is coming soon": "Η πρόσκληση προσωπικού έρχεται σύντομα",
  "Legal name": "Νομική επωνυμία",
  "Legal name, display name, registration": "Νομική επωνυμία, εμφανιζόμενο όνομα, αριθμός μητρώου",
  "Logo": "Λογότυπο",
  "No team jobs yet": "Δεν υπάρχουν ακόμη εργασίες ομάδας",
  "Nothing scheduled": "Τίποτα προγραμματισμένο",
  "Once your staff join, every booking for your team shows up here.": "Μόλις ενταχθεί το προσωπικό σου, κάθε κράτηση της ομάδας σου θα εμφανίζεται εδώ.",
  "One weekly payout": "Μία εβδομαδιαία πληρωμή",
  "Payout bank details": "Τραπεζικά στοιχεία πληρωμής",
  "Public liability certificate": "Πιστοποιητικό ασφάλισης αστικής ευθύνης",
  "Register your cleaning company": "Καταχώρισε την εταιρεία καθαρισμού σου",
  "Register your company first.": "Καταχώρισε πρώτα την εταιρεία σου.",
  "Registration no.": "Αρ. μητρώου",
  "Replace document": "Αντικατάσταση εγγράφου",
  "Replace logo": "Αντικατάσταση λογότυπου",
  "Service Provider Agreement": "Σύμβαση Παρόχου Υπηρεσιών",
  "Set schedules, approve changes, reassign jobs.": "Όρισε προγράμματα, ενέκρινε αλλαγές, ανάθεσε ξανά εργασίες.",
  "Set up your company": "Ρύθμισε την εταιρεία σου",
  "Setup not finished": "Η ρύθμιση δεν ολοκληρώθηκε",
  "Shown to customers next to your cleaners": "Εμφανίζεται στους πελάτες δίπλα στους καθαριστές σου",
  "Signing up for a business?": "Εγγράφεσαι για επιχείρηση;",
  "Suspended": "Σε αναστολή",
  "Team": "Ομάδα",
  "Team calendar": "Ημερολόγιο ομάδας",
  "Team jobs": "Εργασίες ομάδας",
  "Team rate card": "Τιμοκατάλογος ομάδας",
  "That IBAN doesn't look right.": "Αυτό το IBAN δεν φαίνεται σωστό.",
  "Upload your public liability certificate. Only our team can see it.": "Ανέβασε το πιστοποιητικό ασφάλισης αστικής ευθύνης. Μόνο η ομάδα μας μπορεί να το δει.",
  "Uploaded": "Ανέβηκε",
  "VAT no.": "ΑΦΜ",
  "VAT number (optional)": "ΑΦΜ (προαιρετικό)",
  "We review every company before its team goes live.": "Ελέγχουμε κάθε εταιρεία πριν η ομάδα της γίνει διαθέσιμη.",
  "We'll notify you once your company is approved.": "Θα σε ειδοποιήσουμε μόλις εγκριθεί η εταιρεία σου.",
  "Weekday €/h": "Καθημερινές €/ώρα",
  "Weekend €/h": "Σαββατοκύριακο €/ώρα",
  "Where we send your company's earnings": "Πού στέλνουμε τα κέρδη της εταιρείας σου",
  "Where your team works": "Πού εργάζεται η ομάδα σου",
  "You stay in control": "Εσύ έχεις τον έλεγχο",
  "You'll add your cleaners here by email. They'll get a work-only app.": "Εδώ θα προσθέτεις τους καθαριστές σου μέσω email. Θα έχουν εφαρμογή μόνο για εργασία.",
  "Your brand on every booking": "Η επωνυμία σου σε κάθε κράτηση",
  "Your company": "Η εταιρεία σου",
  "Your company is paused. Contact support to resolve this.": "Η εταιρεία σου είναι σε παύση. Επικοινώνησε με την υποστήριξη για επίλυση.",
  "Your company joins as an independent service provider and vouches for the staff it adds. Please read and accept before continuing.": "Η εταιρεία σου εντάσσεται ως ανεξάρτητος πάροχος υπηρεσιών και εγγυάται για το προσωπικό που προσθέτει. Διάβασε και αποδέξου πριν συνεχίσεις.",
  "Your team's schedules and bookings will appear here.": "Τα προγράμματα και οι κρατήσεις της ομάδας σου θα εμφανίζονται εδώ.",
  "Your team, one account": "Η ομάδα σου, ένας λογαριασμός",
```

`€{a}/h weekday · €{b}/h weekend` already exists in the dictionary — do not add it again.

- [ ] **Step 3: Re-run the Step 1 command**

Expected: no output.

- [ ] **Step 4: Typecheck**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npx tsc --noEmit -p tsconfig.json`
Expected: no output. A "multiple properties with the same name" error means a key already existed: delete the newly added copy.

- [ ] **Step 5: Commit**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add src/data/i18n-el.ts && git commit -m "i18n: Greek strings for business accounts" && git push
```

---

### Task 11: End-to-end verification

**Files:**
- Modify: `e2e/db.ts` (`cleanup()`)
- Create: `e2e/business.spec.ts`

How the suite works: `playwright.config.ts` runs files serially (1 worker) against a local vite on port 5199, or against `E2E_BASE_URL` if set. `globalSetup` calls `resetFixtures()` (which calls `cleanup()` first), `globalTeardown` calls `cleanup()`. `rest()` in `e2e/db.ts` talks to PostgREST with the service role, so it bypasses RLS and `companies_guard`. Credentials come from `E2E_ENV_FILE`; never print them. `booking.spec.ts` runs first (alphabetical) and accepts the customer consents, so the business spec must treat the consent screen as optional.

- [ ] **Step 1: Delete the test company in `cleanup()`**

In `e2e/db.ts`, add as the last line of `cleanup()` (after the `addresses` delete):

```ts
  await rest("DELETE", `companies?owner_id=eq.${c}`);
```

`resetFixtures()` already deletes all customer consents, which also clears the Service Provider Agreement consent recorded by this spec.

- [ ] **Step 2: Write `e2e/business.spec.ts`**

```ts
import { expect, test } from "@playwright/test";
import { env, rest } from "./db";
import { acceptConsents, signIn } from "./helpers";

test("customer registers a company, admin approves, owner opens the business side", async ({ page }) => {
  await signIn(page, env.customer);
  // Consents are already accepted when booking.spec.ts ran first.
  if (await page.locator("button.legalrow").first().isVisible({ timeout: 5_000 }).catch(() => false)) {
    await acceptConsents(page);
  }

  // Account sheet → Register your cleaning company → intro → consent → setup.
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByText("Register your cleaning company").click();
  await page.getByRole("button", { name: "Get started" }).click();

  const gate = page.locator(".modal", { hasText: "Service Provider Agreement" });
  if (await gate.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await gate.getByLabel("I confirm I have read and agree to the document(s) above.").check();
    await gate.getByRole("button", { name: "I agree, register my company" }).click();
  }
  await expect(page.getByRole("dialog", { name: "Company setup" })).toBeVisible();

  // A draft company row now exists for this owner.
  await expect.poll(async () =>
    (await rest("GET", `companies?owner_id=eq.${env.customer.id}&select=status`)).map((r: { status: string }) => r.status),
  ).toEqual(["setup"]);

  // Simulate a complete profile plus admin approval (service role bypasses companies_guard).
  await rest("PATCH", `companies?owner_id=eq.${env.customer.id}`, {
    legal_name: "E2E Cleaning Ltd",
    display_name: "E2E Cleaning",
    logo_url: "https://cinderella-mvp.vercel.app/pwa-192.png",
    cities: ["Nicosia"],
    rate_card: { weekday: 20, weekend: 25 },
    payout: { iban: "CY17002001280000001200527600", holder: "E2E Cleaning Ltd" },
    status: "approved",
    approved_at: new Date().toISOString(),
  });

  await page.reload();
  await page.getByRole("button", { name: "Business", exact: true }).click();
  await expect(page).toHaveURL(/#\/business\/jobs/);
  await expect(page.getByText("Team jobs").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Team" })).toBeVisible();

  // Back to the customer side still works.
  await page.getByRole("button", { name: "Customer", exact: true }).click();
  await expect(page).toHaveURL(/#\/book/);
});
```

The logo URL is only stored, never fetched by this test.

- [ ] **Step 3: Typecheck app and admin, build**

Run:
```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npx tsc --noEmit -p tsconfig.json && (cd admin && npx tsc --noEmit) && npm run build
```
Expected: no tsc output; the build ends with vite's `✓ built in …` line.

- [ ] **Step 4: Run the suite locally**

Run: `cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && npm run e2e`
Expected: all tests pass, including `business.spec.ts`. On failure open the trace (`npx playwright show-trace test-results/<dir>/trace.zip`) — common causes: a toggle label that differs from Task 6, or the Account button label.

- [ ] **Step 5: Confirm teardown removed the test company**

Run:
```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && node C:/Users/schrysostomou/.claude/scripts/sb_sql.mjs -e "select count(*) as companies_left from companies where legal_name = 'E2E Cleaning Ltd'" 2>/dev/null
```
Expected: `201` and `companies_left` = 0. (The owner-cannot-self-approve check is Task 1's verify step; re-run it if any SQL changed since Task 1.)

- [ ] **Step 6: Commit and push**

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && git add e2e/db.ts e2e/business.spec.ts && git commit -m "test(e2e): register company, approve, open business side" && git push
```

- [ ] **Step 7: Run the suite against production**

Wait until Vercel shows the deployment of this commit as Ready (`npx vercel ls cinderella-mvp` or the dashboard), then run:

```bash
cd C:/Users/schrysostomou/Desktop/App/cinderella-mvp && E2E_BASE_URL=https://cinderella-mvp.vercel.app npm run e2e
```
Expected: all tests pass. Phase 1 is done when this is green and an admin can approve a real company in the dashboard.

---

## Follow-on plans (Phases 2–6)

Each phase gets its own plan file (`docs/superpowers/plans/YYYY-MM-DD-business-accounts-phaseN.md`), written after the previous phase is verified on prod, so it can build on the real code rather than this plan's assumptions. Scope per phase, from the spec:

**Phase 2 — Staff invites.**
- Team tab: staff list (Invited / Setting up / Live / Removed), pending invites, Add staff form (first name, last name, phone, email), Resend / Revoke.
- `company-invite` edge function: rejects emails already in `auth.users`, 30 invites/hour per company via `rate_limits`, stores `token_hash`, sends the Resend email with `/?invite=<token>`.
- `company-invite-accept` edge function: validates token (expired / revoked / used), creates a confirmed auth user, `users` row with `account_kind = 'staff'`, `is_agent = true`, prefilled profile from the company (cities, rate card), active `company_members` row; returns a session.
- `InviteAccept` screen before login (logo, "Sparkle Ltd invited you", read-only name/email, password + confirm, invalid-invite state).
- Staff work-only shell: no role toggle, company logo in the app bar, tabs Jobs / Calendar / Messages, trimmed Account sheet, short setup (photo + ID). Owner notified on accept and on setup complete.

**Phase 3 — Customer badge and company pricing.**
- `public_agents` exposes `company_id`, `company_name`, `company_logo`; company aggregate rating.
- Badge on cleaner card, "Works for …" row on the cleaner profile, "Cleaner: Maria · Sparkle Ltd" on booking summary.
- Snapshot `company_id` on `bookings` / `jobs` at insert; suspended companies' staff hidden from search.
- `enforce_booking_price` uses `companies.commission_override` when set; client `priceJob` mirror matches.

**Phase 4 — Schedules.**
- Owner: weekly schedule editor, time-off list and rate override per staff member.
- Staff: read-only My schedule + "Request change" → `schedule_requests`; cancel while pending.
- Approve / decline RPCs (owner only), guard trigger rejecting direct staff schedule writes, time off respected in availability. Notifications both ways.

**Phase 5 — Team operations.**
- Business Jobs / Calendar across all staff with staff filter chips; owner ↔ customer Messages for company jobs.
- Accept / decline on behalf; reassign to a free staff member (server re-checks) with customer push + free-cancel.
- Staff removal / leaving: blocked while future jobs exist; on removal ban auth user, `is_agent = false`, keep history. Owner account deletion blocked while staff or future jobs exist.
- Company earnings and statements PDF in the company's name; staff Earnings shows jobs and hours only.
- Admin: staff list on CompanyDetail with per-staff suspend; staff count, jobs and revenue columns on Companies.

**Phase 6 — Company promos.**
- Fee promo audience `business` and `company:<id>`; admin promo editor gets "All businesses" plus a company picker; promo resolution in pricing honours both.

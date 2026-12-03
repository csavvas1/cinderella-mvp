-- ============================================================================
-- Security hardening. Run once in the Supabase SQL Editor (project
-- cpudfwfepexswgmqdbnm). Safe to re-run.
--   1. public_agents no longer exposes payout details
--   2. users: billing / reputation / verification columns are server-only
--   3. identity_verifications: users can submit, never self-verify
--   4. jobs: the assigned cleaner can READ the job; writes go via agent-job-update
--   5. reviews: only a customer with a real (past) job with that cleaner
--   6. private `evidence` bucket for ID + dispute photos
-- ============================================================================

-- ---- 1. public agent directory without payout fields ----------------------
-- is_test accounts (Playwright e2e) are only visible to other is_test accounts.
alter table users add column if not exists is_test boolean not null default false;

create or replace view public_agents as
select
  u.id,
  u.name,
  u.agent_profile - 'payoutName' - 'payoutNumber' - 'payoutExpiry' - 'payoutIban' as agent_profile,
  u.customer_rating,
  u.customer_reviews_count,
  u.account_no
from users u
where u.is_agent = true
  and coalesce((u.agent_profile ->> 'rateWeekday')::numeric, 0) > 0
  and coalesce((u.agent_profile ->> 'rateWeekend')::numeric, 0) > 0
  and jsonb_typeof(u.agent_profile -> 'serviceCities') = 'array'
  and jsonb_array_length(u.agent_profile -> 'serviceCities') > 0
  and exists (
    select 1
    from jsonb_each(coalesce(u.agent_profile -> 'daySchedule', '{}'::jsonb)) d
    where jsonb_typeof(d.value) = 'array' and jsonb_array_length(d.value) > 0
  )
  and coalesce(u.agent_profile ->> 'payoutType', '') <> ''
  and exists (
    select 1 from identity_verifications iv
    where iv.user_id = u.id and iv.status = 'verified'
  )
  and (not u.is_test or exists (
    select 1 from users me where me.id = auth.uid() and me.is_test
  ));
-- The view is owner-privileged and auto-updatable: writes through it would
-- bypass users RLS, so it must stay read-only for API roles.
revoke insert, update, delete, truncate, trigger, references on public_agents from anon, authenticated;
grant select on public_agents to anon, authenticated;

-- ---- helper: is this statement running with server privileges? ------------
create or replace function is_server_role() returns boolean
language sql stable as $$
  select coalesce(auth.role(), '') = 'service_role'
      or current_user in ('postgres', 'supabase_admin', 'service_role');
$$;

-- ---- 2. users: protected columns -----------------------------------------
create or replace function users_protect_columns() returns trigger
language plpgsql as $$
begin
  if is_server_role() then return new; end if;
  if tg_op = 'INSERT' then
    new.pro := false;
    new.stripe_customer_id := null;
    new.stripe_subscription_id := null;
    new.subscription_status := null;
    new.email_verified := false;
    new.customer_rating := 0;
    new.customer_reviews_count := 0;
    new.customer_cancellations := 0;
    new.is_test := false;
    return new;
  end if;
  new.is_test := old.is_test;
  new.pro := old.pro;
  new.stripe_customer_id := old.stripe_customer_id;
  new.stripe_subscription_id := old.stripe_subscription_id;
  new.subscription_status := old.subscription_status;
  new.email_verified := old.email_verified;
  new.customer_rating := old.customer_rating;
  new.customer_reviews_count := old.customer_reviews_count;
  new.customer_cancellations := old.customer_cancellations;
  new.account_no := old.account_no;
  return new;
end $$;

drop trigger if exists users_protect_columns on users;
create trigger users_protect_columns
  before insert or update on users
  for each row execute function users_protect_columns();

-- ---- 3. identity verification: submit only --------------------------------
create or replace function idv_force_submitted() returns trigger
language plpgsql as $$
begin
  if is_server_role() then return new; end if;
  new.status := 'submitted';
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists idv_force_submitted on identity_verifications;
create trigger idv_force_submitted
  before insert or update on identity_verifications
  for each row execute function idv_force_submitted();

drop policy if exists "own verification" on identity_verifications;
drop policy if exists "own verification read" on identity_verifications;
drop policy if exists "own verification insert" on identity_verifications;
drop policy if exists "own verification update" on identity_verifications;
create policy "own verification read" on identity_verifications
  for select using (user_id = auth.uid());
create policy "own verification insert" on identity_verifications
  for insert with check (user_id = auth.uid());
create policy "own verification update" on identity_verifications
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---- 4. jobs: cleaner read-only -------------------------------------------
drop policy if exists "own jobs by customer or cleaner" on jobs;
drop policy if exists "jobs read by customer or cleaner" on jobs;
drop policy if exists "jobs write by customer" on jobs;
create policy "jobs read by customer or cleaner" on jobs
  for select using (auth.uid() = customer_uid or auth.uid() = cleaner_uid);
create policy "jobs write by customer" on jobs
  for all using (auth.uid() = customer_uid) with check (auth.uid() = customer_uid);

-- ---- 5. reviews: must have had a job with that cleaner ---------------------
drop policy if exists "write own reviews" on reviews;
create policy "write own reviews" on reviews
  for insert with check (
    auth.uid() = author_id
    and rating between 1 and 5
    and exists (
      select 1 from jobs j
      where j.customer_uid = auth.uid()
        and j.cleaner_uid::text = reviews.cleaner_id
        and j.status::text in ('completed', 'approved', 'modified')
        and j.date <= current_date
    )
  );

-- ---- 6. private evidence bucket (ID documents, dispute photos) -------------
-- Objects live at evidence/<uid>/<folder>/<file>. Only the owner can read
-- them directly; the app shares them via signed URLs created by the owner.
insert into storage.buckets (id, name, public)
values ('evidence', 'evidence', false)
on conflict (id) do update set public = false;

drop policy if exists "evidence owner insert" on storage.objects;
create policy "evidence owner insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "evidence owner select" on storage.objects;
create policy "evidence owner select" on storage.objects
  for select to authenticated
  using (bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "evidence owner delete" on storage.objects;
create policy "evidence owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text);

-- 8. Late-checkout flag on guest stays (was client-only, lost on reload) -----
alter table external_bookings add column if not exists late_checkout boolean;
alter table external_bookings add column if not exists late_hours numeric;

-- 9. Server-side pricing ----------------------------------------------------
-- Price fields were trusted from the client. Recompute them from the agent's
-- own rates on insert, or when a pricing input changes (status-only updates
-- keep the price). Commission is 0 while monetisation is off; change it here
-- when monetisation is enabled.
create or replace function public.agent_rate_for(p_agent uuid, p_date date)
returns numeric language sql stable security definer set search_path = public as $$
  select case when extract(dow from p_date) in (0, 6)
    then coalesce(nullif((agent_profile->>'rateWeekend')::numeric, 0), nullif((agent_profile->>'rateWeekday')::numeric, 0))
    else nullif((agent_profile->>'rateWeekday')::numeric, 0) end
  from users where id = p_agent;
$$;

create or replace function public.enforce_job_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare r numeric;
begin
  if new.cleaner_uid is null or new.date is null then return new; end if;
  r := agent_rate_for(new.cleaner_uid, new.date);
  if r is null then return new; end if;
  new.rate_per_hour := r;
  new.cleaner_pay := round(r * coalesce(new.duration_hours, 0), 2);
  return new;
end $$;

create or replace function public.enforce_booking_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare r numeric;
begin
  if new.cleaner_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or new.date is null then
    return new;
  end if;
  r := agent_rate_for(new.cleaner_id::uuid, new.date);
  if r is null then return new; end if;
  new.rate_per_hour := r;
  new.cleaner_pay := round(r * coalesce(new.duration_hours, 0), 2);
  new.commission := 0;
  new.total := new.cleaner_pay + new.commission;
  return new;
end $$;

drop trigger if exists jobs_enforce_price on jobs;
create trigger jobs_enforce_price
  before insert or update of rate_per_hour, cleaner_pay, duration_hours, date, cleaner_uid on jobs
  for each row execute function public.enforce_job_price();

drop trigger if exists bookings_enforce_price on bookings;
create trigger bookings_enforce_price
  before insert or update of rate_per_hour, cleaner_pay, commission, total, duration_hours, date, cleaner_id on bookings
  for each row execute function public.enforce_booking_price();

revoke execute on function public.agent_rate_for(uuid, date) from anon;

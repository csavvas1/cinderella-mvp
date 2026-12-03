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

-- ---------------------------------------------------------------------------
-- GDPR self-service: data export (Art. 15/20) and account deletion (Art. 17).
-- Deletion anonymises rather than hard-deletes: bookings, jobs, payouts and
-- tax_details are kept for tax/accounting retention and the other party's
-- records. Returns the caller's private storage paths so the client can
-- remove them with its own session.
-- ---------------------------------------------------------------------------
create or replace function public.export_my_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(u) - 'email_verify_token' - 'stripe_customer_id' - 'stripe_subscription_id' from users u where u.id = uid),
    'consents', coalesce((select jsonb_agg(to_jsonb(x) order by x.accepted_at) from consents x where x.user_id = uid), '[]'),
    'addresses', coalesce((select jsonb_agg(to_jsonb(x) - 'export_token' - 'share_code') from addresses x where x.user_id = uid), '[]'),
    'shared_properties', coalesce((select jsonb_agg(to_jsonb(x)) from property_members x where x.user_id = uid), '[]'),
    'payment_cards', coalesce((select jsonb_agg(to_jsonb(x) - 'jcc_token') from cards x where x.user_id = uid), '[]'),
    'bookings', coalesce((select jsonb_agg(to_jsonb(x) order by x.date) from bookings x where x.user_id = uid), '[]'),
    'jobs', coalesce((select jsonb_agg(to_jsonb(x) order by x.date) from jobs x where x.cleaner_uid = uid), '[]'),
    'reviews_written', coalesce((select jsonb_agg(to_jsonb(x)) from reviews x where x.author_id = uid), '[]'),
    'reviews_received', coalesce((select jsonb_agg(to_jsonb(x) - 'author_id') from reviews x where x.cleaner_id = uid::text), '[]'),
    'message_threads', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('messages',
        coalesce((select jsonb_agg(jsonb_build_object('from_me', m.from_user_id = uid, 'body', m.body, 'created_at', m.created_at) order by m.created_at)
                  from messages m where m.thread_id = t.id), '[]')))
      from message_threads t where t.customer_id = uid or t.cleaner_id = uid), '[]'),
    'notifications', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from notifications x where x.user_id = uid), '[]'),
    'connected_listings', coalesce((select jsonb_agg(to_jsonb(x)) from connected_listings x where x.user_id = uid), '[]'),
    'external_bookings', coalesce((select jsonb_agg(to_jsonb(x)) from external_bookings x where x.user_id = uid), '[]'),
    'billing_events', coalesce((select jsonb_agg(to_jsonb(x) - 'stripe_ref') from billing_events x where x.user_id = uid), '[]'),
    'tax_details', (select to_jsonb(x) - 'user_id' from tax_details x where x.user_id = uid),
    'identity_verification', (select to_jsonb(x) - 'user_id' - 'photos' from identity_verifications x where x.user_id = uid),
    'blocked_users', coalesce((select jsonb_agg(jsonb_build_object('blocked_id', x.blocked_id, 'created_at', x.created_at)) from user_blocks x where x.blocker_id = uid), '[]'),
    'reports_made', coalesce((select jsonb_agg(to_jsonb(x) - 'admin_note' - 'resolved_by') from user_reports x where x.reporter_id = uid), '[]'),
    'passkeys', coalesce((select jsonb_agg(jsonb_build_object('device_label', x.device_label, 'created_at', x.created_at, 'last_used_at', x.last_used_at)) from webauthn_credentials x where x.user_id = uid), '[]')
  );
end $$;

create or replace function public.delete_my_account() returns jsonb
language plpgsql security definer set search_path = public, auth, storage as $$
declare
  uid uuid := auth.uid();
  files jsonb;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from admins where user_id = uid) then raise exception 'is_admin'; end if;
  if exists (select 1 from bookings where user_id = uid and status in ('confirmed','awaiting','upcoming') and date >= current_date)
     or exists (select 1 from jobs where cleaner_uid = uid and status in ('pending','approved','modified') and date >= current_date) then
    raise exception 'active_bookings';
  end if;
  if exists (select 1 from connected_listings where user_id = uid and billing_active)
     or exists (select 1 from users where id = uid and subscription_status in ('active','trialing','past_due')) then
    raise exception 'active_subscription';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'path', name)), '[]') into files
    from storage.objects
   where (bucket_id = 'evidence' and name like uid::text || '/id/%')
      or (bucket_id = 'proofs' and name like uid::text || '/profile/%');

  delete from cards where user_id = uid;
  delete from push_subscriptions where user_id = uid;
  delete from webauthn_credentials where user_id = uid;
  delete from identity_verifications where user_id = uid;
  delete from property_members where user_id = uid;
  delete from user_blocks where blocker_id = uid or blocked_id = uid;
  delete from notifications where user_id = uid;
  delete from tax_reminders where user_id = uid;
  delete from external_bookings where user_id = uid;
  delete from connected_listings where user_id = uid;
  delete from addresses where user_id = uid;

  update jobs set customer_phone = null where customer_uid = uid;
  update bookings set cleaner_photo = null where cleaner_id = uid::text;
  update reviews set author = 'Former customer' where author_id = uid;

  update users set
    name = 'Deleted user', email = null, phone = null, is_agent = false, launch_side = 'customer',
    agent_profile = null, favourites = '[]'::jsonb,
    email_verify_token = null, email_notifications = false, push_notifications = false,
    marketing_opt_in = false, promo_push = false
  where id = uid;

  delete from auth.mfa_factors where user_id = uid;
  delete from auth.identities where user_id = uid;
  delete from auth.sessions where user_id = uid;
  delete from auth.refresh_tokens where user_id = uid::text;
  update auth.users set
    email = 'deleted-' || uid || '@deleted.invalid', phone = null, encrypted_password = '',
    raw_user_meta_data = '{}'::jsonb, banned_until = now() + interval '100 years'
  where id = uid;

  update audit_log set
    old_data = old_data - array['name','email','phone','agent_profile','favourites','referral_code','email_verify_token'],
    new_data = new_data - array['name','email','phone','agent_profile','favourites','referral_code','email_verify_token']
  where entity_type = 'user' and entity_id = uid::text;
  update audit_log set
    old_data = old_data - array['address','apartment_number','floor','lat','lng','photo_url','nickname'],
    new_data = new_data - array['address','apartment_number','floor','lat','lng','photo_url','nickname']
  where entity_type = 'address' and coalesce(new_data ->> 'user_id', old_data ->> 'user_id') = uid::text;
  update audit_log set ip = null, user_agent = null where actor_uid = uid;

  insert into audit_log (entity_type, entity_id, action, actor_uid)
  values ('user', uid::text, 'account_deleted', uid);

  return files;
end $$;

revoke execute on function public.export_my_data() from public, anon;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- Referrer's view of the accounts they referred: short name, ID status, rating and
-- the last 13 months of completed / cleaner-cancelled jobs (feeds the monthly bonus).
create or replace function public.my_referees() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'name', trim(split_part(coalesce(r.name, ''), ' ', 1) || ' ' ||
            coalesce(nullif(left(split_part(r.name, ' ', 2), 1), '') || '.', '')),
    'joined', r.created_at,
    'verified', exists (select 1 from identity_verifications v where v.user_id = r.id and v.status = 'verified'),
    'avg_rating', coalesce(r.customer_rating, 0),
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id, 'date', j.date, 'duration_hours', j.duration_hours, 'rate_per_hour', j.rate_per_hour,
        'cleaner_pay', j.cleaner_pay, 'status', j.status, 'cleaner_cancelled_at', j.cleaner_cancelled_at))
      from jobs j
      where j.cleaner_uid = r.id and j.date >= (current_date - interval '13 months')
        and (j.status = 'completed' or j.cleaner_cancelled_at is not null)), '[]'::jsonb)
  ) order by r.created_at desc), '[]'::jsonb)
  from users me
  join users r on r.referred_by_code = me.referral_code and r.id <> me.id
  where me.id = auth.uid() and me.referral_code is not null;
$$;
revoke execute on function public.my_referees() from public, anon;
grant execute on function public.my_referees() to authenticated;

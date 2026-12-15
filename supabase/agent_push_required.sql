-- Agents must keep push notifications on to be bookable (2026-12-15).
-- "Paused" is computed live from push_subscriptions (no stored flag), so it
-- releases automatically the moment the cleaner re-enables notifications.
--
-- public_agents is copied from the live definition (pg_get_viewdef) with one
-- extra condition at the end. Anyone re-creating this view later (e.g. business
-- accounts Phase 3) must copy the live definition again to keep the push filter.

create or replace view public_agents as
 SELECT id,
    name,
    agent_profile - 'payoutName'::text - 'payoutNumber'::text - 'payoutExpiry'::text - 'payoutIban'::text AS agent_profile,
    customer_rating,
    customer_reviews_count,
    account_no
   FROM users u
  WHERE is_agent = true AND agent_status = 'approved'::text AND COALESCE((agent_profile ->> 'rateWeekday'::text)::numeric, 0::numeric) > 0::numeric AND COALESCE((agent_profile ->> 'rateWeekend'::text)::numeric, 0::numeric) > 0::numeric AND jsonb_typeof(agent_profile -> 'serviceCities'::text) = 'array'::text AND jsonb_array_length(agent_profile -> 'serviceCities'::text) > 0 AND (EXISTS ( SELECT 1
           FROM jsonb_each(COALESCE(u.agent_profile -> 'daySchedule'::text, '{}'::jsonb)) d(key, value)
          WHERE jsonb_typeof(d.value) = 'array'::text AND jsonb_array_length(d.value) > 0)) AND COALESCE(agent_profile ->> 'payoutType'::text, ''::text) <> ''::text AND (EXISTS ( SELECT 1
           FROM identity_verifications iv
          WHERE iv.user_id = u.id AND iv.status = 'verified'::text)) AND (NOT is_test OR (EXISTS ( SELECT 1
           FROM users me
          WHERE me.id = auth.uid() AND me.is_test)))
    AND (EXISTS ( SELECT 1
           FROM push_subscriptions s
          WHERE s.user_id = u.id));

-- E2E accounts run with service workers blocked, so they can't subscribe for
-- real. A placeholder row keeps the test cleaner bookable/able to accept.
-- send-push can't parse these keys, so the row is never pruned as stale.
insert into push_subscriptions (endpoint, user_id, p256dh, auth)
select 'https://e2e.invalid/push/' || u.id, u.id, 'e2e-placeholder', 'e2e-placeholder'
  from users u
 where u.is_test
on conflict (endpoint) do nothing;

-- "Paused since" for admin review only. Pausing itself stays live (above);
-- this just timestamps the moment the last device went away.
alter table users add column if not exists push_paused_at timestamptz;

create or replace function track_push_paused() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update users set push_paused_at = null where id = new.user_id and push_paused_at is not null;
  elsif not exists (select 1 from push_subscriptions where user_id = old.user_id) then
    update users set push_paused_at = now() where id = old.user_id and push_paused_at is null;
  end if;
  return null;
end $$;

drop trigger if exists push_paused_track on push_subscriptions;
create trigger push_paused_track after insert or delete on push_subscriptions
  for each row execute function track_push_paused();

-- Admin escalation: one email per job still pending near start / on a paused
-- cleaner. admin-api {action:"nearStart"} records sent alerts here.
create table if not exists admin_alerts (
  key text primary key,
  at timestamptz not null default now()
);
alter table admin_alerts enable row level security;

select cron.unschedule('admin-near-start-15min') where exists (select 1 from cron.job where jobname = 'admin-near-start-15min');
-- Uses the same service-role bearer as admin-digest-daily (copy it from that job).
select cron.schedule('admin-near-start-15min', '*/15 * * * *', $c$
  select net.http_post(
    url := 'https://cpudfwfepexswgmqdbnm.functions.supabase.co/admin-api',
    headers := (select jsonb_build_object('Authorization', substring(command from 'Bearer [A-Za-z0-9_\.\-]+'), 'Content-Type', 'application/json')
                  from cron.job where jobname = 'admin-digest-daily'),
    body := '{"action":"nearStart"}'::jsonb
  )
$c$);

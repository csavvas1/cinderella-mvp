-- Cleaner approval: agents stay hidden from the marketplace until an admin
-- approves their setup. Status flow:
--   setup -> review (cleaner submits) -> approved | changes (admin decides)
--   changes -> review (cleaner resubmits)
--   approved -> review (cleaner changes payout or re-submits ID)
-- Clients may only move a row INTO 'review'; approve / request changes is
-- server-side only (admin-api with the service role).

alter table users add column if not exists agent_status text not null default 'setup';
alter table users add column if not exists agent_review_note text;
-- first approval; agent views stay unlocked after it even while re-reviewed
alter table users add column if not exists agent_approved_at timestamptz;
do $$ begin
  alter table users add constraint users_agent_status_chk
    check (agent_status in ('setup', 'review', 'approved', 'changes'));
exception when duplicate_object then null; end $$;

-- grandfather agents that are already live so nobody disappears
update users set agent_status = 'approved', agent_approved_at = coalesce(agent_approved_at, created_at)
where agent_status = 'setup' and id in (select id from public_agents);

create or replace function users_agent_status_guard() returns trigger
language plpgsql as $$
begin
  if is_server_role() then return new; end if;
  if tg_op = 'INSERT' then
    new.agent_status := 'setup';
    new.agent_review_note := null;
    new.agent_approved_at := null;
    return new;
  end if;
  new.agent_review_note := old.agent_review_note;
  new.agent_approved_at := old.agent_approved_at;
  if new.agent_status is distinct from old.agent_status
     and not (new.agent_status = 'review' and old.agent_status in ('setup', 'changes', 'approved')) then
    new.agent_status := old.agent_status;
  end if;
  -- payout details changed on a live profile: back to review
  if old.agent_status = 'approved' and (
       coalesce(new.agent_profile ->> 'payoutType', '')   is distinct from coalesce(old.agent_profile ->> 'payoutType', '')
    or coalesce(new.agent_profile ->> 'payoutName', '')   is distinct from coalesce(old.agent_profile ->> 'payoutName', '')
    or coalesce(new.agent_profile ->> 'payoutNumber', '') is distinct from coalesce(old.agent_profile ->> 'payoutNumber', '')
    or coalesce(new.agent_profile ->> 'payoutIban', '')   is distinct from coalesce(old.agent_profile ->> 'payoutIban', '')
  ) then
    new.agent_status := 'review';
  end if;
  return new;
end $$;

drop trigger if exists users_agent_status_guard on users;
create trigger users_agent_status_guard
  before insert or update on users
  for each row execute function users_agent_status_guard();

-- a new ID submission on a live profile also goes back to review
create or replace function idv_agent_back_to_review() returns trigger
language plpgsql as $$
begin
  if is_server_role() then return new; end if;
  update users set agent_status = 'review'
  where id = new.user_id and agent_status = 'approved';
  return new;
end $$;

drop trigger if exists idv_agent_back_to_review on identity_verifications;
create trigger idv_agent_back_to_review
  after insert or update on identity_verifications
  for each row execute function idv_agent_back_to_review();

create or replace view public_agents as
select u.id, u.name,
  u.agent_profile - 'payoutName' - 'payoutNumber' - 'payoutExpiry' - 'payoutIban' as agent_profile,
  u.customer_rating, u.customer_reviews_count, u.account_no
from users u
where u.is_agent = true
  and u.agent_status = 'approved'
  and coalesce((u.agent_profile ->> 'rateWeekday')::numeric, 0) > 0
  and coalesce((u.agent_profile ->> 'rateWeekend')::numeric, 0) > 0
  and jsonb_typeof(u.agent_profile -> 'serviceCities') = 'array'
  and jsonb_array_length(u.agent_profile -> 'serviceCities') > 0
  and exists (select 1 from jsonb_each(coalesce(u.agent_profile -> 'daySchedule', '{}'::jsonb)) d
              where jsonb_typeof(d.value) = 'array' and jsonb_array_length(d.value) > 0)
  and coalesce(u.agent_profile ->> 'payoutType', '') <> ''
  and exists (select 1 from identity_verifications iv where iv.user_id = u.id and iv.status = 'verified')
  and (not u.is_test or exists (select 1 from users me where me.id = auth.uid() and me.is_test));

revoke insert, update, delete, truncate, trigger, references on public_agents from anon, authenticated;
grant select on public_agents to anon, authenticated;

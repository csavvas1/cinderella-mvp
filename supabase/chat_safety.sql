-- ============================================================================
-- Chat safety: block + report, and tighter messaging RLS.
--  * messages: a party can only post as themselves, only flip `read`, never
--    delete; posting is refused while either side has blocked the other.
--  * message_threads: parties can't be re-pointed to another user or deleted
--    from the client (deletes would wipe evidence a report relies on).
--  * user_blocks: each user manages their own block list.
--  * user_reports: users file reports; only admins (service role) read all
--    and resolve them.
-- Idempotent. Run once in the SQL Editor (or via the Management API).
-- ============================================================================

-- ---- blocks -----------------------------------------------------------------
create table if not exists user_blocks (
  blocker_id uuid not null default auth.uid() references users(id) on delete cascade,
  blocked_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on user_blocks (blocked_id);

alter table user_blocks enable row level security;
drop policy if exists "own blocks read" on user_blocks;
create policy "own blocks read" on user_blocks for select using (blocker_id = auth.uid());
drop policy if exists "own blocks add" on user_blocks;
create policy "own blocks add" on user_blocks for insert with check (blocker_id = auth.uid());
drop policy if exists "own blocks remove" on user_blocks;
create policy "own blocks remove" on user_blocks for delete using (blocker_id = auth.uid());
revoke update on user_blocks from anon, authenticated;

-- Is there a block either way between a and b? Answers only when the caller is
-- one of the two, so it can't be used to probe strangers' block lists.
create or replace function public.chat_pair_blocked(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() in (a, b) and exists (
    select 1 from user_blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
$$;

-- Blocked state of each of my threads: by_me = I blocked them (else they blocked me).
create or replace function public.chat_blocks()
returns table (thread_id uuid, by_me boolean)
language sql stable security definer set search_path = public as $$
  select t.id, bool_or(b.blocker_id = auth.uid())
  from message_threads t
  join user_blocks b
    on (b.blocker_id = t.customer_id and b.blocked_id = t.cleaner_id)
    or (b.blocker_id = t.cleaner_id and b.blocked_id = t.customer_id)
  where auth.uid() in (t.customer_id, t.cleaner_id)
  group by t.id;
$$;
revoke execute on function public.chat_blocks() from public, anon;
grant execute on function public.chat_blocks() to authenticated;
revoke execute on function public.chat_pair_blocked(uuid, uuid) from public, anon;
grant execute on function public.chat_pair_blocked(uuid, uuid) to authenticated;

-- ---- message_threads --------------------------------------------------------
drop policy if exists "thread parties" on message_threads;
drop policy if exists "thread parties read" on message_threads;
create policy "thread parties read" on message_threads for select
  using (auth.uid() = customer_id or auth.uid() = cleaner_id);
drop policy if exists "thread parties create" on message_threads;
create policy "thread parties create" on message_threads for insert
  with check ((auth.uid() = customer_id or auth.uid() = cleaner_id)
              and not public.chat_pair_blocked(customer_id, cleaner_id));
drop policy if exists "thread parties update" on message_threads;
create policy "thread parties update" on message_threads for update
  using (auth.uid() = customer_id or auth.uid() = cleaner_id)
  with check (auth.uid() = customer_id or auth.uid() = cleaner_id);
-- no delete policy: client deletes are refused

create or replace function public.message_threads_lock_parties()
returns trigger language plpgsql as $$
begin
  if auth.role() in ('authenticated', 'anon')
     and (new.customer_id <> old.customer_id or new.cleaner_id <> old.cleaner_id) then
    raise exception 'thread parties cannot change' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists message_threads_lock_parties on message_threads;
create trigger message_threads_lock_parties before update on message_threads
  for each row execute function public.message_threads_lock_parties();

-- ---- messages ---------------------------------------------------------------
drop policy if exists "thread messages" on messages;
drop policy if exists "thread messages read" on messages;
create policy "thread messages read" on messages for select
  using (exists (
    select 1 from message_threads t
    where t.id = messages.thread_id
      and (t.customer_id = auth.uid() or t.cleaner_id = auth.uid())
  ));
drop policy if exists "thread messages send" on messages;
create policy "thread messages send" on messages for insert
  with check (from_user_id = auth.uid() and exists (
    select 1 from message_threads t
    where t.id = messages.thread_id
      and (t.customer_id = auth.uid() or t.cleaner_id = auth.uid())
      and not public.chat_pair_blocked(t.customer_id, t.cleaner_id)
  ));
drop policy if exists "thread messages mark read" on messages;
create policy "thread messages mark read" on messages for update
  using (from_user_id <> auth.uid() and exists (
    select 1 from message_threads t
    where t.id = messages.thread_id
      and (t.customer_id = auth.uid() or t.cleaner_id = auth.uid())
  ))
  with check (true);
-- only the read flag is client-writable; body/sender/thread are immutable
revoke update on messages from anon, authenticated;
grant update (read) on messages to authenticated;
-- no delete policy: client deletes are refused

-- ---- reports ----------------------------------------------------------------
create table if not exists user_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references users(id) on delete cascade,
  reported_id uuid not null references users(id) on delete cascade,
  thread_id   uuid references message_threads(id) on delete set null,
  reason      text not null check (reason in ('harassment','spam','scam','inappropriate','off_platform','other')),
  details     text not null default '' check (char_length(details) <= 1000),
  status      text not null default 'open' check (status in ('open','actioned','dismissed')),
  admin_note  text not null default '',
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references users(id) on delete set null,
  check (reporter_id <> reported_id)
);
create index if not exists user_reports_status_idx on user_reports (status, created_at desc);
create index if not exists user_reports_reported_idx on user_reports (reported_id);
-- one open report per reporter -> reported pair (stops report spam)
create unique index if not exists user_reports_one_open
  on user_reports (reporter_id, reported_id) where status = 'open';

alter table user_reports enable row level security;
drop policy if exists "file report" on user_reports;
create policy "file report" on user_reports for insert
  with check (
    reporter_id = auth.uid()
    and (thread_id is null or exists (
      select 1 from message_threads t
      where t.id = user_reports.thread_id
        and auth.uid() in (t.customer_id, t.cleaner_id)
        and user_reports.reported_id in (t.customer_id, t.cleaner_id)
    ))
  );
drop policy if exists "read own reports" on user_reports;
create policy "read own reports" on user_reports for select using (reporter_id = auth.uid());
-- clients may only supply who/why; status + admin fields are server-owned
revoke insert, update, delete on user_reports from anon, authenticated;
grant insert (reported_id, thread_id, reason, details) on user_reports to authenticated;
-- reporters see their own reports but never the moderator's note or who resolved it
revoke select on user_reports from anon, authenticated;
grant select (id, reporter_id, reported_id, thread_id, reason, details, status, created_at, resolved_at) on user_reports to authenticated;

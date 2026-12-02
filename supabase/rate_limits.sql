-- ============================================================================
-- Rate limits.
--  * rate_hit(key, window, max): fixed-window counter used by Edge Functions
--    (service role only) to throttle email / push / notify / places calls.
--  * messages: per-sender cap enforced in the database, so a modified client
--    can't flood a chat. Body length capped too.
--  * user_reports: per-reporter daily cap.
-- Idempotent. Run once in the SQL Editor (or via the Management API).
-- ============================================================================

create table if not exists rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         int not null default 0,
  primary key (key, window_start)
);
alter table rate_limits enable row level security;
-- no policies: only the service role (bypasses RLS) touches this table
revoke all on rate_limits from anon, authenticated;

-- Records one hit for `p_key` in the current fixed window and returns true
-- while the caller is within `p_max` hits for that window.
create or replace function public.rate_hit(p_key text, p_window_secs int, p_max int)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_secs) * p_window_secs);
  n int;
begin
  insert into rate_limits (key, window_start, hits) values (p_key, w, 1)
  on conflict (key, window_start) do update set hits = rate_limits.hits + 1
  returning hits into n;
  if random() < 0.01 then
    delete from rate_limits where window_start < now() - interval '2 days';
  end if;
  return n <= p_max;
end $$;
revoke execute on function public.rate_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_hit(text, int, int) to service_role;

-- ---- messages ---------------------------------------------------------------
create index if not exists messages_sender_idx on messages (from_user_id, created_at desc);

alter table messages drop constraint if exists messages_body_len;
alter table messages add constraint messages_body_len
  check (char_length(body) between 1 and 4000) not valid;

create or replace function public.messages_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.role() not in ('authenticated', 'anon') then return new; end if;
  if (select count(*) from messages
      where from_user_id = new.from_user_id and created_at > now() - interval '1 minute') >= 20
  then
    raise exception 'You are sending messages too quickly. Wait a minute and try again.'
      using errcode = 'P0429';
  end if;
  if (select count(*) from messages
      where from_user_id = new.from_user_id and created_at > now() - interval '1 day') >= 500
  then
    raise exception 'Daily message limit reached. Try again tomorrow.' using errcode = 'P0429';
  end if;
  return new;
end $$;
drop trigger if exists messages_rate_limit on messages;
create trigger messages_rate_limit before insert on messages
  for each row execute function public.messages_rate_limit();

-- ---- message_threads --------------------------------------------------------
create or replace function public.message_threads_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.role() not in ('authenticated', 'anon') then return new; end if;
  if (select count(*) from message_threads
      where auth.uid() in (customer_id, cleaner_id) and created_at > now() - interval '1 hour') >= 30
  then
    raise exception 'Too many new chats. Try again later.' using errcode = 'P0429';
  end if;
  return new;
end $$;
drop trigger if exists message_threads_rate_limit on message_threads;
create trigger message_threads_rate_limit before insert on message_threads
  for each row execute function public.message_threads_rate_limit();

-- ---- user_reports -----------------------------------------------------------
create index if not exists user_reports_reporter_idx on user_reports (reporter_id, created_at desc);

create or replace function public.user_reports_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.role() not in ('authenticated', 'anon') then return new; end if;
  if (select count(*) from user_reports
      where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 10
  then
    raise exception 'Report limit reached. Try again tomorrow.' using errcode = 'P0429';
  end if;
  return new;
end $$;
drop trigger if exists user_reports_rate_limit on user_reports;
create trigger user_reports_rate_limit before insert on user_reports
  for each row execute function public.user_reports_rate_limit();

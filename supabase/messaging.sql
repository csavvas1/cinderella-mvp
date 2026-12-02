-- ============================================================================
-- Real customer <-> cleaner messaging.
-- Two tables: message_threads (one conversation per customer/cleaner/job) and
-- messages (the individual chat lines). RLS lets ONLY the two parties on a
-- thread read/write it. Realtime is enabled so new messages arrive instantly.
-- Run once in the Supabase SQL Editor.
-- ============================================================================

create table if not exists message_threads (
  id              uuid primary key default gen_random_uuid(),
  customer_id     uuid not null references users(id) on delete cascade,
  cleaner_id      uuid not null references users(id) on delete cascade,
  job_id          uuid references jobs(id) on delete set null,   -- job context (jobs.id is uuid)
  subject         text not null default '',
  last_message_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  -- one thread per (customer, cleaner) pair — Messenger-style. job_id is kept as
  -- context only (see messaging_one_thread_per_pair.sql for the migration).
  unique (customer_id, cleaner_id)
);
create index if not exists message_threads_customer_idx on message_threads (customer_id);
create index if not exists message_threads_cleaner_idx  on message_threads (cleaner_id);

create table if not exists messages (
  id           uuid primary key default gen_random_uuid(),
  thread_id    uuid not null references message_threads(id) on delete cascade,
  from_user_id uuid not null references users(id) on delete cascade,
  body         text not null,
  read         boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists messages_thread_idx on messages (thread_id, created_at);

-- ---------------------------------------------------------------------------
-- RLS: a thread (and its messages) is visible/writable ONLY to its two parties.
-- ---------------------------------------------------------------------------
alter table message_threads enable row level security;
drop policy if exists "thread parties" on message_threads;
create policy "thread parties" on message_threads for all
  using (auth.uid() = customer_id or auth.uid() = cleaner_id)
  with check (auth.uid() = customer_id or auth.uid() = cleaner_id);

alter table messages enable row level security;
drop policy if exists "thread messages" on messages;
create policy "thread messages" on messages for all
  using (exists (
    select 1 from message_threads t
    where t.id = messages.thread_id
      and (t.customer_id = auth.uid() or t.cleaner_id = auth.uid())
  ))
  with check (exists (
    select 1 from message_threads t
    where t.id = messages.thread_id
      and (t.customer_id = auth.uid() or t.cleaner_id = auth.uid())
  ));

-- ---------------------------------------------------------------------------
-- Realtime: publish inserts/updates so the client subscription fires live.
-- (If a table is already in the publication this errors harmlessly — ignore.)
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table messages;
alter publication supabase_realtime add table message_threads;

-- ---------------------------------------------------------------------------
-- Contact masking: phone numbers (7+ digits), emails, links and off-platform
-- messaging apps are replaced with [hidden] on insert/update, so bookings stay
-- in the app. Mirrors maskContact() in src/data/messages.ts. Existing rows are
-- left as they are. Dates like 2026-12-04 / 04.12.2026 are not treated as
-- phones; 4-6 digit door/key codes pass through.
-- ---------------------------------------------------------------------------
create or replace function mask_contact_info(src text) returns text
language plpgsql immutable as $$
declare
  res text := src;
  m text;
begin
  if src is null then return src; end if;
  res := regexp_replace(res, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[hidden]', 'g');
  res := regexp_replace(res, '(https?://|www\.)\S+', '[hidden]', 'gi');
  res := regexp_replace(res, '\y[A-Za-z0-9-]+\.(com|net|org|cy|gr|io|me|co|uk|eu|info|biz|app|link|ly)\y(/\S*)?', '[hidden]', 'gi');
  for m in select (regexp_matches(res, '\+?\d[\d ().-]{5,}\d', 'g'))[1] loop
    if length(regexp_replace(m, '\D', '', 'g')) >= 7
       and m !~ '^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}[.:]\d{2} ?- ?\d{1,2}[.:]\d{2})$' then
      res := replace(res, m, '[hidden]');
    end if;
  end loop;
  res := regexp_replace(res, '\y(whats ?app|viber|telegram|instagram|snapchat|wechat|imessage|facetime)\y', '[hidden]', 'gi');
  return res;
end $$;

create or replace function messages_mask_contact() returns trigger
language plpgsql as $$
begin
  new.body := mask_contact_info(new.body);
  return new;
end $$;

drop trigger if exists messages_mask_contact on messages;
create trigger messages_mask_contact
  before insert or update of body on messages
  for each row execute function messages_mask_contact();

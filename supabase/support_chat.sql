-- In-app support chat: one conversation per user, answered from the admin
-- dashboard (admin-api, service role). Users only ever post as themselves.

create table if not exists support_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  from_admin  boolean not null default false,
  author_id   uuid references users(id) on delete set null,
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  read        boolean not null default false,
  created_at  timestamptz not null default now()
);

create index if not exists support_messages_user_idx on support_messages (user_id, created_at);
create index if not exists support_messages_unread_idx on support_messages (from_admin, read) where not read;

-- Admin-side state per conversation (resolved flag). Only the service role touches it.
create table if not exists support_threads (
  user_id      uuid primary key references users(id) on delete cascade,
  resolved_at  timestamptz,
  resolved_by  uuid references users(id) on delete set null
);
alter table support_threads enable row level security;

alter table support_messages enable row level security;

drop policy if exists "support own read" on support_messages;
create policy "support own read" on support_messages for select
  using (user_id = auth.uid());

drop policy if exists "support own send" on support_messages;
create policy "support own send" on support_messages for insert
  with check (user_id = auth.uid() and author_id = auth.uid() and from_admin = false and read = false);

-- Users may only flip `read` on replies addressed to them.
drop policy if exists "support mark read" on support_messages;
create policy "support mark read" on support_messages for update
  using (user_id = auth.uid() and from_admin)
  with check (user_id = auth.uid() and from_admin);
revoke update on support_messages from authenticated, anon;
grant update (read) on support_messages to authenticated;

-- A new user message reopens a resolved conversation.
create or replace function support_reopen() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.from_admin then
    update support_threads set resolved_at = null, resolved_by = null where user_id = new.user_id;
  end if;
  return new;
end $$;
drop trigger if exists support_reopen on support_messages;
create trigger support_reopen after insert on support_messages for each row execute function support_reopen();

alter publication supabase_realtime add table support_messages;

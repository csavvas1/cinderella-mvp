-- Per-recipient record of every announcement (admin_actions row with action='broadcast').
-- push/email: sent | failed | opted_out | no_device | no_email, null when the channel was not used
-- (or unknown for announcements sent before this table existed).

create table if not exists announcement_recipients (
  id uuid primary key default gen_random_uuid(),
  action_id bigint not null references admin_actions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  notification_id uuid references notifications(id) on delete set null,
  inapp boolean not null default false,
  push text,
  email text,
  created_at timestamptz not null default now()
);
create index if not exists announcement_recipients_action_idx on announcement_recipients(action_id);
create index if not exists announcement_recipients_user_idx on announcement_recipients(user_id);

-- admin-only (service role); RLS on with no policies
alter table announcement_recipients enable row level security;

-- Backfill past announcements from their in-app notifications (push/email outcome unknown).
insert into announcement_recipients (action_id, user_id, notification_id, inapp, created_at)
select a.id, n.user_id, n.id, true, n.created_at
from admin_actions a
join notifications n
  on n.kind = 'broadcast'
 and n.title = a.detail->>'title'
 and n.created_at between a.at - interval '10 minutes' and a.at + interval '1 minute'
where a.action = 'broadcast'
  and not exists (select 1 from announcement_recipients r where r.action_id = a.id);

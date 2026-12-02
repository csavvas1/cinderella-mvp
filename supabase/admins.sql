-- Admin allow-list for the admin dashboard (admin-api Edge Function).
-- RLS on with NO policies: only the service role can read/write it, so no
-- client can grant itself admin.
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

insert into public.admins (user_id)
select id from public.users
where email in ('savvas.chrysostomou@yahoo.com', 'chrysostomousavvas@gmail.com')
on conflict do nothing;

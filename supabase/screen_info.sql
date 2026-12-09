-- Temporary layout diagnostics: admins tap "Screen info" in Profile and the
-- device's real viewport / safe-area numbers land here. Insert-only for admins;
-- read via the service role. Drop the table + function once layout debugging is done.
create table if not exists public.screen_info (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null check (pg_column_size(data) <= 8000),
  created_at timestamptz not null default now()
);
alter table public.screen_info enable row level security;
revoke all on public.screen_info from anon, authenticated;
grant insert on public.screen_info to authenticated;

-- public.admins is closed to clients, so the policy checks it via a definer fn.
create or replace function public.screen_info_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.screen_info_is_admin() from public, anon;
grant execute on function public.screen_info_is_admin() to authenticated;

drop policy if exists "admins insert own screen info" on public.screen_info;
create policy "admins insert own screen info" on public.screen_info
  for insert to authenticated
  with check (user_id = auth.uid() and public.screen_info_is_admin());

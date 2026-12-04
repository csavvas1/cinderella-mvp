-- In-app "Rate the app" feedback. Users can insert their own rows only;
-- nobody can read them from the client (admin reads via service role).
create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  message text check (char_length(message) <= 2000),
  app_version text check (char_length(app_version) <= 20),
  created_at timestamptz not null default now()
);
alter table public.app_feedback enable row level security;
drop policy if exists "insert own feedback" on public.app_feedback;
create policy "insert own feedback" on public.app_feedback
  for insert to authenticated with check (user_id = auth.uid());

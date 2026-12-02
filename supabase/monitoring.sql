-- ============================================================================
-- Monitoring: edge function errors + admin action log.
--   function_errors - written by _shared/http.ts serve() on throw or 5xx
--   admin_actions   - written by admin-api on mutations and PII views
-- Both are service-role only (RLS on, no policies) and append-only in practice.
-- ============================================================================

create table if not exists public.function_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  fn text not null,
  status int not null,
  method text,
  path text,
  message text
);
create index if not exists function_errors_at_idx on public.function_errors (at desc);
create index if not exists function_errors_fn_at_idx on public.function_errors (fn, at desc);
alter table public.function_errors enable row level security;
revoke all on public.function_errors from anon, authenticated;

create table if not exists public.admin_actions (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_uid uuid not null,
  action text not null,
  target_type text,
  target_id text,
  detail jsonb
);
create index if not exists admin_actions_at_idx on public.admin_actions (at desc);
alter table public.admin_actions enable row level security;
revoke all on public.admin_actions from anon, authenticated;

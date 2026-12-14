-- Admin Overview "Issues" that an admin has marked resolved. Issues are computed live by
-- admin-api overview(); a row here hides the issue with the same key. For the rolling
-- "function_errors" issue, resolved_at is the cut-off: only errors after it raise it again.
create table if not exists public.admin_issue_resolutions (
  key text primary key,
  kind text not null,
  title text,
  resolved_at timestamptz not null default now(),
  resolved_by uuid not null
);
alter table public.admin_issue_resolutions enable row level security;
revoke all on public.admin_issue_resolutions from anon, authenticated;

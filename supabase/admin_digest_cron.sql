-- ============================================================================
-- Daily admin issues digest via pg_cron + pg_net (admin-api, action "digest").
-- 06:00 UTC = 08:00 Nicosia in winter (09:00 in summer). Skipped when no issues.
-- Substitute the real SERVICE ROLE key at apply time; do NOT commit it.
-- Apply to project cpudfwfepexswgmqdbnm.
-- ============================================================================
select cron.schedule('admin-digest-daily', '0 6 * * *', $$
  select net.http_post(
    url := 'https://cpudfwfepexswgmqdbnm.functions.supabase.co/admin-api',
    headers := jsonb_build_object(
      'Authorization', 'Bearer <SERVICE_ROLE_KEY>',
      'Content-Type', 'application/json'
    ),
    body := '{"action":"digest"}'::jsonb
  )
$$);

-- Inspect / manage:
--   select jobname, schedule, active from cron.job where jobname = 'admin-digest-daily';
--   select cron.unschedule(jobid) from cron.job where jobname = 'admin-digest-daily';

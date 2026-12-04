-- ============================================================================
-- Schedule the beds24-messages edge function every 3 minutes via pg_cron + pg_net.
-- Beds24 has no message webhook, so guest messages are pulled by polling.
-- NOT APPLIED yet — apply once a valid Beds24 token is in place.
--
-- Prereqs (already applied): the pg_cron and pg_net extensions.
--
-- The Authorization bearer is the project SERVICE ROLE key. Do NOT commit the
-- real key — fetch it from the dashboard (Settings → API) or the Management API
-- and substitute below when applying.
-- ============================================================================
select cron.schedule('beds24-messages-3min', '*/3 * * * *', $$
  select net.http_post(
    url := 'https://cpudfwfepexswgmqdbnm.functions.supabase.co/beds24-messages',
    headers := jsonb_build_object(
      'Authorization', 'Bearer <SERVICE_ROLE_KEY>',
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  )
$$);

-- Inspect / manage:
--   select jobname, schedule, active from cron.job where jobname = 'beds24-messages-3min';
--   select * from cron.job_run_details order by start_time desc limit 10;
--   select cron.unschedule(jobid) from cron.job where jobname = 'beds24-messages-3min';

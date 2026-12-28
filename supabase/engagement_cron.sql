-- Engagement pg_cron jobs. Times are UTC. Apply with <SERVICE_ROLE_KEY> substituted at apply time only.

-- Nightly after auto-complete-past-daily (22:20 UTC): Team builder + refresh rollups.
select cron.unschedule('engagement-nightly') where exists (select 1 from cron.job where jobname = 'engagement-nightly');
select cron.schedule('engagement-nightly', '40 22 * * *', $$ select public.engagement_nightly(); $$);

-- Sunday recap: 16:00 and 17:00 UTC; cleaner-recap sends only when it is 19:xx in Cyprus,
-- so exactly one of the two calls sends, in both summer and winter time.
select cron.unschedule('cleaner-recap') where exists (select 1 from cron.job where jobname = 'cleaner-recap');
select cron.schedule('cleaner-recap', '0 16,17 * * 0', $$
  select net.http_post(
    url := 'https://cpudfwfepexswgmqdbnm.functions.supabase.co/cleaner-recap',
    headers := jsonb_build_object(
      'Authorization', 'Bearer <SERVICE_ROLE_KEY>',
      'Content-Type', 'application/json'
    )
  )
$$);

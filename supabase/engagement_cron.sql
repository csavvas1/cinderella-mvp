-- Engagement pg_cron jobs. Times are UTC. Apply with <SERVICE_ROLE_KEY> substituted at apply time only.

-- Nightly after auto-complete-past-daily (22:20 UTC): Team builder + refresh rollups.
select cron.unschedule('engagement-nightly') where exists (select 1 from cron.job where jobname = 'engagement-nightly');
select cron.schedule('engagement-nightly', '40 22 * * *', $$ select public.engagement_nightly(); $$);

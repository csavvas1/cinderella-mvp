-- ============================================================================
-- Expire unanswered booking requests. A pending job must be accepted within
-- 1 hour of the alert (or before the cleaning starts, whichever is sooner).
-- Past the deadline: job -> declined (outcome 'expired'), booking -> declined,
-- and both sides get an in-app notification. Pure SQL on pg_cron.
--
-- Runs every 5 minutes. Idempotent: only still-pending rows past their deadline
-- are touched. Apply to project cpudfwfepexswgmqdbnm.
-- ============================================================================

create or replace function expire_stale_requests()
returns void language sql security definer set search_path = public as $$
  with exp as (
    update jobs j
       set status = 'declined', outcome = 'expired', outcome_at = now()
     where j.status = 'pending'
       and now() >= least(
             coalesce(j.alerted_at, j.created_at) + interval '1 hour',
             (j.date + j.time::time) at time zone 'Europe/Nicosia')
    returning j.id, j.booking_id, j.customer_uid, j.cleaner_uid, j.customer_name, j.date, j.time
  ), bk as (
    update bookings b
       set status = 'declined'
      from exp
     where b.id = exp.booking_id and b.status = 'awaiting'
    returning b.id, b.cleaner_name
  ), to_customer as (
    insert into notifications (id, user_id, audience, kind, title, body, read, booking_id, job_id, created_at)
    select gen_random_uuid(), exp.customer_uid, 'customer', 'booking_expired', 'Request expired',
           coalesce(bk.cleaner_name, 'Your cleaner') || ' didn''t respond in time for '
             || to_char(exp.date, 'FMDD Mon') || ' at ' || exp.time || '. Try another cleaner.',
           false, exp.booking_id, exp.id, now()
      from exp left join bk on bk.id = exp.booking_id
     where exp.customer_uid is not null
    returning 1
  )
  insert into notifications (id, user_id, audience, kind, title, body, read, booking_id, job_id, created_at)
  select gen_random_uuid(), exp.cleaner_uid, 'agent', 'request_expired', 'Request expired',
         'The request from ' || coalesce(exp.customer_name, 'a customer') || ' for '
           || to_char(exp.date, 'FMDD Mon') || ' at ' || exp.time || ' expired without a reply.',
         false, exp.booking_id, exp.id, now()
    from exp
   where exp.cleaner_uid is not null;
$$;

revoke all on function expire_stale_requests() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'expire-stale-requests';
exception when others then null; end $$;

select cron.schedule('expire-stale-requests', '*/5 * * * *', $$
  select expire_stale_requests();
$$);

-- Inspect:
--   select jobname, schedule, active from cron.job where jobname='expire-stale-requests';

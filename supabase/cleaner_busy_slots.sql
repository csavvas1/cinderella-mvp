-- Busy slots for every real cleaner across ALL customers, so availability and
-- auto-accept checks see other customers' jobs (prevents double-booking).
-- Security definer bypasses jobs RLS but returns only schedule columns: no
-- customer identity, address or pay leaks.
create or replace function public.cleaner_busy_slots()
returns table(cleaner_id uuid, slot_id uuid, date date, "time" text, duration_hours numeric, status text)
language sql
security definer
set search_path = public
stable
as $$
  select j.cleaner_uid, coalesce(j.booking_id, j.id), j.date, j.time::text, j.duration_hours, j.status::text
  from jobs j
  where j.cleaner_uid is not null
    and j.status in ('pending', 'approved', 'modified')
    and j.date >= (now() at time zone 'Europe/Nicosia')::date
$$;

revoke all on function public.cleaner_busy_slots() from public, anon;
grant execute on function public.cleaner_busy_slots() to authenticated;

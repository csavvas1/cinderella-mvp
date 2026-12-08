-- Saved promotion events: reusable promo templates (e.g. "Christmas week").
-- starts_on/ends_on keep the template dates; only month/day + length matter.
-- Applying an event creates a normal fee_promos row (event_id set) for its next
-- occurrence plus an announcement draft (never sent automatically). Events with
-- auto_yearly are applied by a daily cron LEAD_DAYS before they start.

create table if not exists promo_events (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(trim(label)) between 1 and 60),
  audience text not null default 'customers' check (audience in ('customers', 'cleaners')),
  starts_on date not null,
  ends_on date not null,
  rate numeric not null check (rate between 0 and 0.5),
  auto_yearly boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on - starts_on <= 180)
);

-- admin-only (service role); RLS on with no policies
alter table promo_events enable row level security;

drop trigger if exists audit_promo_events on promo_events;
create trigger audit_promo_events after insert or update on promo_events
  for each row execute function audit_row_change('promo_events');

alter table fee_promos add column if not exists event_id uuid references promo_events(id) on delete set null;
create index if not exists fee_promos_event_idx on fee_promos(event_id);

-- Next occurrence of an event that has not ended yet (Cyprus date).
create or replace function public.promo_event_next(e promo_events, out s date, out t date)
language plpgsql stable set search_path to 'public' as $$
declare
  today date := (now() at time zone 'Europe/Nicosia')::date;
  y int := extract(year from today)::int;
begin
  s := (e.starts_on + make_interval(years => y - extract(year from e.starts_on)::int))::date;
  t := s + (e.ends_on - e.starts_on);
  if t < today then
    s := (e.starts_on + make_interval(years => y + 1 - extract(year from e.starts_on)::int))::date;
    t := s + (e.ends_on - e.starts_on);
  end if;
end $$;

-- Creates the promo + draft for the event's next occurrence. Returns null when
-- that year's occurrence already exists.
create or replace function public.apply_promo_event(p_event uuid, p_by uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  e promo_events;
  nx record;
  promo fee_promos;
  draft_id uuid;
  cur_year int := extract(year from (now() at time zone 'Europe/Nicosia'))::int;
  d_from text; d_to text; pct text; zero boolean; title text; body text;
begin
  select * into e from promo_events where id = p_event;
  if not found then raise exception 'Event not found'; end if;
  select * into nx from promo_event_next(e);

  if exists (select 1 from fee_promos f where f.event_id = e.id
              and extract(year from f.starts_on) = extract(year from nx.s)) then
    return null;
  end if;

  insert into fee_promos (label, audience, starts_on, ends_on, rate, created_by, event_id)
  values (e.label, e.audience, nx.s, nx.t, e.rate, p_by, e.id)
  returning * into promo;

  -- mirrors promoDraft() in admin-api
  d_from := to_char(nx.s, case when extract(year from nx.s) = cur_year then 'FMDD Mon' else 'FMDD Mon YYYY' end);
  d_to := to_char(nx.t, case when extract(year from nx.t) = cur_year then 'FMDD Mon' else 'FMDD Mon YYYY' end);
  pct := trim_scale(round(e.rate * 100, 2))::text || '%';
  zero := e.rate = 0;
  if e.audience = 'cleaners' then
    title := e.label || ': ' || case when zero then 'zero commission' else pct || ' commission' end;
    body := 'For every job booked between ' || d_from || ' and ' || d_to || ', '
      || case when zero then 'you keep your full rate with no commission' else 'our commission drops to just ' || pct end
      || '. The rate is locked in when the job is booked, so more of every cleaning goes to you.';
  else
    title := e.label || ': ' || case when zero then 'no service fee' else pct || ' service fee' end;
    body := 'Book a cleaning between ' || d_from || ' and ' || d_to || ' and pay '
      || case when zero then 'no service fee at all' else 'a service fee of just ' || pct end
      || '. The lower fee is locked in the moment you book.';
  end if;

  insert into announcement_drafts (type, audience, title, body, promo_id, created_by)
  values ('promo', e.audience, left(title, 120), body, promo.id, p_by)
  returning id into draft_id;

  return jsonb_build_object('promo_id', promo.id, 'draft_id', draft_id, 'starts_on', nx.s, 'ends_on', nx.t);
end $$;

-- Daily: apply auto_yearly events whose next occurrence starts within 30 days.
create or replace function public.materialize_promo_events() returns int
language plpgsql security definer set search_path to 'public' as $$
declare
  e promo_events;
  nx record;
  n int := 0;
  today date := (now() at time zone 'Europe/Nicosia')::date;
begin
  for e in select * from promo_events where auto_yearly loop
    select * into nx from promo_event_next(e);
    if nx.s - 30 <= today and apply_promo_event(e.id, null) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function public.promo_event_next(promo_events) from public, anon, authenticated;
revoke all on function public.apply_promo_event(uuid, uuid) from public, anon, authenticated;
revoke all on function public.materialize_promo_events() from public, anon, authenticated;
grant execute on function public.apply_promo_event(uuid, uuid) to service_role;
grant execute on function public.materialize_promo_events() to service_role;
grant execute on function public.promo_event_next(promo_events) to service_role;

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'promo-events-daily';
exception when others then null; end $$;

select cron.schedule('promo-events-daily', '15 4 * * *', $$
  select materialize_promo_events();
$$);

-- Inspect:
--   select jobname, schedule, active from cron.job where jobname='promo-events-daily';

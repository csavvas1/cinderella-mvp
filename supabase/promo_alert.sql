-- Custom in-app alert text per promo (PromoBanner on /book) and separate
-- email subject/body for announcements. All optional: null = auto text.

alter table fee_promos add column if not exists alert_title text check (alert_title is null or length(alert_title) <= 60);
alter table fee_promos add column if not exists alert_body text check (alert_body is null or length(alert_body) <= 140);
alter table promo_events add column if not exists alert_title text check (alert_title is null or length(alert_title) <= 60);
alter table promo_events add column if not exists alert_body text check (alert_body is null or length(alert_body) <= 140);

alter table announcement_drafts add column if not exists email_subject text check (email_subject is null or length(email_subject) <= 150);
alter table announcement_drafts add column if not exists email_body text check (email_body is null or length(email_body) <= 4000);

-- apply_promo_event: copy the event's alert text onto the created promo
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

  insert into fee_promos (label, audience, starts_on, ends_on, rate, created_by, event_id, alert_title, alert_body)
  values (e.label, e.audience, nx.s, nx.t, e.rate, p_by, e.id, e.alert_title, e.alert_body)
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

revoke all on function public.apply_promo_event(uuid, uuid) from public, anon, authenticated;
grant execute on function public.apply_promo_event(uuid, uuid) to service_role;

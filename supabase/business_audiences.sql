-- Announcements to company owners / company staff / one company, and yearly
-- promo events for business (all companies) or a single company.
alter table announcement_drafts drop constraint if exists announcement_drafts_audience_check;
alter table announcement_drafts add constraint announcement_drafts_audience_check
  check (audience in ('all','customers','cleaners','owners','staff') or audience ~ '^company:[0-9a-f-]{36}$');

alter table promo_events drop constraint if exists promo_events_audience_check;
alter table promo_events add constraint promo_events_audience_check
  check (audience in ('customers','cleaners','business') or audience ~ '^company:[0-9a-f-]{36}$');

create or replace function apply_promo_event(p_event uuid, p_by uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e promo_events;
  nx record;
  promo fee_promos;
  draft_id uuid;
  cur_year int := extract(year from (now() at time zone 'Europe/Nicosia'))::int;
  d_from text; d_to text; pct text; zero boolean; title text; body text; aud text;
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
  aud := e.audience;
  if e.audience = 'cleaners' then
    title := e.label || ': ' || case when zero then 'zero commission' else pct || ' commission' end;
    body := 'For every job booked between ' || d_from || ' and ' || d_to || ', '
      || case when zero then 'you keep your full rate with no commission' else 'our commission drops to just ' || pct end
      || '. The rate is locked in when the job is booked, so more of every cleaning goes to you.';
  elsif e.audience = 'business' or e.audience like 'company:%' then
    if e.audience = 'business' then aud := 'owners'; end if;
    title := e.label || ': ' || case when zero then 'zero commission' else pct || ' commission' end || ' for your company';
    body := 'For every job your team is booked for between ' || d_from || ' and ' || d_to || ', '
      || case when zero then 'your company keeps the full rate with no commission' else 'our commission drops to just ' || pct end
      || '. The rate is locked in when the job is booked.';
  else
    title := e.label || ': ' || case when zero then 'no service fee' else pct || ' service fee' end;
    body := 'Book a cleaning between ' || d_from || ' and ' || d_to || ' and pay '
      || case when zero then 'no service fee at all' else 'a service fee of just ' || pct end
      || '. The lower fee is locked in the moment you book.';
  end if;

  insert into announcement_drafts (type, audience, title, body, promo_id, created_by)
  values ('promo', aud, left(title, 120), body, promo.id, p_by)
  returning id into draft_id;

  return jsonb_build_object('promo_id', promo.id, 'draft_id', draft_id, 'starts_on', nx.s, 'ends_on', nx.t);
end $$;

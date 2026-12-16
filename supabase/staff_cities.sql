-- Per-cleaner cities inside a company. The owner can narrow a cleaner to some
-- of the company's cities; a company cities change no longer wipes that choice.
alter table company_members add column if not exists cities_override text[];

create or replace function sync_staff_profile(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c companies; m company_members; rc jsonb; cities text[];
begin
  select * into m from company_members where user_id = p_user and status = 'active' and role = 'cleaner';
  if not found then return; end if;
  select * into c from companies where id = m.company_id;
  rc := coalesce(m.rate_override, c.rate_card, '{}'::jsonb);
  -- override is kept only where the company still serves the city
  select array_agg(x) into cities from unnest(coalesce(m.cities_override, '{}'::text[])) x
   where x = any(coalesce(c.cities, '{}'::text[]));
  if cities is null or cardinality(cities) = 0 then cities := coalesce(c.cities, '{}'::text[]); end if;
  update users set agent_profile = coalesce(agent_profile, '{}'::jsonb)
      || jsonb_build_object(
           'rateWeekday', coalesce((rc->>'weekday')::numeric, 0),
           'rateWeekend', coalesce((rc->>'weekend')::numeric, (rc->>'weekday')::numeric, 0),
           'serviceCities', to_jsonb(cities))
   where id = p_user;
end $$;
revoke execute on function sync_staff_profile(uuid) from public, anon, authenticated;

create or replace function members_sync_staff() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT'
      or new.rate_override is distinct from old.rate_override
      or new.cities_override is distinct from old.cities_override) then
    perform sync_staff_profile(new.user_id);
  end if;
  return null;
end $$;

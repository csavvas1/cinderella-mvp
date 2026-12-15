-- Company admins (2026-12-15). Idempotent.
-- A company can have more than one person managing the team. Admins are
-- company_members with role 'admin': they see and run everything the owner
-- does (team, jobs, calendar, company profile) but never take jobs. Only the
-- owner can add or remove admins (enforced in the company-team edge function).

alter table company_members add column if not exists role text not null default 'cleaner';
do $$ begin
  alter table company_members add constraint company_members_role_chk check (role in ('cleaner','admin'));
exception when duplicate_object then null; end $$;

alter table company_invites add column if not exists role text not null default 'cleaner';
do $$ begin
  alter table company_invites add constraint company_invites_role_chk check (role in ('cleaner','admin'));
exception when duplicate_object then null; end $$;

-- owner or active admin of the company
create or replace function is_company_admin(p_company uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from companies c where c.id = p_company and c.owner_id = p_user)
      or exists (select 1 from company_members m
                  where m.company_id = p_company and m.user_id = p_user
                    and m.status = 'active' and m.role = 'admin');
$$;
revoke execute on function is_company_admin(uuid, uuid) from public, anon;
grant execute on function is_company_admin(uuid, uuid) to authenticated, service_role;

-- ---------- RLS ----------
drop policy if exists companies_owner_update on companies;
create policy companies_owner_update on companies for update
  using (is_company_admin(id, auth.uid())) with check (is_company_admin(id, auth.uid()));

drop policy if exists company_members_read on company_members;
create policy company_members_read on company_members for select using (
  user_id = auth.uid() or is_company_admin(company_id, auth.uid())
);

drop policy if exists company_invites_owner_read on company_invites;
create policy company_invites_owner_read on company_invites for select using (
  is_company_admin(company_id, auth.uid())
);

drop policy if exists schedule_requests_read on schedule_requests;
create policy schedule_requests_read on schedule_requests for select using (
  user_id = auth.uid() or is_company_admin(company_id, auth.uid())
);

drop policy if exists "jobs read by company owner" on jobs;
create policy "jobs read by company owner" on jobs for select using (
  company_id is not null and is_company_admin(company_id, auth.uid())
);

-- ---------- cleaners only ----------
-- jobs/bookings snapshot the company of the *cleaner*; admins never clean
create or replace function active_company_of(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select m.company_id from company_members m join companies c on c.id = m.company_id
   where m.user_id = p_user and m.status = 'active' and m.role = 'cleaner' and c.status = 'approved' limit 1;
$$;

-- rate card / cities only flow into cleaner profiles
create or replace function sync_staff_profile(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c companies; m company_members; rc jsonb;
begin
  select * into m from company_members where user_id = p_user and status = 'active' and role = 'cleaner';
  if not found then return; end if;
  select * into c from companies where id = m.company_id;
  rc := coalesce(m.rate_override, c.rate_card, '{}'::jsonb);
  update users set agent_profile = coalesce(agent_profile, '{}'::jsonb)
      || jsonb_build_object(
           'rateWeekday', coalesce((rc->>'weekday')::numeric, 0),
           'rateWeekend', coalesce((rc->>'weekend')::numeric, (rc->>'weekday')::numeric, 0),
           'serviceCities', to_jsonb(coalesce(c.cities, '{}'::text[])))
   where id = p_user;
end $$;
revoke execute on function sync_staff_profile(uuid) from public, anon, authenticated;

-- owners and admins cannot switch on independent agent mode
create or replace function users_company_owner_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if is_server_role() then return new; end if;
  if coalesce(new.is_agent, false) and not coalesce(old.is_agent, false)
     and (exists (select 1 from companies where owner_id = new.id)
          or exists (select 1 from company_members where user_id = new.id and status = 'active' and role = 'admin')) then
    raise exception 'Company owners cannot activate agent mode';
  end if;
  return new;
end $$;

-- Business sign-ups get a company row (status setup) straight away, so they show in admin
-- Companies and the owner lands on Company setup instead of a separate "Get started" step.

create or replace function public.users_business_autocompany()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare cn text := nullif(trim(new.business_customer->>'company_name'), '');
begin
  if cn is null or coalesce(new.is_agent, false) then return new; end if;
  if exists (select 1 from companies where owner_id = new.id)
     or exists (select 1 from company_members where user_id = new.id and status = 'active') then
    return new;
  end if;
  insert into companies (owner_id, display_name, vat_no)
  values (new.id, cn, nullif(trim(new.business_customer->>'vat_no'), ''))
  on conflict (owner_id) do nothing;
  return new;
end $$;

drop trigger if exists users_business_autocompany on public.users;
create trigger users_business_autocompany
  after insert or update of business_customer on public.users
  for each row execute function public.users_business_autocompany();

-- backfill existing sign-ups
insert into companies (owner_id, display_name, vat_no)
select u.id, trim(u.business_customer->>'company_name'), nullif(trim(u.business_customer->>'vat_no'), '')
  from users u
 where nullif(trim(u.business_customer->>'company_name'), '') is not null
   and not coalesce(u.is_agent, false)
   and not exists (select 1 from companies c where c.owner_id = u.id)
   and not exists (select 1 from company_members m where m.user_id = u.id and m.status = 'active')
on conflict (owner_id) do nothing;

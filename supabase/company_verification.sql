-- Automatic company check against the Cyprus Registrar of Companies (data.gov.cy open
-- dataset) and EU VIES. Written only by the verify-company / admin-api edge functions.
-- verification = { status: verified|mismatch|unavailable|manual, checked_at, issues[], warnings[],
--                  registry{name,reg_no,type,status,registered_on}, vat{valid,name} }

alter table public.companies add column if not exists verification jsonb;

create or replace function public.companies_guard()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if is_server_role() then return new; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from users where id = new.owner_id and coalesce(is_agent, false)) then
      raise exception 'Independent cleaners cannot register a company';
    end if;
    new.status := 'setup';
    new.review_note := null;
    new.commission_override := null;
    new.approved_at := null;
    new.verification := null;
    return new;
  end if;
  new.owner_id := old.owner_id;
  new.review_note := old.review_note;
  new.commission_override := old.commission_override;
  new.approved_at := old.approved_at;
  if new.legal_name is distinct from old.legal_name or new.reg_no is distinct from old.reg_no
     or new.vat_no is distinct from old.vat_no then
    new.verification := null;
  else
    new.verification := old.verification;
  end if;
  if new.status = 'review' and old.status in ('setup','changes_requested') then
    if not has_service_agreement(old.owner_id) then
      raise exception 'Please accept the Service Provider Agreement before submitting';
    end if;
    if coalesce(new.verification->>'status', '') not in ('verified','unavailable','manual') then
      raise exception 'Your company details don''t match the official registry yet. Please fix them before submitting';
    end if;
  else
    new.status := old.status;
  end if;
  return new;
end $$;

-- sign-up now also collects the registration no.; seed legal_name + reg_no from it
create or replace function public.users_business_autocompany()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare cn text := nullif(trim(new.business_customer->>'company_name'), '');
begin
  if cn is null or coalesce(new.is_agent, false) then return new; end if;
  if exists (select 1 from companies where owner_id = new.id)
     or exists (select 1 from company_members where user_id = new.id and status = 'active') then
    return new;
  end if;
  insert into companies (owner_id, display_name, legal_name, reg_no, vat_no)
  values (new.id, cn, cn, nullif(trim(new.business_customer->>'reg_no'), ''),
          nullif(trim(new.business_customer->>'vat_no'), ''))
  on conflict (owner_id) do nothing;
  return new;
end $$;

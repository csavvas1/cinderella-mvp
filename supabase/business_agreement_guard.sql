-- Companies can't be submitted for review until the owner accepted the Service Provider Agreement.
create or replace function public.has_service_agreement(p_user uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from consents where user_id = p_user and doc_id = 'cleaner_agreement');
$$;

CREATE OR REPLACE FUNCTION public.companies_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
    return new;
  end if;
  new.owner_id := old.owner_id;
  new.review_note := old.review_note;
  new.commission_override := old.commission_override;
  new.approved_at := old.approved_at;
  if new.status = 'review' and old.status in ('setup','changes_requested') then
    if not has_service_agreement(old.owner_id) then
      raise exception 'Please accept the Service Provider Agreement before submitting';
    end if;
  else
    new.status := old.status;
  end if;
  return new;
end $function$;

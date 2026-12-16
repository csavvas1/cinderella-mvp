-- Staff ID policy: the company vouches for its staff (cleaner_agreement §11.3).
-- Staff are bookable without their own verified ID unless the Platform's light check blocked them (status 'rejected').
-- Independent cleaners still need a verified ID.
alter table public.identity_verifications add column if not exists review_note text;

create or replace view public.public_agents as
 SELECT u.id,
    u.name,
    u.agent_profile - 'payoutName'::text - 'payoutNumber'::text - 'payoutExpiry'::text - 'payoutIban'::text AS agent_profile,
    u.customer_rating,
    u.customer_reviews_count,
    u.account_no,
    co.id AS company_id,
    co.display_name AS company_name,
    co.logo_url AS company_logo
   FROM users u
     LEFT JOIN LATERAL ( SELECT c.id, c.display_name, c.logo_url
           FROM company_members m
             JOIN companies c ON c.id = m.company_id
          WHERE m.user_id = u.id AND m.status = 'active' AND c.status = 'approved'
         LIMIT 1) co ON true
  WHERE u.is_agent = true AND u.agent_status = 'approved'
    AND COALESCE((u.agent_profile ->> 'rateWeekday')::numeric, 0) > 0
    AND COALESCE((u.agent_profile ->> 'rateWeekend')::numeric, 0) > 0
    AND jsonb_typeof(u.agent_profile -> 'serviceCities') = 'array'
    AND jsonb_array_length(u.agent_profile -> 'serviceCities') > 0
    AND EXISTS ( SELECT 1 FROM jsonb_each(COALESCE(u.agent_profile -> 'daySchedule', '{}'::jsonb)) d(key, value)
          WHERE jsonb_typeof(d.value) = 'array' AND jsonb_array_length(d.value) > 0)
    AND CASE
          WHEN COALESCE(u.account_kind, 'customer') = 'staff' THEN co.id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = u.id AND iv.status = 'rejected')
          ELSE COALESCE(u.agent_profile ->> 'payoutType', '') <> ''
            AND EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = u.id AND iv.status = 'verified')
        END
    AND (NOT u.is_test OR EXISTS ( SELECT 1 FROM users me WHERE me.id = auth.uid() AND me.is_test))
    AND EXISTS ( SELECT 1 FROM push_subscriptions s WHERE s.user_id = u.id);

-- Staff submitting their ID must not knock themselves out of 'approved'; only a rejection blocks them.
create or replace function public.idv_agent_back_to_review()
 returns trigger
 language plpgsql
as $function$
begin
  if is_server_role() then return new; end if;
  update users set agent_status = 'review'
  where id = new.user_id and agent_status = 'approved' and coalesce(account_kind, 'customer') <> 'staff';
  return new;
end $function$;

-- A blocked staff member can't clear the block by resubmitting.
create or replace function public.idv_force_submitted()
 returns trigger
 language plpgsql
as $function$
begin
  if is_server_role() then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'rejected'
     and exists (select 1 from users where id = new.user_id and account_kind = 'staff') then
    new.status := 'rejected';
  else
    new.status := 'submitted';
  end if;
  new.updated_at := now();
  return new;
end $function$;

-- Account deletion aware of companies:
--  * company owner: blocked while the company has active staff or upcoming jobs;
--    otherwise the company is suspended, pending invites revoked and an audit notice logged.
--  * staff member: their membership is ended.
create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'auth', 'storage'
as $function$
declare
  uid uuid := auth.uid();
  files jsonb;
  co record;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from admins where user_id = uid) then raise exception 'is_admin'; end if;
  if exists (select 1 from bookings where user_id = uid and status in ('confirmed','awaiting','upcoming') and date >= current_date)
     or exists (select 1 from jobs where cleaner_uid = uid and status in ('pending','approved','modified') and date >= current_date) then
    raise exception 'active_bookings';
  end if;
  if exists (select 1 from connected_listings where user_id = uid and billing_active)
     or exists (select 1 from users where id = uid and subscription_status in ('active','trialing','past_due')) then
    raise exception 'active_subscription';
  end if;

  for co in select id from companies where owner_id = uid loop
    if exists (select 1 from company_members where company_id = co.id and status = 'active' and user_id <> uid) then
      raise exception 'company_has_staff';
    end if;
    if exists (select 1 from jobs where company_id = co.id and status in ('pending','approved','modified') and date >= current_date)
       or exists (select 1 from bookings where company_id = co.id and status in ('confirmed','awaiting','upcoming') and date >= current_date) then
      raise exception 'company_active_jobs';
    end if;
  end loop;

  for co in select id, status from companies where owner_id = uid loop
    update companies set status = 'suspended', review_note = 'Owner deleted their account' where id = co.id;
    update company_members set status = 'removed', removed_at = now() where company_id = co.id and status = 'active';
    update company_invites set revoked_at = now() where company_id = co.id and accepted_at is null and revoked_at is null;
    insert into audit_log (entity_type, entity_id, action, actor_uid, old_data, new_data)
    values ('company', co.id::text, 'owner_deleted', uid,
            jsonb_build_object('status', co.status), jsonb_build_object('status', 'suspended'));
  end loop;

  update company_members set status = 'removed', removed_at = now() where user_id = uid and status = 'active';

  select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'path', name)), '[]') into files
    from storage.objects
   where (bucket_id = 'evidence' and name like uid::text || '/id/%')
      or (bucket_id = 'proofs' and name like uid::text || '/profile/%');

  delete from cards where user_id = uid;
  delete from push_subscriptions where user_id = uid;
  delete from webauthn_credentials where user_id = uid;
  delete from identity_verifications where user_id = uid;
  delete from property_members where user_id = uid;
  delete from user_blocks where blocker_id = uid or blocked_id = uid;
  delete from notifications where user_id = uid;
  delete from tax_reminders where user_id = uid;
  delete from external_bookings where user_id = uid;
  delete from connected_listings where user_id = uid;
  delete from addresses where user_id = uid;

  update jobs set customer_phone = null where customer_uid = uid;
  update bookings set cleaner_photo = null where cleaner_id = uid::text;
  update reviews set author = 'Former customer' where author_id = uid;

  update users set
    name = 'Deleted user', email = null, phone = null, is_agent = false, launch_side = 'customer',
    agent_profile = null, favourites = '[]'::jsonb, business_customer = null,
    email_verify_token = null, email_notifications = false, push_notifications = false,
    marketing_opt_in = false, promo_push = false
  where id = uid;

  delete from auth.mfa_factors where user_id = uid;
  delete from auth.identities where user_id = uid;
  delete from auth.sessions where user_id = uid;
  delete from auth.refresh_tokens where user_id = uid::text;
  update auth.users set
    email = 'deleted-' || uid || '@deleted.invalid', phone = null, encrypted_password = '',
    raw_user_meta_data = '{}'::jsonb, banned_until = now() + interval '100 years'
  where id = uid;

  update audit_log set
    old_data = old_data - array['name','email','phone','agent_profile','favourites','referral_code','email_verify_token','business_customer'],
    new_data = new_data - array['name','email','phone','agent_profile','favourites','referral_code','email_verify_token','business_customer']
  where entity_type = 'user' and entity_id = uid::text;
  update audit_log set
    old_data = old_data - array['address','apartment_number','floor','lat','lng','photo_url','nickname'],
    new_data = new_data - array['address','apartment_number','floor','lat','lng','photo_url','nickname']
  where entity_type = 'address' and coalesce(new_data ->> 'user_id', old_data ->> 'user_id') = uid::text;
  update audit_log set ip = null, user_agent = null where actor_uid = uid;

  insert into audit_log (entity_type, entity_id, action, actor_uid)
  values ('user', uid::text, 'account_deleted', uid);

  return files;
end $function$;

-- A device's push endpoint belongs to whichever account is signed in on it now.
-- Plain upsert fails when another account saved the same endpoint first (RLS
-- hides/blocks that row), leaving the current account with no subscription.
-- Delete + insert (not update) so push_paused_track fires for both accounts.
create or replace function claim_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if coalesce(p_endpoint, '') = '' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'invalid subscription';
  end if;
  if exists (select 1 from push_subscriptions where endpoint = p_endpoint and user_id = uid) then
    update push_subscriptions set p256dh = p_p256dh, auth = p_auth where endpoint = p_endpoint;
    return;
  end if;
  delete from push_subscriptions where endpoint = p_endpoint;
  insert into push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, uid, p_p256dh, p_auth);
end $$;

revoke execute on function claim_push_subscription(text, text, text) from public, anon;
grant execute on function claim_push_subscription(text, text, text) to authenticated;

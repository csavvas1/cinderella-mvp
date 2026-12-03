-- ============================================================================
-- Activity tracking for the admin dashboard: every audit row caused by a
-- signed-in user also records the request IP + user agent, and every sign-in
-- (new auth session) is logged as a 'session'/'signed_in' audit row.
-- ip_geo caches approximate city lookups (filled by the admin-api function).
-- Idempotent; safe to re-run.
-- ============================================================================

alter table audit_log add column if not exists ip inet;
alter table audit_log add column if not exists user_agent text;
create index if not exists audit_log_actor_idx on audit_log (actor_uid, at);

-- PostgREST exposes request headers as a GUC; null outside API requests.
create or replace function req_ip()
returns inet language plpgsql stable as $$
declare h jsonb; v text;
begin
  h := nullif(current_setting('request.headers', true), '')::jsonb;
  if h is null then return null; end if;
  v := coalesce(
    h ->> 'cf-connecting-ip',
    trim(split_part(h ->> 'x-forwarded-for', ',', 1)),
    h ->> 'x-real-ip'
  );
  return nullif(v, '')::inet;
exception when others then
  return null;
end;
$$;

create or replace function req_ua()
returns text language plpgsql stable as $$
declare h jsonb;
begin
  h := nullif(current_setting('request.headers', true), '')::jsonb;
  return left(h ->> 'user-agent', 400);
exception when others then
  return null;
end;
$$;

create or replace function audit_row_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_changed text[];
  v_id text;
  v_uid uuid := auth.uid();
  v_ip inet;
  v_ua text;
begin
  if v_uid is not null then
    v_ip := req_ip();
    v_ua := req_ua();
  end if;
  if (tg_op = 'INSERT') then
    v_new := to_jsonb(new);
    v_id := coalesce(v_new ->> 'id', '');
    insert into audit_log (entity_type, entity_id, action, actor_uid, new_data, ip, user_agent)
      values (tg_argv[0], v_id, 'created', v_uid, v_new, v_ip, v_ua);
    return new;
  elsif (tg_op = 'UPDATE') then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_id := coalesce(v_new ->> 'id', '');
    v_changed := array(
      select key from jsonb_each(v_new)
      where v_new -> key is distinct from v_old -> key
    );
    if array_length(v_changed, 1) is null then return new; end if;
    insert into audit_log (entity_type, entity_id, action, actor_uid, changed, old_data, new_data, ip, user_agent)
      values (tg_argv[0], v_id, 'updated', v_uid, v_changed, v_old, v_new, v_ip, v_ua);
    return new;
  end if;
  return null;
end;
$$;

-- ---- sign-ins ---------------------------------------------------------------
create or replace function audit_session_start()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (entity_type, entity_id, action, actor_uid, at, ip, user_agent)
    values ('session', new.id::text, 'signed_in', new.user_id, coalesce(new.created_at, now()), new.ip, left(new.user_agent, 400));
  return new;
exception when others then
  return new; -- never block a sign-in
end;
$$;

drop trigger if exists audit_session_start on auth.sessions;
create trigger audit_session_start after insert on auth.sessions
  for each row execute function audit_session_start();

insert into audit_log (entity_type, entity_id, action, actor_uid, at, ip, user_agent)
select 'session', s.id::text, 'signed_in', s.user_id, s.created_at, s.ip, left(s.user_agent, 400)
from auth.sessions s
where not exists (
  select 1 from audit_log a where a.entity_type = 'session' and a.entity_id = s.id::text
);

-- ---- IP → city cache (service role only) -------------------------------------
create table if not exists ip_geo (
  ip           inet primary key,
  city         text,
  region       text,
  country      text,
  looked_up_at timestamptz not null default now()
);
alter table ip_geo enable row level security;

-- ---- admin-only read of a user's live sessions -------------------------------
create or replace function admin_user_sessions(uid uuid)
returns table (created_at timestamptz, refreshed_at timestamp, updated_at timestamptz, ip inet, user_agent text)
language sql stable security definer set search_path = public as $$
  select s.created_at, s.refreshed_at, s.updated_at, s.ip, s.user_agent
  from auth.sessions s where s.user_id = uid
  order by coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at) desc;
$$;
revoke all on function admin_user_sessions(uuid) from public, anon, authenticated;
grant execute on function admin_user_sessions(uuid) to service_role;

-- ---- admin: end every session of a user (refresh tokens cascade) -------------
create or replace function admin_sign_out_user(uid uuid)
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare n integer;
begin
  delete from auth.sessions where user_id = uid;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function admin_sign_out_user(uuid) from public, anon, authenticated;
grant execute on function admin_sign_out_user(uuid) to service_role;

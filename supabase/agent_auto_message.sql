-- Agent auto message: when a job becomes approved (manual accept or auto-accept),
-- post the agent's saved template into the client's chat thread, once per job.
-- Idempotent; safe to re-run.

alter table users add column if not exists auto_message_template text;
alter table jobs add column if not exists auto_message_sent_at timestamptz;

create or replace function send_agent_auto_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  tpl text;
  agent_name text;
  guest text;
  prop text;
  body text;
  tid uuid;
begin
  if new.status <> 'approved' or new.cleaner_uid is null or new.customer_uid is null
     or new.auto_message_sent_at is not null then
    return null;
  end if;

  begin
    select nullif(trim(u.auto_message_template), ''), coalesce(nullif(trim(u.name), ''), '')
      into tpl, agent_name
      from users u where u.id = new.cleaner_uid;
    if tpl is null then return null; end if;

    select nullif(split_part(trim(u.name), ' ', 1), '') into guest
      from users u where u.id = new.customer_uid;

    select nullif(trim(b.address_nickname), '') into prop
      from bookings b where b.id = new.booking_id;
    prop := coalesce(prop, trim(split_part(new.address, ',', 1)));

    body := replace(tpl, '{guest}', coalesce(guest, 'there'));
    body := replace(body, '{property}', coalesce(prop, ''));
    body := replace(body, '{date}', to_char(new.date, 'DD Mon'));
    body := replace(body, '{cleaner}', agent_name);
    body := left(body, 4000);

    insert into message_threads (customer_id, cleaner_id, job_id, subject, last_message_at)
    values (new.customer_uid, new.cleaner_uid, new.id, '', now())
    on conflict (customer_id, cleaner_id)
      do update set job_id = excluded.job_id, last_message_at = now()
    returning id into tid;

    insert into messages (thread_id, from_user_id, body)
    values (tid, new.cleaner_uid, body);

    update jobs set auto_message_sent_at = now() where id = new.id;
  exception when others then
    raise warning 'send_agent_auto_message(job %): %', new.id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists jobs_agent_auto_message on jobs;
create trigger jobs_agent_auto_message
  after insert or update of status on jobs
  for each row execute function send_agent_auto_message();

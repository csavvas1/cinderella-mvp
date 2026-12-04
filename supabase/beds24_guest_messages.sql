-- Guest <-> host messages relayed from Beds24 (Airbnb / Booking.com / direct
-- guests). Guests are not app users, so these live apart from public.messages.
-- Written only by the beds24-messages edge function (service role).

create table if not exists public.guest_messages (
  id                  uuid primary key default gen_random_uuid(),
  beds24_message_id   bigint unique,
  external_booking_id uuid not null references public.external_bookings(id) on delete cascade,
  user_id             uuid not null references auth.users(id) on delete cascade,
  address_id          uuid,
  source              text not null check (source in ('guest','host','system')),
  body                text not null default '',
  read                boolean not null default false,
  sent_by             uuid references auth.users(id) on delete set null,
  sent_at             timestamptz not null default now(),
  created_at          timestamptz not null default now()
);

create index if not exists guest_messages_booking_idx on public.guest_messages (external_booking_id, sent_at);
create index if not exists guest_messages_user_idx on public.guest_messages (user_id);

alter table public.guest_messages enable row level security;

drop policy if exists "guest_messages read" on public.guest_messages;
create policy "guest_messages read" on public.guest_messages
  for select using (auth.uid() = user_id or public.is_property_member(address_id));

drop policy if exists "guest_messages mark read" on public.guest_messages;
create policy "guest_messages mark read" on public.guest_messages
  for update using (auth.uid() = user_id or public.is_property_member(address_id))
  with check (auth.uid() = user_id or public.is_property_member(address_id));

-- clients may only flip `read`
revoke update on public.guest_messages from authenticated, anon;
grant update (read) on public.guest_messages to authenticated;
revoke insert, delete on public.guest_messages from authenticated, anon;

do $$ begin
  alter publication supabase_realtime add table public.guest_messages;
exception when duplicate_object then null; end $$;

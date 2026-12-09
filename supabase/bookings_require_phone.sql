-- Reject a new booking when the customer has no usable phone on file (8+ digits).
-- Server-side backstop for the app's phone gate before booking. Service role is exempt.
create or replace function public.bookings_require_phone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if not exists (
    select 1 from users u
    where u.id = new.user_id
      and length(regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g')) >= 8
  ) then
    raise exception 'phone_required' using errcode = 'P0001',
      hint = 'Add a phone number to your profile before booking.';
  end if;
  return new;
end;
$$;

drop trigger if exists bookings_require_phone on public.bookings;
create trigger bookings_require_phone
  before insert on public.bookings
  for each row execute function public.bookings_require_phone();

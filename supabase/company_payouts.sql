-- Company payouts + DAC7 (cleaner_agreement §11.4–11.5): staff earnings are paid to the company,
-- and the company is the reportable seller.

-- Seller details DAC7 needs for an entity (legal name, reg no and VAT already exist).
alter table public.companies
  add column if not exists tin text,
  add column if not exists reg_address text,
  add column if not exists reg_city text,
  add column if not exists reg_postcode text;

-- One row per payout the admin has sent; the bookings it settles point back to it.
create table if not exists public.payouts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id),
  user_id uuid references public.users(id),
  amount numeric(10,2) not null check (amount >= 0),
  bookings_count int not null default 0,
  period_from date,
  period_to date,
  method text,
  reference text,
  status text not null default 'paid' check (status in ('paid', 'void')),
  paid_at timestamptz not null default now(),
  created_by uuid,
  voided_at timestamptz,
  check ((company_id is null) <> (user_id is null))
);
create index if not exists payouts_company_idx on public.payouts (company_id, paid_at desc);
create index if not exists payouts_user_idx on public.payouts (user_id, paid_at desc);

alter table public.payouts enable row level security;
drop policy if exists payouts_own_select on public.payouts;
create policy payouts_own_select on public.payouts for select
  using (user_id = auth.uid() or (company_id is not null and is_company_admin(company_id, auth.uid())));
grant select on public.payouts to authenticated;

alter table public.bookings add column if not exists payout_id uuid references public.payouts(id);
create index if not exists bookings_payout_idx on public.bookings (payout_id);

-- Only the server can mark a booking as paid out.
create or replace function public.bookings_payout_guard()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if is_server_role() then return new; end if;
  if tg_op = 'UPDATE' then new.payout_id := old.payout_id; else new.payout_id := null; end if;
  return new;
end $function$;

drop trigger if exists bookings_payout_guard on public.bookings;
create trigger bookings_payout_guard before insert or update on public.bookings
  for each row execute function public.bookings_payout_guard();

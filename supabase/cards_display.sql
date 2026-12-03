-- Cards are shown as "Visa •••• 4242 · Exp 08/28" (no nicknames). The processor
-- (JCC / Stripe) returns brand, last4 and expiry with the token; the card number
-- and CVV never reach us. last4 is constrained to exactly 4 digits so a full
-- card number can't be stored by mistake.
alter table cards alter column nickname drop not null;
alter table cards add column if not exists exp_month smallint check (exp_month between 1 and 12);
alter table cards add column if not exists exp_year  smallint check (exp_year between 2000 and 2100);
alter table cards drop constraint if exists cards_last4_digits;
alter table cards add constraint cards_last4_digits check (last4 ~ '^[0-9]{4}$');

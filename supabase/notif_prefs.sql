-- Per-user alert channel prefs, split by category. Apply to project cpudfwfepexswgmqdbnm.
-- Activity (bookings, messages, refunds, service notices):
alter table users add column if not exists email_notifications boolean not null default true;
alter table users add column if not exists push_notifications  boolean not null default true;
-- Promotions. New accounts default on (soft opt-in, can object at signup/Account/unsubscribe);
-- existing accounts stay off until they confirm the preferences popup (prefs_confirmed_at).
alter table users add column if not exists marketing_opt_in    boolean not null default true;
alter table users alter column marketing_opt_in set default true;
alter table users add column if not exists marketing_opt_in_at timestamptz;
alter table users add column if not exists promo_push          boolean not null default true;
alter table users add column if not exists prefs_confirmed_at  timestamptz;
grant update (marketing_opt_in, marketing_opt_in_at, promo_push, prefs_confirmed_at) on users to authenticated;

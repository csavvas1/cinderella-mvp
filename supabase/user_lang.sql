-- UI language preference, so the chosen language follows the user across devices.
alter table public.users add column if not exists lang text check (lang in ('en', 'el'));

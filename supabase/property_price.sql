-- Monthly price per connected property (channel manager / Beds24), editable in admin Fees.
alter table platform_settings add column if not exists property_price_eur numeric(6,2) not null default 14.99;
alter table platform_settings drop constraint if exists platform_settings_property_price_chk;
alter table platform_settings add constraint platform_settings_property_price_chk check (property_price_eur between 0 and 999);

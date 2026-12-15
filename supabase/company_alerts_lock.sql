-- Owner can lock a staff member's job alerts on; only the owner can unlock.
alter table company_members add column if not exists alerts_locked boolean not null default false;

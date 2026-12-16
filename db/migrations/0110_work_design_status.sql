-- 0110_work_design_status.sql
-- Harmonic Current work, slice 3: each design has an owner (who uploaded it, until someone takes it over), a status and tags, for the list,
-- its filters and search. Statuses (David, 2026-12-15): exploring (the default), in review, set aside (out of the default list, never deleted).
-- Final is a separate flag, slice 6. New columns with defaults only: the previous code ignores them.
alter table core.work_designs add column owner_id uuid references core.users(id) on delete set null;
alter table core.work_designs add column status text not null default 'exploring' check (status in ('exploring', 'in_review', 'set_aside'));
alter table core.work_designs add column tags text[] not null default '{}' check (cardinality(tags) <= 12);
alter table core.work_designs add column updated_at timestamptz not null default now();
update core.work_designs set owner_id = created_by, updated_at = created_at where owner_id is null;

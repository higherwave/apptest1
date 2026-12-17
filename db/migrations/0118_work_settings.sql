-- 0118_work_settings.sql
-- Harmonic Current work, slice 9b: one row of settings per workspace for Current work. Today one: whether handing a final version off to engineering
-- needs an approved production request on that exact version (off by default). New table only; the previous code never reads it.
create table core.work_settings (
  workspace_id         uuid primary key references core.workspaces(id) on delete cascade,
  production_required  boolean not null default false,
  updated_by           uuid references core.users(id) on delete set null,
  updated_at           timestamptz not null default now()
);
alter table core.work_settings enable row level security;
create policy workspace_isolation on core.work_settings using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.work_settings to sf_app'; exception when undefined_object then null; end $$;

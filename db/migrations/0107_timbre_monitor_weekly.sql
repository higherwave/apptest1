-- 0107_timbre_monitor_weekly.sql
-- Harmonic drift monitoring, slice 4: the weekly run. A workspace owner switches it on; the scheduled job then checks every watched page once a week and keeps one report per week.
-- Added columns, one new table and one more allowed feature name only.
--
--   core.workspace_features            may now hold 'timbre_weekly' (the switch; with no row it is off)
--   core.timbre_monitor_pages.scheduled_week    the week the schedule last took this page, so it is tried once a week
--   core.timbre_monitor_checks.scheduled_week   set on checks the schedule made
--   core.timbre_monitor_runs           the report of one week's run: counts and page names, never page content
alter table core.workspace_features drop constraint if exists workspace_features_feature_check;
alter table core.workspace_features add constraint workspace_features_feature_check check (feature in ('pulse', 'pulse_demo', 'timbre', 'timbre_weekly'));
alter table core.timbre_monitor_pages add column scheduled_week date;
alter table core.timbre_monitor_checks add column scheduled_week date;

create table core.timbre_monitor_runs (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  week          date not null,
  report        jsonb not null,
  created_at    timestamptz not null default now(),
  unique (workspace_id, week)
);
alter table core.timbre_monitor_runs enable row level security;
create policy workspace_isolation on core.timbre_monitor_runs using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_monitor_runs to sf_app'; exception when undefined_object then null; end $$;

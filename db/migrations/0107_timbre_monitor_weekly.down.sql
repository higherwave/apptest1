drop table if exists core.timbre_monitor_runs;
alter table core.timbre_monitor_checks drop column if exists scheduled_week;
alter table core.timbre_monitor_pages drop column if exists scheduled_week;
delete from core.workspace_features where feature = 'timbre_weekly';
alter table core.workspace_features drop constraint if exists workspace_features_feature_check;
alter table core.workspace_features add constraint workspace_features_feature_check check (feature in ('pulse', 'pulse_demo', 'timbre'));

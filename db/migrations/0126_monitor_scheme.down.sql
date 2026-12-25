delete from core.timbre_monitor_pages where scheme = 'dark';
drop index if exists core.timbre_monitor_pages_key;
alter table core.timbre_monitor_pages add constraint timbre_monitor_pages_workspace_id_url_width_key unique (workspace_id, url, width);
alter table core.timbre_monitor_pages drop column if exists scheme;
delete from core.workspace_features where feature = 'timbre_dark_checks';
alter table core.workspace_features drop constraint if exists workspace_features_feature_check;
alter table core.workspace_features add constraint workspace_features_feature_check check (feature in ('pulse', 'pulse_demo', 'timbre', 'timbre_weekly', 'timbre_demo'));

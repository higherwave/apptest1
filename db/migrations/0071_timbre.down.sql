drop table if exists core.timbre_prototypes;
drop table if exists core.timbre_versions;
drop function if exists core.timbre_versions_frozen();
drop table if exists core.timbre_overrides;
delete from core.workspace_features where feature = 'timbre';
alter table core.workspace_features drop constraint if exists workspace_features_feature_check;
alter table core.workspace_features add constraint workspace_features_feature_check check (feature in ('pulse', 'pulse_demo'));

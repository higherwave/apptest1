alter table delivery.launch_measures drop column source_name;
delete from core.workspace_integrations where kind = 'snowflake';
alter table core.workspace_integrations drop constraint workspace_integrations_kind_check;
alter table core.workspace_integrations add constraint workspace_integrations_kind_check check (kind in ('slack', 'jira', 'salesforce', 'confluence', 'hubspot'));

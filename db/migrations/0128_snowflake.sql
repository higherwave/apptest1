-- 0128_snowflake.sql
-- Measure data sources, slice 2: a workspace can connect Snowflake (read only, one view of measure, date, value), and a measure can say which name it has in that
-- view (null = its own code). Backward compatible: a wider check and a column the previous code ignores.
alter table core.workspace_integrations drop constraint workspace_integrations_kind_check;
alter table core.workspace_integrations add constraint workspace_integrations_kind_check check (kind in ('slack', 'jira', 'salesforce', 'confluence', 'hubspot', 'snowflake'));
alter table delivery.launch_measures add column source_name text;

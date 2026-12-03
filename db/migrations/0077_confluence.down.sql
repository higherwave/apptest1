drop table delivery.confluence_pages;
delete from core.workspace_integrations where kind = 'confluence';
alter table core.workspace_integrations drop constraint workspace_integrations_kind_check;
alter table core.workspace_integrations add constraint workspace_integrations_kind_check check (kind in ('slack', 'jira', 'salesforce', 'hubspot'));

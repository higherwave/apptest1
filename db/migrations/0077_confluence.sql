-- 0077_confluence.sql
-- Send requirements to Confluence. Two additions, both backward compatible (the previous code ignores them):
--   core.workspace_integrations may hold a 'confluence' row: where the pages go (config: spaceKey, parentPageId). It has no secret: the sign-in is the workspace's Jira
--   connection (the same Atlassian site, email and API token).
--   delivery.confluence_pages: the page a requirements document became, so sending again UPDATES that page instead of making another. One row per document.
alter table core.workspace_integrations drop constraint workspace_integrations_kind_check;
alter table core.workspace_integrations add constraint workspace_integrations_kind_check check (kind in ('slack', 'jira', 'salesforce', 'hubspot', 'confluence'));

create table delivery.confluence_pages (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  spec_id      uuid not null references delivery.specs(id) on delete cascade,
  page_id      text not null,                 -- Confluence's own id for the page
  space_key    text not null,
  title        text not null,
  version      integer not null check (version >= 1),  -- the page's version number in Confluence after the last send
  url          text not null,
  sends        integer not null default 1 check (sends >= 1),
  created_by   uuid references core.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_by   uuid references core.users(id) on delete set null,
  updated_at   timestamptz not null default now(),
  unique (spec_id)
);
create index confluence_pages_workspace_idx on delivery.confluence_pages (workspace_id);
alter table delivery.confluence_pages enable row level security;
create policy workspace_isolation on delivery.confluence_pages using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

-- 0097_topic_link_runs.sql
-- Automatic matching, slice 2 (2026-12-13): when the model last judged a project's topics, and on what. The hourly run asks the model again only when the
-- project's text or the topics have changed since (input_hash), so a project nobody touches costs nothing. One row per project.
--
-- Backward compatible: a new table the previous code ignores.
create table core.topic_link_runs (
  project_id     uuid primary key references core.projects(id) on delete cascade,
  workspace_id   uuid not null references core.workspaces(id) on delete cascade,
  input_hash     text not null,
  method         text not null check (method in ('ai', 'words')),
  prompt_version text,
  matched_at     timestamptz not null default now()
);
create index topic_link_runs_workspace_idx on core.topic_link_runs (workspace_id);
alter table core.topic_link_runs enable row level security;
create policy workspace_isolation on core.topic_link_runs using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

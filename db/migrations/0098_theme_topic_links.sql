-- 0098_theme_topic_links.sql
-- Automatic matching, slice 4 (2026-12-13): which Pulse topics a Platform Insights theme covers, judged by the same model and rules as a project's topics
-- (server/theme-topic-links.ts), so Pulse ("already researched") and Platform Insights ("heard in Pulse") give one answer. Filled only while AI matching is on;
-- a theme with no run row is matched by shared words on read, as before.
--
-- Backward compatible: two new tables the previous code ignores.
create table insights.theme_topic_links (
  platform_theme_id uuid not null references insights.platform_themes(id) on delete cascade,
  topic_id          uuid not null references core.pulse_topics(id) on delete cascade,
  workspace_id      uuid not null references core.workspaces(id) on delete cascade,
  strength          numeric(4,3) not null,
  reason            text,
  primary key (platform_theme_id, topic_id)
);
create index theme_topic_links_workspace_idx on insights.theme_topic_links (workspace_id);
alter table insights.theme_topic_links enable row level security;
create policy workspace_isolation on insights.theme_topic_links using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

-- When the model last judged a theme, and on what: asked again only when the theme or the topics changed.
create table insights.theme_topic_runs (
  platform_theme_id uuid primary key references insights.platform_themes(id) on delete cascade,
  workspace_id      uuid not null references core.workspaces(id) on delete cascade,
  input_hash        text not null,
  matched_at        timestamptz not null default now()
);
create index theme_topic_runs_workspace_idx on insights.theme_topic_runs (workspace_id);
alter table insights.theme_topic_runs enable row level security;
create policy workspace_isolation on insights.theme_topic_runs using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

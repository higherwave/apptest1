-- 0113_work_slack.sql
-- Harmonic Current work, slice 5: Slack posts for designs. Any channel can hold a design's conversation (David, 2026-12-16: forward-looking designs
-- have no release or launch yet, so the channel is set on the design; a link to a launch may come later). Each published version gets one post,
-- and the version's comments happen in its thread.
--   core.work_designs.slack_channel  the channel name without "#", or null: no posts, updates show in the app only
--   core.work_slack_posts            each post once (its dedupe key says which event); the version card is edited in place when the version is re-checked
-- New nullable column and a new table only: the previous code runs against it unchanged.
alter table core.work_designs add column slack_channel text check (slack_channel ~ '^[a-z0-9][a-z0-9_-]{0,79}$');

create table core.work_slack_posts (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  design_id     uuid not null references core.work_designs(id) on delete cascade,
  version_id    uuid not null references core.work_versions(id) on delete cascade,
  kind          text not null check (kind in ('version', 'review')),
  dedupe_key    text not null,
  status        text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  channel_id    text,
  ts            text,
  permalink     text,
  error         text,
  created_at    timestamptz not null default now(),
  unique (design_id, dedupe_key)
);
create index work_slack_posts_version_idx on core.work_slack_posts (version_id);
alter table core.work_slack_posts enable row level security;
create policy workspace_isolation on core.work_slack_posts using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.work_slack_posts to sf_app'; exception when undefined_object then null; end $$;

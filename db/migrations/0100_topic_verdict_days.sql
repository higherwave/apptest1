-- 0100_topic_verdict_days.sql
-- The shared verdict, step 2 slice 1 (2026-12-13): each watched topic's reading, recorded once a day by the hourly closed loop so its history can be shown.
-- A row is one topic on one day: its direction over all sources, how sure (too early, early signal, confirmed at 90 days), the Pulse status, whether its
-- sources disagree, and each channel's own direction (sources). Topic and launch ids are kept as they were at the go, with no foreign key: topics are
-- regrouped and the record is history.
--
-- Backward compatible: a new table the previous code ignores.
create table core.topic_verdict_days (
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  topic_id     text not null,
  launch_id    text not null,
  on_day       date not null,
  direction    text not null check (direction in ('better', 'unchanged', 'worse', 'unclear')),
  confidence   text not null check (confidence in ('too_early', 'early', 'confirmed')),
  status       text not null,
  disagree     boolean not null default false,
  sources      jsonb not null default '[]'::jsonb,
  recorded_at  timestamptz not null default now(),
  primary key (workspace_id, topic_id, on_day)
);
alter table core.topic_verdict_days enable row level security;
create policy workspace_isolation on core.topic_verdict_days using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

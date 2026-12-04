-- 0078_launch_watches.sql
-- The closed loop, slice 1: a WATCH is frozen when a launch that came from Conversational Intelligence (Pulse) topics gets its final go. It records which topics are watched,
-- which customer accounts raised them before launch (the cohort), and what the signal counts were then, so later readings compare against a fixed baseline.
-- A new table the previous code ignores. One watch per launch.
create table delivery.launch_watches (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  launch_id    uuid not null unique references delivery.launches(id) on delete cascade,
  project_id   uuid not null references core.projects(id) on delete cascade,
  -- The day of the final go: signals dated before it are the baseline, signals from it on are "after".
  started_on   date not null,
  -- The topics being watched as they were when the watch began: [{id, title}].
  topics       jsonb not null default '[]'::jsonb,
  -- The accounts that raised those topics before launch, as normalised names.
  cohort       jsonb not null default '[]'::jsonb,
  -- The counts before launch: {days, from, to, cohort, topic, all, cohortAccounts}.
  baseline     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index launch_watches_workspace_idx on delivery.launch_watches (workspace_id);
alter table delivery.launch_watches enable row level security;
create policy workspace_isolation on delivery.launch_watches using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

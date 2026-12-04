-- 0079_launch_watch_checks.sql
-- The closed loop, slice 2: each time a watch is read (weekly, and at the 30, 60 and 90 day review points) the verdict is kept, with the counts behind it, so the history is
-- the record of how the launch did. A new table the previous code ignores.
create table delivery.launch_watch_checks (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  watch_id     uuid not null references delivery.launch_watches(id) on delete cascade,
  checked_on   date not null,
  verdict      text not null check (verdict in ('improving', 'no_change', 'worse', 'too_early', 'not_enough_signal')),
  confidence   text not null check (confidence in ('high', 'medium', 'low')),
  -- The verdict differs from the one before it (or this is the first): what a notification is sent for.
  changed      boolean not null default false,
  -- The counts it was judged on: {days, cohort, topic, all, cohortAccounts, expected}.
  counts       jsonb not null default '{}'::jsonb,
  reason       text not null default '',
  created_at   timestamptz not null default now(),
  unique (watch_id, checked_on)
);
alter table delivery.launch_watch_checks enable row level security;
create policy workspace_isolation on delivery.launch_watch_checks using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

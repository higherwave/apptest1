-- 0082_watch_rules.sql
-- The closed loop's thresholds as a workspace setting: how many days a launch must be old before it gets a verdict, how much signal there must have been before launch, and how far
-- the pace must move to count as improving or worse. A workspace with no row uses the built-in defaults, so the previous code (which has none of this) keeps working.
create table core.workspace_watch_rules (
  workspace_id uuid primary key references core.workspaces(id) on delete cascade,
  -- Only the numbers the workspace changed, by name (see server/watch-rules.ts for the names and limits).
  rules        jsonb not null default '{}'::jsonb,
  updated_by   uuid references core.users(id) on delete set null,
  updated_at   timestamptz not null default now()
);
alter table core.workspace_watch_rules enable row level security;
create policy workspace_isolation on core.workspace_watch_rules using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

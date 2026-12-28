-- 0129_snowflake_schedule.sql
-- Measure data sources, slice 3: an editor can have a launch read from Snowflake on a schedule. One row per launch: whether it is on, when it next reads, how the
-- last reads went, and what is waiting for a person. Backward compatible: a new table the previous code ignores.
create table delivery.launch_auto_reads (
  launch_id      uuid primary key references delivery.launches(id) on delete cascade,
  workspace_id   uuid not null references core.workspaces(id) on delete cascade,
  enabled        boolean not null default true,
  enabled_by     uuid references core.users(id) on delete set null,
  next_on        date,
  last_read_on   date,
  last_new       integer not null default 0,
  failures       integer not null default 0,
  failed_since   date,
  last_failed_on date,
  last_error     text,
  missing        text[] not null default '{}',
  -- Changed values waiting for a person, and what a person has already turned down.
  replacements   jsonb not null default '[]'::jsonb check (jsonb_typeof(replacements) = 'array'),
  dismissed      jsonb not null default '[]'::jsonb check (jsonb_typeof(dismissed) = 'array')
);
create index launch_auto_reads_due on delivery.launch_auto_reads (next_on) where enabled;
create index launch_auto_reads_workspace on delivery.launch_auto_reads (workspace_id);
alter table delivery.launch_auto_reads enable row level security;
create policy workspace_isolation on delivery.launch_auto_reads using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

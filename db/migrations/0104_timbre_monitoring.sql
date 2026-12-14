-- 0104_timbre_monitoring.sql
-- Harmonic drift monitoring, slice 1: live pages a team watches. A page keeps its latest check in full; every check also adds one row of totals, so progress can be shown over time
-- without keeping old findings. Like a prototype check, nothing of the page's words is stored. New tables only.
--
--   core.timbre_monitor_pages   a page to watch: its name, address and screen width, with the newest check's findings (or why it could not be checked)
--   core.timbre_monitor_checks  one row of totals per check: score, errors, warnings, counts by rule, and the rule and design system versions used
create table core.timbre_monitor_pages (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 160),
  url           text not null check (char_length(url) between 1 and 2000),
  width         integer not null default 1280 check (width in (1280, 1024)),
  -- The newest check that reached the page. All null until there is one.
  score         integer check (score between 0 and 100),
  errors        integer check (errors >= 0),
  warnings      integer check (warnings >= 0),
  findings      jsonb not null default '[]'::jsonb,
  truncated     boolean not null default false,
  rule_pack     text,
  ds_version    integer,
  checked_at    timestamptz,
  checked_by    uuid references core.users(id) on delete set null,
  -- Set when the last attempt could not open the page; cleared by the next check that does.
  last_error    text,
  last_error_at timestamptz,
  created_by    uuid references core.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (workspace_id, url, width)
);
alter table core.timbre_monitor_pages enable row level security;
create policy workspace_isolation on core.timbre_monitor_pages using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_monitor_pages to sf_app'; exception when undefined_object then null; end $$;

create table core.timbre_monitor_checks (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  page_id       uuid not null references core.timbre_monitor_pages(id) on delete cascade,
  score         integer not null check (score between 0 and 100),
  errors        integer not null check (errors >= 0),
  warnings      integer not null check (warnings >= 0),
  -- { "<rule id>": how many places }, rules set aside left out.
  counts        jsonb not null default '{}'::jsonb,
  rule_pack     text not null,
  ds_version    integer,
  checked_by    uuid references core.users(id) on delete set null,
  checked_at    timestamptz not null default now()
);
create index timbre_monitor_checks_page_idx on core.timbre_monitor_checks (page_id, checked_at desc);
alter table core.timbre_monitor_checks enable row level security;
create policy workspace_isolation on core.timbre_monitor_checks using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_monitor_checks to sf_app'; exception when undefined_object then null; end $$;

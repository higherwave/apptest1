-- Back to 0123: the two tables as 0073 and 0105 made them, empty (the rows are not restored).
create table core.timbre_exceptions (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  -- A core rule's id ('image-alt') or an owner's rule ('custom:<id>').
  rule_ref     text not null check (length(rule_ref) between 1 and 80),
  prototype_id uuid not null references core.timbre_prototypes(id) on delete cascade,
  reason       text not null check (length(btrim(reason)) between 3 and 500),
  expires_at   timestamptz not null,
  created_by   uuid references core.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (prototype_id, rule_ref)
);
create index timbre_exceptions_workspace_idx on core.timbre_exceptions (workspace_id, expires_at);
alter table core.timbre_exceptions enable row level security;
create policy workspace_isolation on core.timbre_exceptions using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

create table core.timbre_monitor_exceptions (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  page_id       uuid not null references core.timbre_monitor_pages(id) on delete cascade,
  rule_ref      text not null,
  reason        text not null check (char_length(reason) between 3 and 500),
  expires_at    timestamptz not null,
  created_by    uuid references core.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (page_id, rule_ref)
);
alter table core.timbre_monitor_exceptions enable row level security;
create policy workspace_isolation on core.timbre_monitor_exceptions using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_monitor_exceptions to sf_app'; exception when undefined_object then null; end $$;

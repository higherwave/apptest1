-- 0071_timbre.sql
-- Timbre, slice 1: a team's version of the core design system, and a stand-alone gallery of prototypes. New tables and a wider switch constraint the previous code ignores.
--   core.timbre_overrides   the draft layer: what a team has changed from the core release, one row per item (the difference, never a copy of the core)
--   core.timbre_versions    a team's releases: immutable snapshots of that layer, numbered, each with the version it came from
--   core.timbre_prototypes  the gallery: a prototype is registered by link, with its pattern and how it is used
-- The core release itself (tokens, components, tiers) lives in code (server/timbre-core.ts), versioned, and is the same for every workspace.
alter table core.workspace_features drop constraint if exists workspace_features_feature_check;
alter table core.workspace_features add constraint workspace_features_feature_check check (feature in ('pulse', 'pulse_demo', 'timbre'));

create table core.timbre_overrides (
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  item         text not null check (length(item) between 1 and 80),
  value        text not null check (length(value) between 1 and 200),
  updated_by   uuid references core.users(id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, item)
);
alter table core.timbre_overrides enable row level security;
create policy workspace_isolation on core.timbre_overrides using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

create table core.timbre_versions (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  number        integer not null check (number >= 1),
  -- The core release this version was built on, and the version before it (null for the first).
  base_core     text not null,
  parent_number integer,
  -- The override layer as it stood at release: { "<item>": "<value>" }. Never changed after it is written.
  overrides     jsonb not null default '{}'::jsonb,
  note          text check (note is null or length(note) <= 500),
  -- Set when this version was made by restoring an older one.
  restored_from integer,
  published_by  uuid references core.users(id) on delete set null,
  published_at  timestamptz not null default now(),
  unique (workspace_id, number)
);
alter table core.timbre_versions enable row level security;
create policy workspace_isolation on core.timbre_versions using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
-- A release is history: it cannot be edited. (Removing a whole workspace still removes its versions.)
create function core.timbre_versions_frozen() returns trigger language plpgsql as $$ begin raise exception 'a Timbre version cannot be changed'; end $$;
create trigger timbre_versions_frozen before update on core.timbre_versions for each row execute function core.timbre_versions_frozen();

create table core.timbre_prototypes (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  title        text not null check (length(btrim(title)) between 1 and 160),
  url          text not null check (url ~* '^https?://' and length(url) <= 2000),
  product      text check (product is null or length(product) <= 80),
  pattern      text check (pattern is null or length(pattern) <= 120),
  usage_notes  text check (usage_notes is null or length(usage_notes) <= 4000),
  status       text not null default 'exploring' check (status in ('exploring', 'chosen', 'built', 'retired')),
  tags         text[] not null default '{}',
  owner_id     uuid references core.users(id) on delete set null,
  created_by   uuid references core.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index timbre_prototypes_workspace_idx on core.timbre_prototypes (workspace_id, status, created_at desc);
alter table core.timbre_prototypes enable row level security;
create policy workspace_isolation on core.timbre_prototypes using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

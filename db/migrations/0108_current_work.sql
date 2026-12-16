-- 0108_current_work.sql
-- Harmonic Current work, slice 1: designs uploaded as static folders, their versions, and the links that open a version on the preview host.
-- The files themselves are not in the database: they live in a file store (server/current-work-store.ts) under <workspace>/<version>/<path>.
-- New tables only.
--
--   core.work_designs   a design a team is working on: its name and who made it
--   core.work_versions  one upload of a design: its number, and the list of files with their sizes and types (the files are in the store)
--   core.work_links     a link to one version: only a hash of its token is kept; permanent (until revoked) or expiring
create table core.work_designs (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 160),
  created_by    uuid references core.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index work_designs_workspace_idx on core.work_designs (workspace_id, created_at desc);
alter table core.work_designs enable row level security;
create policy workspace_isolation on core.work_designs using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.work_designs to sf_app'; exception when undefined_object then null; end $$;

create table core.work_versions (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  design_id     uuid not null references core.work_designs(id) on delete cascade,
  number        integer not null check (number >= 1),
  -- [{ "path": "css/app.css", "bytes": 1234, "type": "text/css; charset=utf-8" }], sorted by path.
  files         jsonb not null default '[]'::jsonb,
  file_count    integer not null check (file_count >= 1),
  total_bytes   bigint not null check (total_bytes >= 0),
  uploaded_by   uuid references core.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (design_id, number)
);
alter table core.work_versions enable row level security;
create policy workspace_isolation on core.work_versions using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.work_versions to sf_app'; exception when undefined_object then null; end $$;

create table core.work_links (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  version_id    uuid not null references core.work_versions(id) on delete cascade,
  -- sha256 of the token, hex. The token itself is shown once, when the link is made, and never stored.
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  kind          text not null check (kind in ('permanent', 'expiring')),
  expires_at    timestamptz,
  revoked_at    timestamptz,
  created_by    uuid references core.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  check ((kind = 'permanent') = (expires_at is null))
);
create index work_links_version_idx on core.work_links (version_id);
alter table core.work_links enable row level security;
create policy workspace_isolation on core.work_links using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.work_links to sf_app'; exception when undefined_object then null; end $$;

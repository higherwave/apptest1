-- 0092_timbre_imports.sql
-- Harmonic step 2b: connecting a team's design system and importing it (David's decisions, 2026-12-09). A team's code never reaches us: their tokens and
-- components are read on their machine by `design-rules import`, and only the results file it writes is uploaded (token values, component names and import
-- paths, problems). Storybook is a saved link that Harmonic never fetches; a GitHub repo comes with the hand-off step.
--   core.timbre_imports   one uploaded results file, checked strictly before it is kept (readImportFile), the known system it was recognised as, and what
--                         became of it: submitted (its token values became the draft and version approval was asked for) or not
--   core.timbre_sources   what the team has connected: token files, packages and component folders (known from the imports that read them, with the latest
--                         one's health) and Storybook links (entered by hand)
--
-- Backward compatible: new tables the previous code ignores.

create table core.timbre_imports (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  -- The results file as readImportFile returned it (never the file as sent).
  file         jsonb not null check (octet_length(file::text) <= 1000000),
  system       text check (system is null or system in ('carbon', 'shadcn')),
  -- Problems the file still has (token or inventory): it cannot be submitted while there are any.
  problems     integer not null default 0 check (problems >= 0),
  status       text not null default 'uploaded' check (status in ('uploaded', 'submitted')),
  uploaded_by  uuid references core.users(id) on delete set null,
  uploaded_at  timestamptz not null default now(),
  submitted_by uuid references core.users(id) on delete set null,
  submitted_at timestamptz,
  -- The release proposal it asked for (core.timbre_proposals), once submitted.
  proposal_id  uuid references core.timbre_proposals(id) on delete set null
);
create index timbre_imports_workspace_idx on core.timbre_imports (workspace_id, uploaded_at desc);
alter table core.timbre_imports enable row level security;
create policy workspace_isolation on core.timbre_imports using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_imports to sf_app'; exception when undefined_object then null; end $$;

create table core.timbre_sources (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references core.workspaces(id) on delete cascade,
  kind           text not null check (kind in ('tokens', 'package', 'folder', 'storybook')),
  -- A token file's name, a package's name, a folder's import path, or a Storybook link's label.
  name           text not null check (length(btrim(name)) between 1 and 200),
  url            text check (url is null or (url ~* '^https://' and length(url) <= 2000)),
  -- The latest import that read it, and what it found there ({ version, read, components, problems }).
  last_import_id uuid references core.timbre_imports(id) on delete set null,
  summary        jsonb not null default '{}'::jsonb,
  created_by     uuid references core.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (workspace_id, kind, name),
  check ((kind = 'storybook') = (url is not null))
);
alter table core.timbre_sources enable row level security;
create policy workspace_isolation on core.timbre_sources using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_sources to sf_app'; exception when undefined_object then null; end $$;

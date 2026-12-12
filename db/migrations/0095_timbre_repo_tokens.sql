-- 0095_timbre_repo_tokens.sql
-- Harmonic step 3, task 5 (David's decisions, 2026-12-11): a team's repo reaches Harmonic with a repo token, and only to do two things: download the
-- rule pack (to commit; it is never fetched on every run) and send the results of the design-rules check from its CI. Results only: rule ids, file
-- paths, line numbers, modes and counts, never a message or a line of code (the command's --json output is made that way).
--   core.timbre_repo_tokens  a token an owner made for one repo: only its sha256 is kept, with the last four characters to tell tokens apart
--   core.timbre_ci_runs      one check run a repo sent: where it ran (repo, branch, commit, pull request), the pack it used, the counts and the findings
--
-- Backward compatible: new tables the previous code ignores.

create table core.timbre_repo_tokens (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  repo         text not null check (length(repo) between 1 and 200),
  token_hash   text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  hint         text not null check (length(hint) = 4),
  created_by   uuid references core.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index timbre_repo_tokens_workspace_idx on core.timbre_repo_tokens (workspace_id, created_at desc);
alter table core.timbre_repo_tokens enable row level security;
create policy workspace_isolation on core.timbre_repo_tokens using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_repo_tokens to sf_app'; exception when undefined_object then null; end $$;

create table core.timbre_ci_runs (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  token_id     uuid references core.timbre_repo_tokens(id) on delete set null,
  repo         text not null check (length(repo) between 1 and 200),
  branch       text check (branch is null or length(branch) <= 250),
  commit_sha   text check (commit_sha is null or commit_sha ~ '^[0-9a-f]{7,64}$'),
  pull_request integer check (pull_request is null or pull_request > 0),
  pack_id      text check (pack_id is null or pack_id ~ '^[0-9a-f]{64}$'),
  pass         boolean not null,
  files        integer not null check (files >= 0),
  enforced     integer not null check (enforced >= 0),
  warned       integer not null check (warned >= 0),
  findings     jsonb not null default '[]'::jsonb,
  truncated    boolean not null default false,
  received_at  timestamptz not null default now()
);
create index timbre_ci_runs_workspace_idx on core.timbre_ci_runs (workspace_id, received_at desc);
alter table core.timbre_ci_runs enable row level security;
create policy workspace_isolation on core.timbre_ci_runs using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_ci_runs to sf_app'; exception when undefined_object then null; end $$;

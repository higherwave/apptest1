-- 0112_work_publish_checks.sql
-- Harmonic Current work, slice 4: validation before review.
--   core.work_publish_tokens  a person's own token for publishing from Claude Code (the design-rules publish command). It can only upload
--                             versions and check them, as that person, while they may edit in Harmonic. Only a hash is kept.
--   core.work_versions        gains the result of the rendered check (score, counts, findings, when, by whom) and the personal-data scan's
--                             flags (what kind and where; never the matched text).
-- New table and new nullable columns only: the previous code runs against it unchanged.
create table core.work_publish_tokens (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  user_id       uuid not null references core.users(id) on delete cascade,
  -- sha256 of the token, hex. The token is shown once, when it is made.
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- The last four characters, so a person can tell their tokens apart.
  hint          text not null check (char_length(hint) between 1 and 8),
  label         text check (char_length(label) <= 80),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
create index work_publish_tokens_user_idx on core.work_publish_tokens (workspace_id, user_id, created_at desc);
alter table core.work_publish_tokens enable row level security;
create policy workspace_isolation on core.work_publish_tokens using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.work_publish_tokens to sf_app'; exception when undefined_object then null; end $$;

alter table core.work_versions
  add column check_score    integer check (check_score between 0 and 100),
  add column check_errors   integer check (check_errors >= 0),
  add column check_warnings integer check (check_warnings >= 0),
  -- [{ "rule", "severity", "count", "examples", "title" }], as the rules package reports them.
  add column check_findings jsonb,
  add column checked_at     timestamptz,
  add column checked_by     uuid references core.users(id) on delete set null,
  -- [{ "kind": "email" | "phone" | "long-number" | "secret", "path": "index.html", "count": 2 }]; null = not scanned (uploaded before 0112).
  add column data_flags     jsonb;

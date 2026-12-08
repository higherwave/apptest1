-- 0089_timbre_proposals.sql
-- Shared approvals, slice A5: every Harmonic design system release goes through approval (David, 2026-12-08). A proposal is what is asked for: the
-- override layer as it should be released, its note, and (for a restore) the version it brings back. It is tied to one request of the shared approvals
-- service (core.approval_requests, kind 'design_system_version', subject id = the proposal's id). When every stage approves, the version is written
-- (core.timbre_versions) and its number is kept here. While a release proposal is open, an edit to the draft updates it and reopens every stage.
--
-- Backward compatible: a new table the previous code ignores.

create table core.timbre_proposals (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references core.workspaces(id) on delete cascade,
  -- The layer to release: { "<item>": "<value>" }, as the draft stood when asked (and after each later edit, for a release of the draft).
  overrides      jsonb not null default '{}'::jsonb,
  note           text check (note is null or length(note) <= 500),
  -- Set for a restore: the version whose layer this brings back (the draft is not followed).
  restored_from  integer,
  created_by     uuid references core.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- The version written when it was approved; null while open, rejected or withdrawn.
  released_number integer
);
create index timbre_proposals_workspace_idx on core.timbre_proposals (workspace_id, created_at desc);
alter table core.timbre_proposals enable row level security;
create policy workspace_isolation on core.timbre_proposals using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_proposals to sf_app'; exception when undefined_object then null; end $$;

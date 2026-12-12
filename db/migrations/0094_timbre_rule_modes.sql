-- 0094_timbre_rule_modes.sql
-- Harmonic step 3 (David's decisions, 2026-12-11): the code rules that run in a team's repo each have a mode, off, warn or enforce. A rule not listed here is
-- in warn, so an imported system fails nothing until someone chooses. An owner relaxes a rule (to warn or off) at once, with a reason that is logged; moving a
-- rule to enforce needs one Engineering approver, through the shared approvals service (subject type 'design_rule_mode', one row in
-- core.timbre_rule_promotions per request).
--   core.timbre_rule_modes       a rule's mode in this workspace, why, who set it and when
--   core.timbre_rule_promotions  a request to move a rule to enforce: the rule, why, who asked; the approval request points here by id
--
-- Backward compatible: new tables the previous code ignores.

create table core.timbre_rule_modes (
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  rule         text not null check (rule ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(rule) <= 80),
  mode         text not null check (mode in ('off', 'warn', 'enforce')),
  reason       text check (reason is null or length(reason) <= 1000),
  updated_by   uuid references core.users(id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, rule)
);
alter table core.timbre_rule_modes enable row level security;
create policy workspace_isolation on core.timbre_rule_modes using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_rule_modes to sf_app'; exception when undefined_object then null; end $$;

create table core.timbre_rule_promotions (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  rule         text not null check (rule ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(rule) <= 80),
  reason       text check (reason is null or length(reason) <= 1000),
  created_by   uuid references core.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index timbre_rule_promotions_workspace_idx on core.timbre_rule_promotions (workspace_id, rule, created_at desc);
alter table core.timbre_rule_promotions enable row level security;
create policy workspace_isolation on core.timbre_rule_promotions using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.timbre_rule_promotions to sf_app'; exception when undefined_object then null; end $$;

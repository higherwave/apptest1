-- 0073_timbre_rules.sql
-- Timbre, slice 2b: an owner's own rules, built from templates, and exceptions to a rule for one prototype. A rule can flag a page; it does not stop a release.
--   core.timbre_rules       an owner's rule: a template, its parameters, a severity and the prototypes it is for (all, or one product)
--   core.timbre_exceptions  a rule (core or an owner's) set aside for ONE prototype, with a reason and an expiry that is always required
-- The newest check of each prototype also keeps the snapshot it read (facts only: colors, sizes, names; never page text), so a rule change and a dry run can be worked out without opening a browser.
create table core.timbre_rules (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 120),
  template     text not null check (template in ('min-text-size', 'min-contrast', 'min-target-size', 'max-inline-styles', 'one-h1', 'allowed-fonts', 'deny-colors')),
  params       jsonb not null default '{}'::jsonb,
  severity     text not null default 'warning' check (severity in ('error', 'warning')),
  -- Null: every prototype. Otherwise only prototypes of that product.
  product      text check (product is null or length(product) <= 80),
  enabled      boolean not null default true,
  created_by   uuid references core.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index timbre_rules_workspace_idx on core.timbre_rules (workspace_id, created_at);
alter table core.timbre_rules enable row level security;
create policy workspace_isolation on core.timbre_rules using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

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

alter table core.timbre_checks add column snapshot jsonb;
-- When the findings were last worked out (a rule or exception change, or an exception expiring, works them out again from the snapshot).
alter table core.timbre_checks add column evaluated_at timestamptz not null default now();

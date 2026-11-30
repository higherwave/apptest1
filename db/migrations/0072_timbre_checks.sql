-- 0072_timbre_checks.sql
-- Timbre, slice 2a: rendered checks. A check opens a prototype in our own headless browser, reads the facts the core rules need (colors, sizes, names; never the words on the page),
-- keeps the findings, a score and a small picture of the first screen. History is kept (the newest ten per prototype) so a page can be watched improving. New table only.
create table core.timbre_checks (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  prototype_id  uuid not null references core.timbre_prototypes(id) on delete cascade,
  -- The rule pack and the design-system version the page was checked against (null: no version released yet, so the core colors were used).
  rule_pack     text not null,
  ds_version    integer,
  score         integer not null check (score between 0 and 100),
  errors        integer not null check (errors >= 0),
  warnings      integer not null check (warnings >= 0),
  -- [{ rule, severity, count, examples: [...] }]: places and numbers, never page text.
  findings      jsonb not null default '[]'::jsonb,
  truncated     boolean not null default false,
  image         bytea,
  image_type    text check (image_type in ('image/jpeg', 'image/png', 'image/webp')),
  checked_by    uuid references core.users(id) on delete set null,
  checked_at    timestamptz not null default now(),
  check ((image is null) = (image_type is null))
);
create index timbre_checks_prototype_idx on core.timbre_checks (prototype_id, checked_at desc);
alter table core.timbre_checks enable row level security;
create policy workspace_isolation on core.timbre_checks using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

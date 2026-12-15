-- 0105_timbre_monitor_details.sql
-- Harmonic drift monitoring, slice 2: a watched page can have a rule set aside, as a prototype can. The newest check keeps what the browser read (facts, not the page's words), so setting a
-- rule aside, or changing a rule, can be worked out again without opening the page. Added columns and a new table only.
--
--   core.timbre_monitor_pages.snapshot, evaluated_at   what the newest check read, and when its findings were last worked out
--   core.timbre_monitor_exceptions                     one rule set aside for one watched page, with the reason and the date it ends
alter table core.timbre_monitor_pages add column snapshot jsonb, add column evaluated_at timestamptz;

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

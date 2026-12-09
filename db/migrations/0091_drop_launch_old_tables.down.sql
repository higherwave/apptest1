-- Back to 0090: the three tables (as 0039, 0040, 0046 and 0047 left them) and the mirror function (as 0090 left it), refilled from the shared tables.
create table core.reviewer_assignments (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  user_id      uuid not null references core.users(id) on delete cascade,
  step         text not null check (step in ('product_leadership', 'sales', 'legal', 'documentation', 'marketing', 'final_decision')),
  team_id      uuid references core.teams(id) on delete cascade,
  role         text not null default 'primary' check (role in ('primary', 'alternate')),
  created_at   timestamptz not null default now(),
  created_by   uuid references core.users(id) on delete set null
);
create unique index reviewer_assignments_once on core.reviewer_assignments (user_id, step, coalesce(team_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index reviewer_assignments_workspace_idx on core.reviewer_assignments (workspace_id, step);

create table core.team_launch_steps (
  team_id      uuid not null references core.teams(id) on delete cascade,
  step         text not null check (step in ('product_leadership', 'sales', 'legal', 'documentation', 'marketing')),
  used         boolean not null,
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  primary key (team_id, step)
);
create trigger fill_workspace before insert on core.team_launch_steps for each row execute function core.fill_workspace_id('core.teams', 'team_id');
create index team_launch_steps_workspace on core.team_launch_steps (workspace_id);

create table delivery.launch_answers (
  id           uuid primary key default gen_random_uuid(),
  launch_id    uuid not null references delivery.launches(id) on delete cascade,
  step         text not null check (step in ('product_leadership', 'sales', 'legal', 'documentation', 'marketing', 'final_decision')),
  answer       text not null check (answer in ('ready', 'ready_with_conditions', 'changes_needed', 'not_applicable', 'go', 'go_with_conditions', 'no_go')),
  rationale    text not null default '',
  brief_key    text not null,
  open_items   jsonb,
  answered_by  uuid references core.users(id) on delete set null,
  answered_at  timestamptz not null default now(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade
);
create index launch_answers_latest_idx on delivery.launch_answers (launch_id, step, answered_at desc);
create trigger fill_workspace before insert on delivery.launch_answers for each row execute function core.fill_workspace_id('delivery.launches', 'launch_id');
create index launch_answers_workspace on delivery.launch_answers (workspace_id);

alter table core.reviewer_assignments enable row level security;
create policy workspace_isolation on core.reviewer_assignments using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
alter table core.team_launch_steps enable row level security;
create policy workspace_isolation on core.team_launch_steps using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
alter table delivery.launch_answers enable row level security;
create policy workspace_isolation on delivery.launch_answers using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
do $$ begin execute 'grant select, insert, update, delete on core.reviewer_assignments, core.team_launch_steps, delivery.launch_answers to sf_app'; exception when undefined_object then null; end $$;

insert into core.reviewer_assignments (id, workspace_id, user_id, step, team_id, role, created_at, created_by)
  select id, workspace_id, user_id, step, team_id, role, created_at, null from delivery.launch_approval_reviewers;
insert into core.team_launch_steps (team_id, step, used, workspace_id)
  select team_id, step, false, workspace_id from delivery.launch_approval_steps_off;
insert into delivery.launch_answers (id, launch_id, step, answer, rationale, brief_key, open_items, answered_by, answered_at, workspace_id)
  select a.id, a.launch_id, a.step, a.answer, a.rationale, a.brief_key, a.open_items, a.answered_by, a.answered_at, a.workspace_id
  from delivery.launch_approval_answers a where exists (select 1 from delivery.launches l where l.id = a.launch_id);

create function delivery.mirror_launch_approvals(ws uuid) returns void language plpgsql as $$
begin
  perform delivery.launch_requests(ws);
end $$;
do $$ begin execute 'grant execute on function delivery.mirror_launch_approvals(uuid) to sf_app'; exception when undefined_object then null; end $$;

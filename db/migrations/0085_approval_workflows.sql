-- 0085_approval_workflows.sql
-- Shared approvals, slice A1: approvals as a platform service that any app can use, for any kind of item (a launch, a design system version, a prototype).
-- Nothing reads these tables yet; Launch keeps its own tables until slice A2 moves it across. All six are new tables the previous code ignores.
--   core.approval_workflows        one per kind of item and workspace: how its requests are decided (every stage, or a final stage) and whether stages go in order.
--   core.approval_workflow_stages  the stages of a workflow: a stable key, a name, the answers allowed (each with its own label), and whether one reviewer or all must answer.
--   core.approval_reviewers        who reviews a stage: for every team (team_id null) or one team; approver ('primary') or backup ('alternate').
--   core.approval_stage_teams      a team that turned a stage off (or back on); no row means the stage is used. A final stage cannot be turned off (enforced in code).
--   core.approval_requests         one item asking for approval: its kind, id and version, the team whose reviewers apply, and a copy of the workflow's rules as they were
--                                  when it was asked, so a later change to the workflow never changes a request already under way.
--   core.approval_decisions        every answer ever given, kept: who, which stage, the answer, why, and the item version it was given on. The latest answer per person and
--                                  stage on the current version counts; one given on an older version is "reopened" and stays on the record.
-- "Workflow" here always means an approval workflow; the service blueprint (Journeys) keeps its own tables and is called the service workflow in docs.

create table core.approval_workflows (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  -- The kind of item, as the app that owns it registers it in code ('launch', 'design_system_version').
  subject_type text not null check (subject_type ~ '^[a-z][a-z0-9_]{0,39}$'),
  name         text not null check (length(btrim(name)) between 1 and 120),
  -- 'every_stage': approved when every stage approves, rejected when any stage rejects. 'final_stage': the final stage decides; the others inform it.
  decided_by   text not null check (decided_by in ('every_stage', 'final_stage')),
  -- In order: a stage opens only once every stage before it has approved. Otherwise all stages are open at once.
  in_order     boolean not null default false,
  version      integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references core.users(id) on delete set null,
  updated_by   uuid references core.users(id) on delete set null,
  unique (workspace_id, subject_type)
);
create index approval_workflows_workspace_idx on core.approval_workflows (workspace_id);

create table core.approval_workflow_stages (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  workflow_id  uuid not null references core.approval_workflows(id) on delete cascade,
  -- Stable across renames and reorders; decisions and team settings refer to it.
  key          text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name         text not null check (length(btrim(name)) between 1 and 80),
  position     integer not null check (position >= 0),
  -- 'any': one reviewer's answer settles the stage. 'all': every approver of the stage must answer.
  needs        text not null default 'any' check (needs in ('any', 'all')),
  is_final     boolean not null default false,
  -- The answers allowed at this stage, in order: [{outcome, label, needsReason}]. Outcomes are fixed (approve, approve_with_conditions, not_applicable,
  -- request_changes, reject); labels are the app's own words ("Ready", "Go"). Checked in code.
  answers      jsonb not null check (jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) between 2 and 6),
  unique (workflow_id, key)
);
create index approval_workflow_stages_workflow_idx on core.approval_workflow_stages (workflow_id, position);
create index approval_workflow_stages_workspace_idx on core.approval_workflow_stages (workspace_id);
-- At most one final stage per workflow.
create unique index approval_workflow_stages_one_final on core.approval_workflow_stages (workflow_id) where is_final;

create table core.approval_reviewers (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  stage_id     uuid not null references core.approval_workflow_stages(id) on delete cascade,
  user_id      uuid not null references core.users(id) on delete cascade,
  -- Null means every team, including teams made later.
  team_id      uuid references core.teams(id) on delete cascade,
  role         text not null default 'primary' check (role in ('primary', 'alternate')),
  created_at   timestamptz not null default now(),
  created_by   uuid references core.users(id) on delete set null
);
-- One assignment per person, stage and team (or all teams): nulls count as one value.
create unique index approval_reviewers_once on core.approval_reviewers (stage_id, user_id, coalesce(team_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index approval_reviewers_workspace_idx on core.approval_reviewers (workspace_id, user_id);

create table core.approval_stage_teams (
  workspace_id uuid not null references core.workspaces(id) on delete cascade,
  stage_id     uuid not null references core.approval_workflow_stages(id) on delete cascade,
  team_id      uuid not null references core.teams(id) on delete cascade,
  used         boolean not null,
  primary key (stage_id, team_id)
);
create index approval_stage_teams_workspace_idx on core.approval_stage_teams (workspace_id);

create table core.approval_requests (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references core.workspaces(id) on delete cascade,
  workflow_id     uuid not null references core.approval_workflows(id) on delete cascade,
  subject_type    text not null check (subject_type ~ '^[a-z][a-z0-9_]{0,39}$'),
  -- The item's own id, as text, so any app's item can be approved without a foreign key into its schema.
  subject_id      text not null check (length(subject_id) between 1 and 200),
  -- What the item looked like when reviewers last saw it (a brief's key, a version number). A new version reopens the stages.
  subject_version text not null check (length(subject_version) between 1 and 200),
  -- The item's name when it was asked, for lists that must not open every app's tables.
  title           text not null check (length(btrim(title)) between 1 and 200),
  -- Whose reviewers apply: a team's own when it has them, else the workspace's. Null: always the workspace's.
  team_id         uuid references core.teams(id) on delete set null,
  -- The workflow as it was when the request was made, with the stages this team uses: {decidedBy, inOrder, workflowVersion, stages: [...]}.
  rules           jsonb not null,
  status          text not null default 'open' check (status in ('open', 'approved', 'rejected', 'withdrawn')),
  requested_by    uuid references core.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  closed_at       timestamptz,
  check ((status = 'open') = (closed_at is null))
);
-- One open request per item.
create unique index approval_requests_one_open on core.approval_requests (workspace_id, subject_type, subject_id) where status = 'open';
create index approval_requests_subject_idx on core.approval_requests (workspace_id, subject_type, subject_id, created_at desc);
create index approval_requests_open_idx on core.approval_requests (workspace_id, created_at desc) where status = 'open';

create table core.approval_decisions (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references core.workspaces(id) on delete cascade,
  request_id      uuid not null references core.approval_requests(id) on delete cascade,
  stage_key       text not null,
  -- Kept when the person leaves: their name stays on the record.
  user_id         uuid references core.users(id) on delete set null,
  user_name       text not null,
  outcome         text not null check (outcome in ('approve', 'approve_with_conditions', 'not_applicable', 'request_changes', 'reject')),
  reason          text not null default '',
  subject_version text not null,
  -- For a final stage: the stages that had not approved when it decided, with their state, so deciding past open items is on the record.
  open_items      jsonb,
  created_at      timestamptz not null default now()
);
create index approval_decisions_request_idx on core.approval_decisions (request_id, stage_key, created_at);
create index approval_decisions_workspace_idx on core.approval_decisions (workspace_id);

-- A child row always carries its parent's workspace (migration 0046's trigger), so it can never disagree with its parent.
create trigger fill_workspace before insert on core.approval_workflow_stages for each row execute function core.fill_workspace_id('core.approval_workflows', 'workflow_id');
create trigger fill_workspace before insert on core.approval_reviewers       for each row execute function core.fill_workspace_id('core.approval_workflow_stages', 'stage_id');
create trigger fill_workspace before insert on core.approval_stage_teams     for each row execute function core.fill_workspace_id('core.approval_workflow_stages', 'stage_id');
create trigger fill_workspace before insert on core.approval_requests        for each row execute function core.fill_workspace_id('core.approval_workflows', 'workflow_id');
create trigger fill_workspace before insert on core.approval_decisions       for each row execute function core.fill_workspace_id('core.approval_requests', 'request_id');

alter table core.approval_workflows enable row level security;
create policy workspace_isolation on core.approval_workflows using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
alter table core.approval_workflow_stages enable row level security;
create policy workspace_isolation on core.approval_workflow_stages using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
alter table core.approval_reviewers enable row level security;
create policy workspace_isolation on core.approval_reviewers using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
alter table core.approval_stage_teams enable row level security;
create policy workspace_isolation on core.approval_stage_teams using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
alter table core.approval_requests enable row level security;
create policy workspace_isolation on core.approval_requests using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());
alter table core.approval_decisions enable row level security;
create policy workspace_isolation on core.approval_decisions using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace());

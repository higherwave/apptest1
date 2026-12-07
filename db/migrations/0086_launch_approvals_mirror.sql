-- 0086_launch_approvals_mirror.sql
-- migrate: allow-destructive (reviewed by David 2026-12-07: the deletes touch only the shared copies rebuilt in the same call)
-- Shared approvals, slice A2b: Launch's approvals are copied into the shared approval tables (migration 0085) and kept in step, while Launch still reads its
-- own tables. Slice A2c switches Launch's reads to the shared tables; a later clean-up retires the old ones.
--
-- delivery.mirror_launch_approvals(ws) rebuilds one workspace's copy from Launch's tables, so there is ONE definition of how Launch maps onto the service:
--   - the workspace's 'launch' approval workflow, made once: decided by a final stage, all steps open at once, Launch's six steps with Launch's own words;
--   - reviewers: exactly core.reviewer_assignments, with the same ids;
--   - steps a team turned off: exactly core.team_launch_steps where not used;
--   - one request per launch that has answers (the subject id is the launch id); a request whose launch is gone (deleted with its project) goes too, and is
--     made again if the project comes back from the Trash;
--   - every answer, with the same id, its answer mapped to the service's outcome (ready/go = approve, with conditions = approve_with_conditions,
--     changes needed = request_changes, not applicable = not_applicable, no-go = reject), its rationale, brief key (the item version) and open items.
-- Answers are append-only, so they are only ever added. The server calls this after every change to Launch's approvers, team steps or answers, and the demo
-- loaders call it after loading. It lives in delivery because it reads Launch's tables (core never reads delivery).
--
-- The deletes below touch only the shared approval tables for the workspace's 'launch' workflow (rows that are rebuilt from Launch's tables in the same
-- call); nothing of Launch's own is deleted.
--
-- Backward compatible: a new function and new rows the previous code ignores.

create function delivery.mirror_launch_approvals(ws uuid) returns void language plpgsql as $$
declare
  wf uuid;
  step_answers jsonb := '[{"outcome":"approve","label":"Ready","needsReason":false},{"outcome":"approve_with_conditions","label":"Ready with conditions","needsReason":true},{"outcome":"request_changes","label":"Changes needed","needsReason":true},{"outcome":"not_applicable","label":"Not applicable","needsReason":true}]';
  final_answers jsonb := '[{"outcome":"approve","label":"Go","needsReason":false},{"outcome":"approve_with_conditions","label":"Go with conditions","needsReason":true},{"outcome":"reject","label":"No-go","needsReason":true}]';
begin
  -- The workflow and its six steps.
  insert into core.approval_workflows (workspace_id, subject_type, name, decided_by, in_order) values (ws, 'launch', 'Launch', 'final_stage', false)
    on conflict (workspace_id, subject_type) do nothing;
  select id into wf from core.approval_workflows where workspace_id = ws and subject_type = 'launch';
  insert into core.approval_workflow_stages (workspace_id, workflow_id, key, name, position, needs, is_final, answers)
    select ws, wf, s.key, s.name, s.position, 'any', s.key = 'final_decision', case when s.key = 'final_decision' then final_answers else step_answers end
    from (values ('product_leadership', 'Product leadership', 0), ('sales', 'Sales', 1), ('legal', 'Legal', 2), ('documentation', 'Documentation', 3),
                 ('marketing', 'Marketing', 4), ('final_decision', 'Final decision', 5)) as s(key, name, position)
    on conflict (workflow_id, key) do nothing;

  -- Reviewers, as Launch has them.
  delete from core.approval_reviewers r using core.approval_workflow_stages s where s.id = r.stage_id and s.workflow_id = wf;
  insert into core.approval_reviewers (id, workspace_id, stage_id, user_id, team_id, role, created_at, created_by)
    select ra.id, ws, s.id, ra.user_id, ra.team_id, ra.role, ra.created_at, ra.created_by
    from core.reviewer_assignments ra join core.approval_workflow_stages s on s.workflow_id = wf and s.key = ra.step
    where ra.workspace_id = ws;

  -- Steps a team turned off.
  delete from core.approval_stage_teams t using core.approval_workflow_stages s where s.id = t.stage_id and s.workflow_id = wf;
  insert into core.approval_stage_teams (workspace_id, stage_id, team_id, used)
    select ws, s.id, tl.team_id, false
    from core.team_launch_steps tl join core.teams tm on tm.id = tl.team_id and tm.workspace_id = ws join core.approval_workflow_stages s on s.workflow_id = wf and s.key = tl.step
    where not tl.used;

  -- Requests whose launch is gone.
  delete from core.approval_requests r
    where r.workspace_id = ws and r.subject_type = 'launch' and not exists (select 1 from delivery.launches l where l.workspace_id = ws and l.id::text = r.subject_id);

  -- A request for every launch with answers. Its version is the brief of the latest answer (Launch works out the current brief when it reads).
  insert into core.approval_requests (workspace_id, workflow_id, subject_type, subject_id, subject_version, title, team_id, rules, requested_by, created_at, updated_at)
    select ws, wf, 'launch', l.id::text,
      (select a.brief_key from delivery.launch_answers a where a.launch_id = l.id order by a.answered_at desc, a.id desc limit 1),
      coalesce(nullif(left(btrim(l.name), 200), ''), 'Launch'),
      p.team_id,
      jsonb_build_object('decidedBy', 'final_stage', 'inOrder', false, 'workflowVersion', 1, 'stages',
        (select jsonb_agg(jsonb_build_object('key', s.key, 'name', s.name, 'needs', s.needs, 'isFinal', s.is_final, 'answers', s.answers) order by s.position)
           from core.approval_workflow_stages s where s.workflow_id = wf)),
      l.created_by,
      (select min(a.answered_at) from delivery.launch_answers a where a.launch_id = l.id),
      now()
    from delivery.launches l join core.projects p on p.id = l.project_id
    where l.workspace_id = ws
      and exists (select 1 from delivery.launch_answers a where a.launch_id = l.id)
      and not exists (select 1 from core.approval_requests r where r.workspace_id = ws and r.subject_type = 'launch' and r.subject_id = l.id::text and r.status = 'open');

  -- Each request follows its launch's team and latest brief.
  update core.approval_requests r set team_id = p.team_id,
      subject_version = (select a.brief_key from delivery.launch_answers a where a.launch_id = l.id order by a.answered_at desc, a.id desc limit 1)
    from delivery.launches l join core.projects p on p.id = l.project_id
    where r.workspace_id = ws and r.subject_type = 'launch' and r.status = 'open' and r.subject_id = l.id::text
      and (r.team_id is distinct from p.team_id or r.subject_version is distinct from (select a.brief_key from delivery.launch_answers a where a.launch_id = l.id order by a.answered_at desc, a.id desc limit 1));

  -- Every answer, once.
  insert into core.approval_decisions (id, workspace_id, request_id, stage_key, user_id, user_name, outcome, reason, subject_version, open_items, created_at)
    select a.id, ws, r.id, a.step, a.answered_by, coalesce(u.display_name, 'Someone'),
      case a.answer when 'ready' then 'approve' when 'go' then 'approve' when 'ready_with_conditions' then 'approve_with_conditions'
                    when 'go_with_conditions' then 'approve_with_conditions' when 'changes_needed' then 'request_changes'
                    when 'not_applicable' then 'not_applicable' when 'no_go' then 'reject' end,
      a.rationale, a.brief_key, a.open_items, a.answered_at
    from delivery.launch_answers a
    join core.approval_requests r on r.workspace_id = ws and r.subject_type = 'launch' and r.subject_id = a.launch_id::text and r.status = 'open'
    left join core.users u on u.id = a.answered_by
    where a.workspace_id = ws
    on conflict (id) do nothing;
  -- A demo script may move an answer's date (to show a launch's results after some weeks): follow it.
  update core.approval_decisions d set created_at = a.answered_at
    from delivery.launch_answers a
    where d.workspace_id = ws and a.workspace_id = ws and d.id = a.id and d.created_at is distinct from a.answered_at;
end $$;

do $$ begin execute 'grant execute on function delivery.mirror_launch_approvals(uuid) to sf_app'; exception when undefined_object then null; end $$;

-- Copy every workspace's Launch approvals now.
do $$ declare w record; begin
  for w in select id from core.workspaces loop perform delivery.mirror_launch_approvals(w.id); end loop;
end $$;

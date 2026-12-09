-- Back to 0088: the copy is rebuilt from Launch's old tables again. Answers and approvers written since 0090 exist only in the shared tables, so
-- they are copied back into the old ones first (same ids), or the rebuild would remove them.
-- migrate: allow-destructive (a down migration; its deletes are 0088's, touching only the shared copies rebuilt in the same call)
insert into core.reviewer_assignments (id, workspace_id, user_id, step, team_id, role, created_at, created_by)
  select ar.id, ar.workspace_id, ar.user_id, s.key, ar.team_id, ar.role, ar.created_at, ar.created_by
  from core.approval_reviewers ar join core.approval_workflow_stages s on s.id = ar.stage_id join core.approval_workflows w on w.id = s.workflow_id and w.subject_type = 'launch'
  on conflict do nothing;
insert into core.team_launch_steps (team_id, step, used)
  select t.team_id, s.key, false
  from core.approval_stage_teams t join core.approval_workflow_stages s on s.id = t.stage_id join core.approval_workflows w on w.id = s.workflow_id and w.subject_type = 'launch'
  where not t.used
  on conflict (team_id, step) do update set used = false;
insert into delivery.launch_answers (id, launch_id, step, answer, rationale, brief_key, open_items, answered_at, answered_by)
  select a.id, a.launch_id, a.step, a.answer, a.rationale, a.brief_key, a.open_items, a.answered_at, a.answered_by
  from delivery.launch_approval_answers a
  where exists (select 1 from delivery.launches l where l.id = a.launch_id)
  on conflict (id) do nothing;

create or replace function delivery.mirror_launch_approvals(ws uuid) returns void language plpgsql as $$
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

  -- A request for every launch (Launch asks for answers whether or not any were given). Its stored version is the brief of the latest answer, or 'none';
  -- Launch works out the current brief when it reads and gives it to the service (registerApprovalSubject's currentVersions).
  insert into core.approval_requests (workspace_id, workflow_id, subject_type, subject_id, subject_version, title, team_id, rules, requested_by, created_at, updated_at)
    select ws, wf, 'launch', l.id::text,
      coalesce((select a.brief_key from delivery.launch_answers a where a.launch_id = l.id order by a.answered_at desc, a.id desc limit 1), 'none'),
      coalesce(nullif(left(btrim(l.name), 200), ''), 'Launch'),
      p.team_id,
      jsonb_build_object('decidedBy', 'final_stage', 'inOrder', false, 'workflowVersion', 1, 'stages',
        (select jsonb_agg(jsonb_build_object('key', s.key, 'name', s.name, 'needs', s.needs, 'isFinal', s.is_final, 'answers', s.answers) order by s.position)
           from core.approval_workflow_stages s where s.workflow_id = wf)),
      l.created_by,
      coalesce((select min(a.answered_at) from delivery.launch_answers a where a.launch_id = l.id), l.created_at),
      now()
    from delivery.launches l join core.projects p on p.id = l.project_id
    where l.workspace_id = ws
      and not exists (select 1 from core.approval_requests r where r.workspace_id = ws and r.subject_type = 'launch' and r.subject_id = l.id::text and r.status = 'open');

  -- Each request follows its launch's name, team and latest brief.
  update core.approval_requests r set team_id = p.team_id, title = coalesce(nullif(left(btrim(l.name), 200), ''), 'Launch'),
      subject_version = coalesce((select a.brief_key from delivery.launch_answers a where a.launch_id = l.id order by a.answered_at desc, a.id desc limit 1), 'none'),
      updated_at = now()
    from delivery.launches l join core.projects p on p.id = l.project_id
    where r.workspace_id = ws and r.subject_type = 'launch' and r.status = 'open' and r.subject_id = l.id::text
      and (r.team_id is distinct from p.team_id or r.title is distinct from coalesce(nullif(left(btrim(l.name), 200), ''), 'Launch')
           or r.subject_version is distinct from coalesce((select a.brief_key from delivery.launch_answers a where a.launch_id = l.id order by a.answered_at desc, a.id desc limit 1), 'none'));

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

drop function delivery.launch_requests(uuid);

-- 0090_launch_writes_shared.sql
-- Shared approvals, the Launch clean-up (first release): Launch now WRITES its approvals straight into the shared tables (approvers and backups in
-- core.approval_reviewers, steps a team turned off in core.approval_stage_teams, answers in core.approval_decisions), as it has read them since slice A2c.
-- Launch's old tables (core.reviewer_assignments, core.team_launch_steps, delivery.launch_answers) are no longer written or read; they stay, untouched, so
-- this release can be rolled back. A later release drops them, after review.
--
-- 1. The copy is brought in step one last time (the previous mirror, unchanged).
-- 2. delivery.launch_requests(ws) keeps what the shared copy still needs from Launch's tables: the 'launch' workflow and its six steps, made once, and an
--    open request for every launch, following the launch's name and its project's team. It reads no approvals and removes nothing; a request goes with
--    its launch's project to the Trash (server/trash.ts) and comes back with it.
-- 3. delivery.mirror_launch_approvals(ws) becomes that, so the previous code, during a deploy, no longer rebuilds the copy from the old tables over answers
--    the new code wrote. (A write the previous code makes in those minutes lands in the old tables only.)
--
-- Backward compatible: the views of 0087 are unchanged; nothing is dropped.

do $$ declare w record; begin
  for w in select id from core.workspaces loop perform delivery.mirror_launch_approvals(w.id); end loop;
end $$;

create function delivery.launch_requests(ws uuid) returns uuid language plpgsql as $$
declare
  wf uuid;
  step_answers jsonb := '[{"outcome":"approve","label":"Ready","needsReason":false},{"outcome":"approve_with_conditions","label":"Ready with conditions","needsReason":true},{"outcome":"request_changes","label":"Changes needed","needsReason":true},{"outcome":"not_applicable","label":"Not applicable","needsReason":true}]';
  final_answers jsonb := '[{"outcome":"approve","label":"Go","needsReason":false},{"outcome":"approve_with_conditions","label":"Go with conditions","needsReason":true},{"outcome":"reject","label":"No-go","needsReason":true}]';
begin
  insert into core.approval_workflows (workspace_id, subject_type, name, decided_by, in_order) values (ws, 'launch', 'Launch', 'final_stage', false)
    on conflict (workspace_id, subject_type) do nothing;
  select id into wf from core.approval_workflows where workspace_id = ws and subject_type = 'launch';
  insert into core.approval_workflow_stages (workspace_id, workflow_id, key, name, position, needs, is_final, answers)
    select ws, wf, s.key, s.name, s.position, 'any', s.key = 'final_decision', case when s.key = 'final_decision' then final_answers else step_answers end
    from (values ('product_leadership', 'Product leadership', 0), ('sales', 'Sales', 1), ('legal', 'Legal', 2), ('documentation', 'Documentation', 3),
                 ('marketing', 'Marketing', 4), ('final_decision', 'Final decision', 5)) as s(key, name, position)
    on conflict (workflow_id, key) do nothing;

  -- A request for every launch. Its stored version is the brief of the latest answer (set when an answer is given), or 'none'.
  insert into core.approval_requests (workspace_id, workflow_id, subject_type, subject_id, subject_version, title, team_id, rules, requested_by, created_at, updated_at)
    select ws, wf, 'launch', l.id::text, 'none', coalesce(nullif(left(btrim(l.name), 200), ''), 'Launch'), p.team_id,
      jsonb_build_object('decidedBy', 'final_stage', 'inOrder', false, 'workflowVersion', 1, 'stages',
        (select jsonb_agg(jsonb_build_object('key', s.key, 'name', s.name, 'needs', s.needs, 'isFinal', s.is_final, 'answers', s.answers) order by s.position)
           from core.approval_workflow_stages s where s.workflow_id = wf)),
      l.created_by, l.created_at, now()
    from delivery.launches l join core.projects p on p.id = l.project_id
    where l.workspace_id = ws
      and not exists (select 1 from core.approval_requests r where r.workspace_id = ws and r.subject_type = 'launch' and r.subject_id = l.id::text and r.status = 'open');

  -- Each request follows its launch's name and its project's team.
  update core.approval_requests r set team_id = p.team_id, title = coalesce(nullif(left(btrim(l.name), 200), ''), 'Launch'), updated_at = now()
    from delivery.launches l join core.projects p on p.id = l.project_id
    where r.workspace_id = ws and r.subject_type = 'launch' and r.status = 'open' and r.subject_id = l.id::text
      and (r.team_id is distinct from p.team_id or r.title is distinct from coalesce(nullif(left(btrim(l.name), 200), ''), 'Launch'));
  return wf;
end $$;

create or replace function delivery.mirror_launch_approvals(ws uuid) returns void language plpgsql as $$
begin
  perform delivery.launch_requests(ws);
end $$;

do $$ begin execute 'grant execute on function delivery.launch_requests(uuid) to sf_app'; exception when undefined_object then null; end $$;

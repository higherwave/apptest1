-- 0087_launch_approval_views.sql
-- Shared approvals, slice A2c: Launch reads its approvals from the shared tables. Three views show the shared copy in Launch's own words, so each reader
-- swaps a table name for a view and keeps its logic:
--   delivery.launch_approval_answers     every answer (= core.approval_decisions of a 'launch' request), with Launch's answer word, brief key and launch id
--   delivery.launch_approval_reviewers   who approves and backs up each step (= core.approval_reviewers on the 'launch' workflow)
--   delivery.launch_approval_steps_off   the steps a team turned off (= core.approval_stage_teams where not used)
-- They are security_invoker, so row-level security on the shared tables applies to whoever reads them (a workspace sees only its own rows).
-- Launch still WRITES its own tables and delivery.mirror_launch_approvals (0086) copies every change in the same transaction, so going back to the
-- previous code is safe. The catch-up at the end copies anything written while the previous deploy was being replaced.
--
-- Backward compatible: new views and new rows the previous code ignores.

create view delivery.launch_approval_answers with (security_invoker = true) as
  select d.id, d.workspace_id, r.subject_id::uuid as launch_id, d.stage_key as step,
         case d.outcome
           when 'approve' then case when d.stage_key = 'final_decision' then 'go' else 'ready' end
           when 'approve_with_conditions' then case when d.stage_key = 'final_decision' then 'go_with_conditions' else 'ready_with_conditions' end
           when 'request_changes' then 'changes_needed'
           when 'not_applicable' then 'not_applicable'
           when 'reject' then 'no_go'
         end as answer,
         d.reason as rationale, d.subject_version as brief_key, d.open_items, d.created_at as answered_at, d.user_id as answered_by
    from core.approval_decisions d join core.approval_requests r on r.id = d.request_id
   where r.subject_type = 'launch';

create view delivery.launch_approval_reviewers with (security_invoker = true) as
  select ar.id, ar.workspace_id, ar.user_id, s.key as step, ar.team_id, ar.role, ar.created_at
    from core.approval_reviewers ar
    join core.approval_workflow_stages s on s.id = ar.stage_id
    join core.approval_workflows w on w.id = s.workflow_id and w.subject_type = 'launch';

create view delivery.launch_approval_steps_off with (security_invoker = true) as
  select t.workspace_id, t.team_id, s.key as step
    from core.approval_stage_teams t
    join core.approval_workflow_stages s on s.id = t.stage_id
    join core.approval_workflows w on w.id = s.workflow_id and w.subject_type = 'launch'
   where not t.used;

do $$ begin
  execute 'grant select on delivery.launch_approval_answers, delivery.launch_approval_reviewers, delivery.launch_approval_steps_off to sf_app';
exception when undefined_object then null; end $$;

-- Catch up: anything Launch wrote while the previous deploy was being replaced.
do $$ declare w record; begin
  for w in select id from core.workspaces loop perform delivery.mirror_launch_approvals(w.id); end loop;
end $$;

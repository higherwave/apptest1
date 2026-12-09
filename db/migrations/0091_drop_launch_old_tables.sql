-- 0091_drop_launch_old_tables.sql
-- migrate: allow-destructive (reviewed by David 2026-12-08: drops Launch's old approval tables and the mirror function, unused since 0090; every row is in the shared tables)
-- Shared approvals, the Launch clean-up (second release): Launch's old approval tables, unused since 0090, are dropped, with the mirror function.
-- What is lost: nothing Launch shows. Every row of these tables was copied to the shared tables by the mirror (0086/0088), checked equal by the A2c tests
-- and once more by 0090 before the mirror stopped; since 0090 nothing writes them.
--   delivery.launch_answers       -> core.approval_decisions (same ids)
--   core.reviewer_assignments     -> core.approval_reviewers (same ids)
--   core.team_launch_steps        -> core.approval_stage_teams (rows where not used)
-- The Trash may still hold a project deleted before 0090 whose snapshot names delivery.launch_answers: the restore code reads those answers from the
-- snapshot itself and skips the missing table.
-- Backward compatible with 0090's code: it no longer reads or writes these tables (its restore of a pre-0090 snapshot is the one exception, for the
-- minutes of the deploy).

drop function delivery.mirror_launch_approvals(uuid);
drop table delivery.launch_answers;
drop table core.team_launch_steps;
drop table core.reviewer_assignments;

-- 0083_watch_rollout.sql
-- The closed loop, partial rollout: a launch that reached only some of the accounts that raised the problem is judged on those accounts alone. NULL (every existing watch) means
-- everyone the problem came from has it. Otherwise a list of the cohort's accounts (normalised names) that have the release. Backward compatible: a new nullable column.
alter table delivery.launch_watches add column rollout jsonb;

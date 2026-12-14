-- 0101_launch_check_rollup.sql
-- The shared verdict, step 2 slice 2 (2026-12-13): a launch's result is read from its topics. Each check keeps the roll-up (worked when every topic is better; needs attention
-- when any topic is worse, or still raised once its reading is confirmed at 90 days; otherwise watching) and each topic's own reading beside it.
-- The launch-level verdict (verdict, counts, reason) is still written and kept as history; checks made before this have no result (null) and show that verdict.
--
-- Backward compatible: new nullable / defaulted columns the previous code ignores.
alter table delivery.launch_watch_checks
  add column result text check (result in ('worked', 'needs_attention', 'watching')),
  add column topics jsonb not null default '[]'::jsonb;

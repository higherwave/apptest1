-- 0101_launch_check_rollup.down.sql
alter table delivery.launch_watch_checks drop column result, drop column topics;

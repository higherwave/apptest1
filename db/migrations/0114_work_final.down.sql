delete from core.work_slack_posts where kind = 'final';
alter table core.work_slack_posts drop constraint work_slack_posts_kind_check;
alter table core.work_slack_posts add constraint work_slack_posts_kind_check check (kind in ('version', 'review'));
alter table core.timbre_monitor_pages drop column if exists work_design_id;
alter table delivery.design_items drop column if exists work_version_id;
drop index if exists core.work_versions_final_idx;
alter table core.work_versions drop column if exists final_by, drop column if exists final_at;

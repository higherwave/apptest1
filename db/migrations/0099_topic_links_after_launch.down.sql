-- 0099_topic_links_after_launch.down.sql
alter table core.pulse_project_links drop column after_launch;

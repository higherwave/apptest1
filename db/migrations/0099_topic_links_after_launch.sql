-- 0099_topic_links_after_launch.sql
-- Automatic matching, slice 5 (2026-12-13): a topic can be linked to a project after its launch's go. Such a link is marked, and the system's own suggestion made after
-- the go never counts by itself: only a person's confirmation makes it count (David's decision, 2026-12-13).
--
-- Backward compatible: a new column with a default the previous code ignores (it treats every link as made before the go, as it did).
alter table core.pulse_project_links add column after_launch boolean not null default false;

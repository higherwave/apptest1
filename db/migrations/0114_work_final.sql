-- 0114_work_final.sql
-- Harmonic Current work, slice 6 (David's decisions, 2026-12-16):
--   core.work_versions.final_at/final_by    a version flagged final. Per version: a design can have several finals over time; its newest is its current final.
--   delivery.design_items.work_version_id   a requirement's design, chosen in Signal Flow's Design step from final versions. It changes only when someone
--                                           chooses another version (the step shows when a newer final exists).
--   core.timbre_monitor_pages.work_design_id  a watched page that follows a design's newest final version, checked through a fresh expiring link each time
--                                           (no link is stored). Added automatically when a design gets its first final version.
--   core.work_slack_posts.kind              gains 'final' (a reply in the version's thread when it is flagged final).
-- New nullable columns and a widened check only: the previous code runs against it unchanged.
alter table core.work_versions add column final_at timestamptz, add column final_by uuid references core.users(id) on delete set null;
create index work_versions_final_idx on core.work_versions (design_id, number desc) where final_at is not null;

alter table delivery.design_items add column work_version_id uuid references core.work_versions(id) on delete set null;
create index design_items_work_version_idx on delivery.design_items (work_version_id) where work_version_id is not null;

alter table core.timbre_monitor_pages add column work_design_id uuid unique references core.work_designs(id) on delete cascade;

alter table core.work_slack_posts drop constraint work_slack_posts_kind_check;
alter table core.work_slack_posts add constraint work_slack_posts_kind_check check (kind in ('version', 'review', 'final'));

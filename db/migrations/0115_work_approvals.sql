-- Harmonic Current work, slice 7 (2026-12-16): a gallery entry can point at a fixed Current work version instead of a web address, and a design's
-- Slack thread gets replies about its approvals. The approvals themselves live in the shared approvals tables (no new table).
-- Previous code compatible: the new column is nullable, and only this release makes entries without an address.
alter table core.timbre_prototypes add column work_version_id uuid references core.work_versions(id);
alter table core.timbre_prototypes alter column url drop not null;
alter table core.timbre_prototypes add constraint timbre_prototypes_points_somewhere check (url is not null or work_version_id is not null);
create unique index timbre_prototypes_work_version_idx on core.timbre_prototypes (work_version_id) where work_version_id is not null;

alter table core.work_slack_posts drop constraint work_slack_posts_kind_check;
alter table core.work_slack_posts add constraint work_slack_posts_kind_check check (kind in ('version', 'review', 'final', 'approval'));

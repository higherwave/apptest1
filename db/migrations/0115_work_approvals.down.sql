delete from core.work_slack_posts where kind = 'approval';
alter table core.work_slack_posts drop constraint work_slack_posts_kind_check;
alter table core.work_slack_posts add constraint work_slack_posts_kind_check check (kind in ('version', 'review', 'final'));

delete from core.timbre_prototypes where url is null;
drop index if exists core.timbre_prototypes_work_version_idx;
alter table core.timbre_prototypes drop constraint timbre_prototypes_points_somewhere;
alter table core.timbre_prototypes alter column url set not null;
alter table core.timbre_prototypes drop column work_version_id;

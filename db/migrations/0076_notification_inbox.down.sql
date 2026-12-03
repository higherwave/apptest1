update core.notifications set status = 'failed', error = coalesce(error, 'skipped') where status = 'skipped';
alter table core.notifications drop constraint notifications_status_check;
alter table core.notifications add constraint notifications_status_check check (status in ('pending', 'sent', 'failed', 'held'));
drop index core.notifications_inbox_idx;
alter table core.notifications drop column read_at;

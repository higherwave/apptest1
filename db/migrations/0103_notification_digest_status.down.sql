-- Rows kept for the digest become 'skipped' (kept for the bell, not sent), which the previous code understands.
update core.notifications set status = 'skipped' where status = 'digest';
alter table core.notifications drop constraint notifications_status_check;
alter table core.notifications add constraint notifications_status_check check (status in ('pending', 'sent', 'failed', 'held', 'skipped'));

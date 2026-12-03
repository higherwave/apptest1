-- 0076_notification_inbox.sql
-- The in-app bell reads the messages the app already keeps in core.notifications: nothing is written twice. Two additions, both backward compatible (the previous code never
-- writes either and only reads rows it made):
--   read_at   when the person opened or cleared it in the bell; null while it is unread
--   'skipped' a Conversational Intelligence alert or digest kept for the bell only, because the person turned the emails off
alter table core.notifications add column read_at timestamptz;
alter table core.notifications drop constraint notifications_status_check;
alter table core.notifications add constraint notifications_status_check check (status in ('pending', 'sent', 'failed', 'held', 'skipped'));
create index notifications_inbox_idx on core.notifications (recipient_id, created_at desc) where read_at is null;

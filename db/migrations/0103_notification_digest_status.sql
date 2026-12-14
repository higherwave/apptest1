-- 0103_notification_digest_status.sql
-- Notifications slice 2: awareness messages (a step answered, a storyboard written, requirements locked or returned to draft, a step nobody covers, readings due,
-- what customers say about a launch, a design system version decided) are no longer emailed one by one. They are stored at once, so the bell shows them, with
-- the new status 'digest': kept for the person's Monday email, which summarises the week and links to My notifications. Backward compatible: the previous
-- code never writes 'digest' and only reads rows it made.
alter table core.notifications drop constraint notifications_status_check;
alter table core.notifications add constraint notifications_status_check check (status in ('pending', 'sent', 'failed', 'held', 'skipped', 'digest'));

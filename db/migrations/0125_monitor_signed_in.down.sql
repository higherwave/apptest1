delete from core.timbre_monitor_pages where kind = 'signed-in';
alter table core.timbre_monitor_pages drop column if exists reported_at, drop column if exists source_repo, drop column if exists kind;

drop table if exists core.timbre_monitor_exceptions;
alter table core.timbre_monitor_pages drop column if exists snapshot, drop column if exists evaluated_at;

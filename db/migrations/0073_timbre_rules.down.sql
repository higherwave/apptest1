alter table core.timbre_checks drop column if exists evaluated_at;
alter table core.timbre_checks drop column if exists snapshot;
drop table if exists core.timbre_exceptions;
drop table if exists core.timbre_rules;

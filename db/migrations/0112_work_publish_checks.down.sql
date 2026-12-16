alter table core.work_versions
  drop column if exists data_flags,
  drop column if exists checked_by,
  drop column if exists checked_at,
  drop column if exists check_findings,
  drop column if exists check_warnings,
  drop column if exists check_errors,
  drop column if exists check_score;
drop table if exists core.work_publish_tokens;

-- 0106_timbre_monitor_history.sql
-- Harmonic drift monitoring, slice 3: history and trend. Each check's totals also say what it was checked against (so a lower score can be told apart from a change of rules) and how
-- many rules were ignored for the page at the time. Added columns only.
--
--   core.timbre_monitor_checks.basis     a fingerprint of the owner's rules that were on (the rule pack and design system version are already columns). Null on earlier checks.
--   core.timbre_monitor_checks.ignored   how many findings did not count because the page ignores their rule
alter table core.timbre_monitor_checks add column basis text, add column ignored integer not null default 0 check (ignored >= 0);

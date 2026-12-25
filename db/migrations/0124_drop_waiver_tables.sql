-- 0124_drop_waiver_tables.sql
-- migrate: allow-destructive (David asked for it 2026-12-24: drops the two retired waiver tables, unused since the waivers were retired on 2026-12-18; no review wanted if nothing else uses them)
-- Harmonic waivers, the clean-up (second release): the per-prototype and per-watched-page "exception" is gone from the screens, routes, server code and the rules package
-- (README, "Waivers retired"). Nothing reads or writes either table; every finding counts. A setting-aside no longer changes any score or finding, so the rows hold nothing that is still in use.
--   core.timbre_exceptions          (0073)  a rule set aside for one prototype
--   core.timbre_monitor_exceptions  (0105)  a rule set aside for one watched page
-- Nothing refers to either table (no foreign key points at them), so the order does not matter.
-- Backward compatible with the code that is live: it does not name them.
drop table core.timbre_monitor_exceptions;
drop table core.timbre_exceptions;

-- 0126_monitor_scheme.sql
-- Harmonic dark theme, slice D5: a watched page can also be checked in the dark theme. The dark check is its own row beside the light one (same address and width), so its history,
-- findings, weekly report and stale marking all work as for any page. It exists only while the team has dark checks turned on (core.workspace_features, feature 'timbre_dark_checks').
--   scheme   'light' (as the page draws by default) or 'dark' (the browser asks for the dark colour scheme, and the page carries a dark class)
-- The unique key gains the scheme. Backward compatible: an added column with a default, and a wider unique index (the old constraint is replaced by one that allows everything it did).
alter table core.timbre_monitor_pages add column scheme text not null default 'light' check (scheme in ('light', 'dark'));
alter table core.timbre_monitor_pages drop constraint timbre_monitor_pages_workspace_id_url_width_key;
create unique index timbre_monitor_pages_key on core.timbre_monitor_pages (workspace_id, url, width, scheme);
-- The switch lives with the other per-workspace switches.
alter table core.workspace_features drop constraint if exists workspace_features_feature_check;
alter table core.workspace_features add constraint workspace_features_feature_check check (feature in ('pulse', 'pulse_demo', 'timbre', 'timbre_weekly', 'timbre_demo', 'timbre_dark_checks'));

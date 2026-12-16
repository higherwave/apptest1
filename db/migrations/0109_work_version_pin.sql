-- 0109_work_version_pin.sql
-- Harmonic Current work, slice 2: each version records the released Harmonic design system version it was built on (its pin), so Current
-- work can warn when a newer release is in draft, in approval or released; and an optional note on what the version changes.
-- New nullable columns only: the previous code ignores them. The pin is null when the workspace had no released version at upload.
alter table core.work_versions add column harmonic_version integer check (harmonic_version is null or harmonic_version >= 1);
alter table core.work_versions add column note text check (note is null or char_length(note) <= 500);

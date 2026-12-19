-- 0122_timbre_demo.sql
-- A workspace feature switch: whether Harmonic is shown, read-only, to the public demo visitor. Off unless an owner turns it on. A wider constraint the previous code ignores.
alter table core.workspace_features drop constraint if exists workspace_features_feature_check;
alter table core.workspace_features add constraint workspace_features_feature_check check (feature in ('pulse', 'pulse_demo', 'timbre', 'timbre_weekly', 'timbre_demo'));

-- 0127_measure_codes_and_on_target.sql
-- Measure data sources, slice 1 (file import): every launch measure gets a short permanent code (M-1041). An imported file names measures by it, and a warehouse view will
-- later. It is given once, kept through edits of the list, and never reused. The new "on target" status needs no change here: readings are JSON on the measure.
-- Backward compatible: a column with a default, which the previous code ignores (its re-inserted rows simply get a new code).
create sequence delivery.measure_code start with 1001;
alter table delivery.launch_measures add column code bigint not null default nextval('delivery.measure_code');
create unique index launch_measures_code on delivery.launch_measures (code);

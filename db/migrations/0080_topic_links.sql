-- 0080_topic_links.sql
-- The closed loop, Slice A: a project is linked to the Conversational Intelligence topics it is about, whether or not it was started from them. The links Pulse made when it started a project
-- keep their meaning (origin 'started_from', confirmed); the system adds 'inferred' ones as suggestions (by the words they share), and a person can confirm, remove or add one.
-- Backward compatible: new columns with defaults on a table the previous code reads (every old row reads as started from and confirmed).
alter table core.pulse_project_links add column origin text not null default 'started_from' check (origin in ('started_from', 'inferred', 'added'));
alter table core.pulse_project_links add column state text not null default 'confirmed' check (state in ('confirmed', 'suggested', 'removed'));
-- How well an inferred link matches, 0 to 1, and in words why (the words they share).
alter table core.pulse_project_links add column strength numeric(4, 3);
alter table core.pulse_project_links add column reason text;
alter table core.pulse_project_links add column decided_by uuid references core.users(id) on delete set null;
alter table core.pulse_project_links add column decided_at timestamptz;
-- An inferred link has no count of signals taken from the topic when it was made.
alter table core.pulse_project_links alter column signal_count set default 0;

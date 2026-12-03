-- 0075_pulse_digest_state.sql
-- The weekly Conversational Intelligence digest compares the topics now with how they stood at the last digest. This keeps a small snapshot per Monday,
-- { "<Monday date>": { signals, topics: { "<topic id>": { title, rank, signals, top } } } }, the last few weeks only. Titles and counts, nothing else.
-- Backward compatible: a new nullable column the previous code ignores.
alter table core.pulse_state add column digest_state jsonb;

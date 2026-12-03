-- 0074_pulse_alert_state.sql
-- Conversational Intelligence alerts fire when a topic ENTERS a state (top priorities, rising fast, large ARR, high-ranked with no research), not while it stays there.
-- This remembers, per workspace, which of those states each topic was in at the last check, as { "<topic id>": ["top", "rising"] }. Null until the first check, which
-- only records the starting point and sends nothing. Backward compatible: a new nullable column the previous code ignores.
alter table core.pulse_state add column alert_state jsonb;

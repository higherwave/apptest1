-- 0102_topic_verdict_solved.sql
-- The shared verdict, step 2 slice 4 (2026-12-14): "solved". A topic is solved when it is better, confirmed at the 90-day review, at least two of its sources say better,
-- at least one of them direct customer feedback (call notes, Slack, Salesforce), and no source says worse. The day's record keeps whether it was, so the topic page can say
-- since when, and the evidence stays after the topic leaves the focus list.
--
-- Backward compatible: a defaulted column the previous code ignores.
alter table core.topic_verdict_days add column solved boolean not null default false;

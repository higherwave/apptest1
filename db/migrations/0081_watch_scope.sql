-- 0081_watch_scope.sql
-- The closed loop, Slice C: a watch can follow only the signals that use the words of the release's requirements (a broad topic split over several projects), not the whole topic.
-- scope 'topic' is what every earlier watch did. Backward compatible: new columns with defaults.
alter table delivery.launch_watches add column scope text not null default 'topic' check (scope in ('topic', 'words'));
-- The words frozen at the go, when the scope is 'words': a signal counts when it uses at least two of them.
alter table delivery.launch_watches add column words jsonb not null default '[]'::jsonb;

-- 0125_monitor_signed_in.sql
-- Harmonic drift monitoring, slice 5: signed-in pages. Harmonic's own browser cannot (and should not) sign in to a team's product, so the team's own CI opens these pages with a
-- read-only test account and sends only what the page reader reads (colours, sizes, names; no words, no address, no credentials). Such a page has a name and a width, no address
-- Harmonic can open, and is only ever checked by a report from the repo that watches it.
--   kind         'public' (Harmonic opens it) or 'signed-in' (a repo reports it)
--   source_repo  the repo whose token reported it (signed-in only)
--   reported_at  when that repo last reported (signed-in only); a page that stops reporting shows as stale, never as clean
-- A signed-in page keeps a made-up key in `url` (ci:<repo>:<name>) so the unique (workspace, url, width) holds; the key is never shown or opened.
-- Backward compatible: added columns with defaults, which the previous code ignores.
alter table core.timbre_monitor_pages
  add column kind text not null default 'public' check (kind in ('public', 'signed-in')),
  add column source_repo text check (source_repo is null or char_length(source_repo) <= 201),
  add column reported_at timestamptz;

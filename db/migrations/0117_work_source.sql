-- Harmonic Current work, slice 9a (2026-12-16): a version can also hold the page's source (React and style files), kept apart from the built files and
-- never served: only owners and editors download it, and the handoff pull request is made from it. `source` lists the files (path, bytes, type);
-- `source_bytes` counts toward the workspace's storage allowance. Previous code compatible: both columns have defaults.
alter table core.work_versions add column source jsonb not null default '[]'::jsonb, add column source_bytes bigint not null default 0;

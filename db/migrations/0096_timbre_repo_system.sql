-- 0096_timbre_repo_system.sql
-- Harmonic step 3 (David's decision, 2026-12-11): a repo picks its design system when it is connected, so a workspace on Carbon can also check a repo
-- built on the shadcn starter. Null: the workspace's own system (its latest submitted import), as before.
--
-- Backward compatible: a new nullable column the previous code ignores.
alter table core.timbre_repo_tokens add column system text check (system is null or system in ('carbon', 'shadcn'));

-- Harmonic Current work, slice 8 (2026-12-16): a deleted design goes to the Trash like other content, and a workspace can have its own storage allowance.
-- Previous code compatible: the check is only widened and the column is nullable (null = the deployment's default allowance).
alter table core.trash drop constraint trash_kind_check;
alter table core.trash add constraint trash_kind_check check (kind in ('project', 'document', 'journey', 'design'));
alter table core.workspaces add column work_storage_mb integer check (work_storage_mb is null or work_storage_mb >= 0);

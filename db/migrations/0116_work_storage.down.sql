delete from core.trash where kind = 'design';
alter table core.trash drop constraint trash_kind_check;
alter table core.trash add constraint trash_kind_check check (kind in ('project', 'document', 'journey'));
alter table core.workspaces drop column work_storage_mb;

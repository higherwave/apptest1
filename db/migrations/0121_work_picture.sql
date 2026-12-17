-- 0121_work_picture.sql
-- A picture of each Current work version, taken by its check, for the list's thumbnails and the design's page. The picture itself is kept in
-- the file store under its own prefix (no link can name it); the row only says it is there, and its type.
alter table core.work_versions add column picture_type text check (picture_type is null or picture_type in ('image/jpeg', 'image/png'));

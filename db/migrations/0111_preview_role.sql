-- 0111_preview_role.sql
-- Harmonic Current work: the preview host (a separate Vercel project, preview-host/) reads the database for one thing only: which version a
-- link opens (versionForToken). It gets its own role, sf_preview, that can read just those columns of core.work_links, with a policy that
-- lets it see every workspace's links (a link holder is in no workspace; the token's hash is what names the row). Nothing else is granted:
-- not the files list, not designs, not people. The role is created without a login here; db/preview-role.mjs gives it one, run by a person,
-- so no password is ever in a migration or in the repo.
-- New role, grants and a policy only: the previous code ignores them.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'sf_preview') then create role sf_preview nologin; end if;
end $$;
grant usage on schema core to sf_preview;
grant select (token_hash, workspace_id, version_id, kind, revoked_at, expires_at) on core.work_links to sf_preview;
create policy preview_lookup on core.work_links for select to sf_preview using (true);

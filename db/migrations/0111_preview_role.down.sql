drop policy if exists preview_lookup on core.work_links;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'sf_preview') then
    revoke all on core.work_links from sf_preview;
    revoke usage on schema core from sf_preview;
    drop role sf_preview;
  end if;
end $$;

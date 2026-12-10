-- A prototype's story for its detail page (2026-12-10): why it is useful, the design principles it follows and ways to extend it.
-- Added with defaults, so the previous code (which neither reads nor writes them) runs unchanged during the deploy.
alter table core.timbre_prototypes
  add column why text check (why is null or length(why) <= 1000),
  add column principles text[] not null default '{}' check (cardinality(principles) <= 8),
  add column ways_to_extend text[] not null default '{}' check (cardinality(ways_to_extend) <= 8);

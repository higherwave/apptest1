-- 0120_mcp_publish.sql
-- The hosted connector can publish a design to Current work (David's decision, 2026-12-17). Only for a person who was told so when they allowed
-- it: a connection made before this can still read the design system and nothing more, until they connect again.
alter table core.mcp_codes add column can_publish boolean not null default false;
alter table core.mcp_tokens add column can_publish boolean not null default false;

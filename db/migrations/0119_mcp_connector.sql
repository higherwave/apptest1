-- 0119_mcp_connector.sql
-- Harmonic Current work, slice 12: the hosted MCP server for web and desktop Claude (David's decision, 2026-12-16: claude.ai only, not Claude Code).
-- Claude connects through OAuth with a client an owner makes in Harmonic (no open registration), one workspace per client:
--   core.mcp_clients  the credentials an owner made for a connector: the client id, and only a hash of its secret (shown once)
--   core.mcp_codes    a one-time authorization code, hashed, bound to the client, the redirect address and the PKCE challenge; lives five minutes
--   core.mcp_tokens   the access and refresh tokens a connection holds, hashed; each use is checked against the person's role now
-- New tables only; the previous code never reads them.
create table core.mcp_clients (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references core.workspaces(id) on delete cascade,
  client_id     text not null unique check (client_id ~ '^hmc_[A-Za-z0-9_-]{16,}$'),
  secret_hash   text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  hint          text not null,
  label         text check (label is null or char_length(label) <= 80),
  created_by    uuid references core.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz
);
create index mcp_clients_workspace_idx on core.mcp_clients (workspace_id, created_at desc);

create table core.mcp_codes (
  code_hash       text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  workspace_id    uuid not null references core.workspaces(id) on delete cascade,
  client_id       uuid not null references core.mcp_clients(id) on delete cascade,
  user_id         uuid not null references core.users(id) on delete cascade,
  redirect_uri    text not null,
  code_challenge  text not null,
  expires_at      timestamptz not null,
  used_at         timestamptz,
  created_at      timestamptz not null default now()
);

create table core.mcp_tokens (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references core.workspaces(id) on delete cascade,
  client_id           uuid not null references core.mcp_clients(id) on delete cascade,
  user_id             uuid not null references core.users(id) on delete cascade,
  access_hash         text not null unique check (access_hash ~ '^[0-9a-f]{64}$'),
  refresh_hash        text not null unique check (refresh_hash ~ '^[0-9a-f]{64}$'),
  access_expires_at   timestamptz not null,
  refresh_expires_at  timestamptz not null,
  revoked_at          timestamptz,
  created_at          timestamptz not null default now(),
  last_used_at        timestamptz
);
create index mcp_tokens_client_idx on core.mcp_tokens (client_id);

do $$
declare t text;
begin
  foreach t in array array['mcp_clients', 'mcp_codes', 'mcp_tokens'] loop
    execute format('alter table core.%I enable row level security', t);
    execute format('create policy workspace_isolation on core.%I using (workspace_id = core.current_workspace()) with check (workspace_id = core.current_workspace())', t);
    begin execute format('grant select, insert, update, delete on core.%I to sf_app', t); exception when undefined_object then null; end;
  end loop;
end $$;

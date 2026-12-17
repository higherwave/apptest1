// Harmonic Current work, slice 12: the hosted MCP server for web and desktop Claude (David's decision, 2026-12-16).
//
//   Who        Claude on the web and in the desktop app, through a custom connector. NOT Claude Code or Claude in an editor: those use the local
//              design-rules MCP server. The gate is sign-in: an authorization is accepted only for the redirect addresses claude.ai uses
//              (MCP_REDIRECT_URIS, default below), and Claude Code's is a localhost address. It keeps the audience to web designers; it is a
//              product choice, not a security boundary. Access control is the person's role, checked on every call.
//   How in     OAuth 2.1 with PKCE (S256 only) and a client an OWNER makes in Harmonic (no open registration, so no stranger can register one).
//              The connector's page shows the client id and, once, its secret; Claude is given both. A person signs in to Signal Flow as usual,
//              sees what Claude asks for and allows it; a code (hashed, five minutes, once) is exchanged for an access token (an hour) and a
//              refresh token (30 days, replaced each time it is used).
//   What       the read and validate tools the local server has (registerDesignTools), over the workspace's own released rule pack, and
//              publish_design (mcp-publish.ts, 2026-12-17): a design or a new version in Current work, as the person, for an owner or editor who
//              was told so when they allowed the connection. Never the hosted-registry write tool; no other design, person or data is reachable.
//   Secrets    only hashes are kept (client secret, codes, tokens); each is shown once. Revoking a client ends all its tokens at once.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'

export const MAX_CLIENTS = 5
export const CODE_MINUTES = 5
export const ACCESS_MINUTES = 60
export const REFRESH_DAYS = 30
export const SCOPE = 'design-system:read'
export const PUBLISH_SCOPE = 'current-work:publish'
const scopeOf = (canPublish: boolean) => (canPublish ? `${SCOPE} ${PUBLISH_SCOPE}` : SCOPE)
/** Where claude.ai sends a person back after they allow a connector. Claude Code's is a localhost address, so it is never on the list. */
export const DEFAULT_REDIRECTS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']

const hash = (v: string) => createHash('sha256').update(v).digest('hex')
const rand = (prefix: string, bytes = 32) => `${prefix}${randomBytes(bytes).toString('base64url')}`
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

export class McpRefused extends Error {
  constructor(message: string, readonly code: string, readonly status: 400 | 401 | 403 | 404 | 409 = 400) {
    super(message)
  }
}

export const allowedRedirects = (env: { MCP_REDIRECT_URIS?: string }) =>
  env.MCP_REDIRECT_URIS?.trim() ? env.MCP_REDIRECT_URIS.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_REDIRECTS

// ---- Clients (owners) ----------------------------------------------------------------------------------------------------------------------

export type McpClient = { id: string; clientId: string; hint: string; label: string | null; createdAt: string; lastUsedAt: string | null; connections: number }

export async function listClients(db: Queryable, ctx: RequestContext): Promise<McpClient[]> {
  const rows = (
    await db.query(
      `select c.id, c.client_id, c.hint, c.label, c.created_at,
              (select max(t.last_used_at) from core.mcp_tokens t where t.client_id = c.id) as last_used_at,
              (select count(distinct t.user_id)::int from core.mcp_tokens t where t.client_id = c.id and t.revoked_at is null and t.refresh_expires_at > now()) as connections
         from core.mcp_clients c where c.workspace_id = $1 and c.revoked_at is null order by c.created_at desc`,
      [ctx.workspaceId],
    )
  ).rows
  return rows.map((r) => ({ id: r.id, clientId: r.client_id, hint: r.hint, label: r.label ?? null, createdAt: iso(r.created_at)!, lastUsedAt: iso(r.last_used_at), connections: r.connections }))
}

const ownerOnly = (ctx: RequestContext) => {
  if (ctx.anonymous || ctx.external || ctx.role !== 'owner') throw new McpRefused('Only a workspace owner can do this.', 'owner_only', 403)
}

/** An owner makes the credentials a connector is set up with. The secret is in the answer and nowhere else. */
export async function createClient(db: Db, ctx: RequestContext, label: string | null): Promise<McpClient & { clientSecret: string }> {
  ownerOnly(ctx)
  const clientId = rand('hmc_', 18)
  const secret = rand('hms_', 32)
  const row = await db.transaction(async (tx) => {
    const n = (await tx.query('select count(*)::int as n from core.mcp_clients where workspace_id = $1 and revoked_at is null', [ctx.workspaceId])).rows[0].n as number
    if (n >= MAX_CLIENTS) throw new McpRefused(`A workspace can have up to ${MAX_CLIENTS} connectors. Revoke one that is no longer used.`, 'client_limit', 409)
    const r = (await tx.query('insert into core.mcp_clients (workspace_id, client_id, secret_hash, hint, label, created_by) values ($1, $2, $3, $4, $5, $6) returning id, created_at', [ctx.workspaceId, clientId, hash(secret), secret.slice(-4), label, ctx.userId])).rows[0]
    await audit(tx, ctx, 'core.mcp_clients', r.id, 'connector_created', { label })
    return r
  })
  return { id: row.id, clientId, hint: secret.slice(-4), label, createdAt: iso(row.created_at)!, lastUsedAt: null, connections: 0, clientSecret: secret }
}

/** Revoking a client ends every token it holds: each use looks the client up again. */
export async function revokeClient(db: Db, ctx: RequestContext, id: string): Promise<void> {
  ownerOnly(ctx)
  await db.transaction(async (tx) => {
    const r = (await tx.query('update core.mcp_clients set revoked_at = now() where workspace_id = $1 and id = $2 and revoked_at is null returning label', [ctx.workspaceId, id])).rows[0]
    if (!r) throw new McpRefused('Not found.', 'not_found', 404)
    await tx.query('update core.mcp_tokens set revoked_at = now() where client_id = $1 and revoked_at is null', [id])
    await audit(tx, ctx, 'core.mcp_clients', id, 'connector_revoked', { label: r.label ?? null })
  })
}

// ---- Authorization (a signed-in person allows Claude) --------------------------------------------------------------------------------------

export type AuthorizeRequest = { clientId: string; redirectUri: string; codeChallenge: string; codeChallengeMethod?: string; state?: string }

async function clientFor(db: Queryable, workspaceId: string, clientId: string) {
  const c = (await db.query('select id, label from core.mcp_clients where workspace_id = $1 and client_id = $2 and revoked_at is null', [workspaceId, clientId])).rows[0]
  if (!c) throw new McpRefused('This connector is not set up in this workspace, or it was revoked. Ask a workspace owner for new credentials.', 'unknown_client', 400)
  return c as { id: string; label: string | null }
}

function checkRedirect(uri: string, allowed: string[]) {
  if (!allowed.includes(uri)) {
    throw new McpRefused('This connection is only available from Claude on the web and in the desktop app. Claude Code and editors use the local design-rules server.', 'redirect_not_allowed', 400)
  }
}

/** What the consent page shows, once the client and redirect address are known to be allowed. */
export async function describeAuthorization(db: Queryable, ctx: RequestContext, clientId: string, redirectUri: string, allowed: string[]) {
  checkRedirect(redirectUri, allowed)
  const c = await clientFor(db, ctx.workspaceId, clientId)
  return { connector: c.label ?? 'Claude', workspace: ctx.workspaceName ?? 'this workspace', scope: SCOPE }
}

/** The person allowed it: a one-time code, bound to the client, the redirect address and the PKCE challenge. Returns where to send them. */
export async function authorize(db: Db, ctx: RequestContext, req: AuthorizeRequest, allowed: string[], decision: 'allow' | 'deny'): Promise<{ redirectTo: string }> {
  checkRedirect(req.redirectUri, allowed)
  const c = await clientFor(db, ctx.workspaceId, req.clientId)
  const to = new URL(req.redirectUri)
  if (req.state) to.searchParams.set('state', req.state)
  if (decision === 'deny') {
    to.searchParams.set('error', 'access_denied')
    return { redirectTo: to.toString() }
  }
  if (req.codeChallengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(req.codeChallenge)) throw new McpRefused('Claude must use PKCE with S256.', 'invalid_request', 400)
  const code = rand('hmk_', 32)
  await db.transaction(async (tx) => {
    await tx.query(`insert into core.mcp_codes (code_hash, workspace_id, client_id, user_id, redirect_uri, code_challenge, expires_at, can_publish) values ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7), true)`, [hash(code), ctx.workspaceId, c.id, ctx.userId, req.redirectUri, req.codeChallenge, CODE_MINUTES])
    await audit(tx, ctx, 'core.mcp_clients', c.id, 'connector_allowed', { label: c.label ?? null })
  })
  to.searchParams.set('code', code)
  return { redirectTo: to.toString() }
}

// ---- Tokens (called by Claude's servers; no person, no workspace until the code or client says which) -------------------------------------------

export type TokenAnswer = { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }
export type TokenRequest = { grantType: string; clientId?: string; clientSecret?: string; code?: string; redirectUri?: string; codeVerifier?: string; refreshToken?: string }

const bad = (message: string, code = 'invalid_grant') => new McpRefused(message, code, 400)

/** Exchanges a code or a refresh token. `platform` is the owner role: the caller is in no workspace, the credentials name it. */
export async function exchange(platform: Db, req: TokenRequest, allowed: string[]): Promise<TokenAnswer> {
  if (!req.clientId || !req.clientSecret) throw new McpRefused('Client credentials are needed.', 'invalid_client', 401)
  const client = (await platform.query('select id, workspace_id, secret_hash from core.mcp_clients where client_id = $1 and revoked_at is null', [req.clientId])).rows[0]
  if (!client || !same(hash(req.clientSecret), client.secret_hash)) throw new McpRefused('The client credentials are not valid.', 'invalid_client', 401)
  const access = rand('hma_', 32)
  const refresh = rand('hmr_', 32)
  let canPublish = false
  const issue = async (tx: Queryable, userId: string, publish: boolean) => {
    canPublish = publish
    await tx.query(
      `insert into core.mcp_tokens (workspace_id, client_id, user_id, access_hash, refresh_hash, access_expires_at, refresh_expires_at, can_publish)
       values ($1, $2, $3, $4, $5, now() + make_interval(mins => $6), now() + make_interval(days => $7), $8)`,
      [client.workspace_id, client.id, userId, hash(access), hash(refresh), ACCESS_MINUTES, REFRESH_DAYS, publish],
    )
  }
  await platform.transaction(async (tx) => {
    if (req.grantType === 'authorization_code') {
      if (!req.code || !req.codeVerifier || !req.redirectUri) throw bad('A code, its redirect address and the verifier are needed.', 'invalid_request')
      // Marking it used and reading it is one statement, so two exchanges of the same code cannot both succeed.
      const c = (await tx.query('update core.mcp_codes set used_at = now() where code_hash = $1 and used_at is null and expires_at > now() returning client_id, user_id, redirect_uri, code_challenge, can_publish', [hash(req.code)])).rows[0]
      if (!c || c.client_id !== client.id || c.redirect_uri !== req.redirectUri || !allowed.includes(c.redirect_uri)) throw bad('That code is not valid, or was already used.')
      const challenge = createHash('sha256').update(req.codeVerifier).digest('base64url')
      if (!same(challenge, c.code_challenge)) throw bad('The verifier does not match.')
      await issue(tx, c.user_id, !!c.can_publish)
    } else if (req.grantType === 'refresh_token') {
      if (!req.refreshToken) throw bad('A refresh token is needed.', 'invalid_request')
      // The old pair stops working as the new one starts.
      const t = (await tx.query('update core.mcp_tokens set revoked_at = now() where refresh_hash = $1 and client_id = $2 and revoked_at is null and refresh_expires_at > now() returning user_id, can_publish', [hash(req.refreshToken), client.id])).rows[0]
      if (!t) throw bad('That refresh token is not valid.')
      await issue(tx, t.user_id, !!t.can_publish)
    } else {
      throw new McpRefused('Only authorization_code and refresh_token are supported.', 'unsupported_grant_type', 400)
    }
  })
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MINUTES * 60, refresh_token: refresh, scope: scopeOf(canPublish) }
}

export type McpHolder = { tokenId: string; workspaceId: string; userId: string; clientId: string; canPublish: boolean }

/** Who an access token belongs to now: not expired, not revoked, and its client not revoked. Whether the person may still read is the caller's next check. */
export async function holderOf(platform: Queryable, header: string | undefined): Promise<McpHolder | null> {
  const token = header?.match(/^Bearer\s+(hma_\S+)$/i)?.[1]
  if (!token || token.length > 200) return null
  const r = (
    await platform.query(
      `select t.id::text as id, t.workspace_id::text as workspace_id, t.user_id::text as user_id, c.client_id, t.can_publish
         from core.mcp_tokens t join core.mcp_clients c on c.id = t.client_id
        where t.access_hash = $1 and t.revoked_at is null and t.access_expires_at > now() and c.revoked_at is null`,
      [hash(token)],
    )
  ).rows[0]
  return r ? { tokenId: r.id, workspaceId: r.workspace_id, userId: r.user_id, clientId: r.client_id, canPublish: !!r.can_publish } : null
}
export const touchToken = (db: Queryable, h: McpHolder) => db.query('update core.mcp_tokens set last_used_at = now() where id::text = $1', [h.tokenId])
export const isMcpToken = (header: string | undefined) => !!header?.match(/^Bearer\s+hma_/i)

// ---- Discovery -------------------------------------------------------------------------------------------------------------------------------

export const resourcePath = '/api/v1/mcp'
export const protectedResourceMetadata = (base: string) => ({ resource: `${base}${resourcePath}`, authorization_servers: [base], bearer_methods_supported: ['header'], scopes_supported: [SCOPE, PUBLISH_SCOPE], resource_name: 'Harmonic design system' })
export const authorizationServerMetadata = (base: string) => ({
  issuer: base,
  authorization_endpoint: `${base}/connect/authorize`,
  token_endpoint: `${base}/api/v1/mcp/token`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
  scopes_supported: [SCOPE, PUBLISH_SCOPE],
})

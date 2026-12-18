// Harmonic Current work, slice 4: validation before review (David's decisions, 2026-12-16).
//
//   Publish tokens  a person's own token, made in Harmonic, for the design-rules publish command run by Claude Code. With it, that person may
//                   upload versions and check them, and nothing else; the version carries their name. It works only while they may edit in
//                   Harmonic (checked on every use) and until they revoke it. Only a hash is kept, like links.
//   Data scan       current-work-scan.ts (run on every upload).
//   Rendered check  the same check prototypes get (our browser opens the version through a fresh expiring link and the core rules score it),
//                   held to the design system version the version is pinned to. The result is kept on the version; no picture is kept.
//   Review gate     reviewConcern and updateDesign in current-work.ts.
import { pictureKey, type FileStore } from './current-work-store.js'
import { createHash, randomBytes } from 'node:crypto'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { CORE_RULES, evaluate, type Finding } from './timbre-rules.js'
import { palette, ruleShape, teamFlags, type CheckService } from './timbre.js'
import { createLink, CurrentWorkNotFound, CurrentWorkRefused } from './current-work.js'

export const PUBLISH_PREFIX = 'hcw_'
export const MAX_PUBLISH_TOKENS = 5
const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

// ---- Publish tokens ----------------------------------------------------------------------------------------------------------------------

export type PublishToken = { id: string; hint: string; label: string | null; createdAt: string; lastUsedAt: string | null }

/** The caller's own tokens that still work. */
export async function listPublishTokens(db: Queryable, ctx: RequestContext): Promise<PublishToken[]> {
  const rows = (
    await db.query('select id, hint, label, created_at, last_used_at from core.work_publish_tokens where workspace_id = $1 and user_id = $2 and revoked_at is null order by created_at desc', [ctx.workspaceId, ctx.userId])
  ).rows
  return rows.map((r) => ({ id: r.id, hint: r.hint, label: r.label ?? null, createdAt: iso(r.created_at)!, lastUsedAt: iso(r.last_used_at) }))
}

/** Makes a token for the caller. The token is in the answer and nowhere else. */
export async function createPublishToken(db: Db, ctx: RequestContext, label: string | null): Promise<PublishToken & { token: string }> {
  const token = `${PUBLISH_PREFIX}${randomBytes(32).toString('base64url')}`
  const hint = token.slice(-4)
  const row = await db.transaction(async (tx) => {
    const n = (await tx.query('select count(*)::int as n from core.work_publish_tokens where workspace_id = $1 and user_id = $2 and revoked_at is null', [ctx.workspaceId, ctx.userId])).rows[0].n as number
    if (n >= MAX_PUBLISH_TOKENS) throw new CurrentWorkRefused(`You can have up to ${MAX_PUBLISH_TOKENS} publish tokens. Revoke one you no longer use.`, 'token_limit')
    const r = (
      await tx.query('insert into core.work_publish_tokens (workspace_id, user_id, token_hash, hint, label) values ($1, $2, $3, $4, $5) returning id, created_at', [ctx.workspaceId, ctx.userId, hash(token), hint, label])
    ).rows[0]
    // A new way into the workspace: audited, without the token.
    await audit(tx, ctx, 'core.work_publish_tokens', r.id, 'token_created', { hint, label })
    return r
  })
  return { id: row.id, hint, label, createdAt: iso(row.created_at)!, lastUsedAt: null, token }
}

/** Revokes one of the caller's own tokens. */
export async function revokePublishToken(db: Db, ctx: RequestContext, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query('update core.work_publish_tokens set revoked_at = now() where workspace_id = $1 and user_id = $2 and id = $3 and revoked_at is null returning hint', [ctx.workspaceId, ctx.userId, id])
    if (!r.rows[0]) throw new CurrentWorkNotFound()
    await audit(tx, ctx, 'core.work_publish_tokens', id, 'token_revoked', { hint: r.rows[0].hint })
  })
}

export type PublishHolder = { tokenId: string; workspaceId: string; userId: string }

/**
 * Who a publish token belongs to. Read with the platform handle (the caller is in no workspace until the token says which), like repo tokens;
 * whether that person may still edit is the caller's next check, through their ordinary request context.
 */
export async function publishHolder(platform: Queryable, header: string | undefined): Promise<PublishHolder | null> {
  const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!token?.startsWith(PUBLISH_PREFIX) || token.length > 200) return null
  const row = (await platform.query('select id::text, workspace_id::text, user_id::text from core.work_publish_tokens where token_hash = $1 and revoked_at is null', [hash(token)])).rows[0]
  return row ? { tokenId: row.id, workspaceId: row.workspace_id, userId: row.user_id } : null
}
export const isPublishToken = (header: string | undefined) => !!header?.match(new RegExp(`^Bearer\\s+${PUBLISH_PREFIX}`, 'i'))
export const touchPublishToken = (db: Queryable, holder: PublishHolder) => db.query('update core.work_publish_tokens set last_used_at = now() where id::text = $1', [holder.tokenId])

// ---- Rendered check ------------------------------------------------------------------------------------------------------------------------

export type VersionCheck = { score: number; errors: number; warnings: number; findings: Finding[]; checkedAt: string; checkedBy: string | null; designSystemVersion: number | null }

/**
 * Opens a version through a fresh expiring link, in the same browser seam prototypes are checked in, and keeps the result on the version.
 * Held to the colors and type of the design system version it is pinned to (the latest released one when it has no pin). The browser runs
 * before any transaction opens.
 */
export async function checkVersion(db: Db, ctx: RequestContext, versionId: string, service: CheckService, previewUrl: string, store: FileStore): Promise<VersionCheck> {
  const v = (await db.query('select design_id, number, harmonic_version from core.work_versions where workspace_id = $1 and id = $2', [ctx.workspaceId, versionId])).rows[0]
  if (!v) throw new CurrentWorkNotFound()
  const link = await createLink(db, ctx, versionId, 'expiring', previewUrl)
  const pal = await palette(db, ctx, v.harmonic_version ?? undefined)
  const custom = (await db.query('select * from core.timbre_rules where workspace_id = $1 and enabled order by created_at', [ctx.workspaceId])).rows
  const { snapshot, image } = await service(link.url)
  // The same visit keeps the version's picture. A store that fails leaves the version without one; the check itself still counts.
  try {
    await store.put(pictureKey(ctx.workspaceId, versionId), new Uint8Array(image.data), image.type)
    await db.query('update core.work_versions set picture_type = $3 where workspace_id = $1 and id = $2', [ctx.workspaceId, versionId, image.type])
  } catch (err) {
    console.error('version picture not kept', err instanceof Error ? err.name : 'error')
  }
  const evaluated = evaluate(snapshot, pal.colors, pal.fontFamily, { custom: custom.map(ruleShape), product: null, flags: await teamFlags(db, ctx.workspaceId) })
  // Each finding names its rule in words, so the publish command can print it without the rule list.
  const result = { ...evaluated, findings: evaluated.findings.map((f) => ({ ...f, title: f.title ?? CORE_RULES.find((r) => r.id === f.rule)?.title })) }
  const at = await db.transaction(async (tx) => {
    const r = (
      await tx.query(
        `update core.work_versions set check_score = $3, check_errors = $4, check_warnings = $5, check_findings = $6::jsonb, checked_at = now(), checked_by = $7
          where workspace_id = $1 and id = $2 returning checked_at`,
        [ctx.workspaceId, versionId, result.score, result.errors, result.warnings, JSON.stringify(result.findings), ctx.userId],
      )
    ).rows[0]
    await audit(tx, ctx, 'core.work_designs', v.design_id, 'checked', { version: v.number, score: result.score, errors: result.errors, warnings: result.warnings })
    return r.checked_at
  })
  return { score: result.score, errors: result.errors, warnings: result.warnings, findings: result.findings, checkedAt: iso(at)!, checkedBy: ctx.displayName ?? null, designSystemVersion: pal.version }
}

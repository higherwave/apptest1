// Harmonic step 3, task 5 (David's decisions, 2026-12-11): a team's repo and Harmonic. An owner makes a repo token for one repo; with it, the repo may
// only (1) download its rule pack, to commit (the rules reach a repo as a committed copy, never fetched on every run), and (2) send the results of the
// design-rules check from its CI. Results only: rule ids, file paths, line numbers, modes and counts. The schema below takes exactly the fields the
// command's --json output has, so a message or a line of code cannot be sent even by mistake.
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { makeManifest, type PackManifest } from '@higherwave/design-rules/pack'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { BASE_PACKS, type BasePack } from './generated/base-packs.js'
import { ruleTitle, profileModes, DEFAULT_RULE_MODE } from './timbre-rule-modes.js'
import { TimbreNotFound, TimbreRefused } from './timbre.js'

export const TOKEN_PREFIX = 'hrm_'
const hash = (token: string) => createHash('sha256').update(token).digest('hex')
/** A repo as GitHub names it, owner/name. */
export const REPO_NAME = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/

export type RepoSystem = 'carbon' | 'shadcn'
export const REPO_SYSTEMS: RepoSystem[] = ['carbon', 'shadcn']
export type RepoToken = { id: string; repo: string; system: RepoSystem | null; hint: string; createdAt: string; createdBy: string | null; lastUsedAt: string | null; revokedAt: string | null }

const tokenOf = (r: any): RepoToken => ({
  id: r.id, repo: r.repo, system: r.system ?? null, hint: r.hint, createdAt: new Date(r.created_at).toISOString(), createdBy: r.display_name ?? null,
  lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null, revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
})

const audit = (tx: Queryable, ctx: RequestContext, verb: string, id: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_repo_tokens', entity_id: id, verb, after }])

/** A revoked token stays on the page this long (unless an owner removes it sooner); the row is purged at 12 months (server/retention.ts). */
export const REVOKED_LISTED_DAYS = 30

export async function listRepoTokens(db: Queryable, ctx: RequestContext): Promise<RepoToken[]> {
  const rows = (
    await db.query(
      `select t.id::text, t.repo, t.system, t.hint, t.created_at, t.last_used_at, t.revoked_at, u.display_name
         from core.timbre_repo_tokens t left join core.users u on u.id = t.created_by
        where t.workspace_id = $1
          and (t.revoked_at is null or (t.hidden_at is null and t.revoked_at > now() - interval '${REVOKED_LISTED_DAYS} days'))
        order by t.revoked_at is not null, t.created_at desc`,
      [ctx.workspaceId],
    )
  ).rows
  return rows.map(tokenOf)
}

/** An owner makes a token for one repo. The token is answered once, here, and only its hash is kept. Making one is audited: it lets a repo in. */
export async function createRepoToken(db: Db, ctx: RequestContext, repo: string, system: RepoSystem | null = null): Promise<RepoToken & { token: string }> {
  const name = repo.trim()
  if (!REPO_NAME.test(name)) throw new TimbreRefused('Name the repo as owner/name, the way GitHub shows it.', 'invalid_value', 'repo')
  const token = `${TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`
  return db.transaction(async (tx) => {
    const row = (
      await tx.query(
        `insert into core.timbre_repo_tokens (workspace_id, repo, system, token_hash, hint, created_by) values ($1, $2, $3, $4, $5, $6)
         returning id::text, repo, system, hint, created_at, last_used_at, revoked_at`,
        [ctx.workspaceId, name, system, hash(token), token.slice(-4), ctx.userId],
      )
    ).rows[0]
    await audit(tx, ctx, 'created', row.id, { repo: name, system, hint: row.hint })
    return { ...tokenOf({ ...row, display_name: ctx.displayName ?? null }), token }
  })
}

/** Revoking is at once and for good; the repo's past runs stay. Audited. */
export async function revokeRepoToken(db: Db, ctx: RequestContext, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = (await tx.query(`update core.timbre_repo_tokens set revoked_at = now() where workspace_id = $1 and id::text = $2 and revoked_at is null returning repo, hint`, [ctx.workspaceId, id])).rows[0]
    if (!row) throw new TimbreNotFound()
    await audit(tx, ctx, 'revoked', id, { repo: row.repo, hint: row.hint })
  })
}

/** An owner takes a revoked token off the page at once. The row stays (and its audit entry) until the 12-month clean-up; an active token cannot be removed, only revoked. */
export async function removeRevokedRepoToken(db: Db, ctx: RequestContext, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = (await tx.query(`update core.timbre_repo_tokens set hidden_at = now() where workspace_id = $1 and id::text = $2 and revoked_at is not null and hidden_at is null returning repo, hint`, [ctx.workspaceId, id])).rows[0]
    if (!row) throw new TimbreNotFound()
    await audit(tx, ctx, 'removed from list', id, { repo: row.repo, hint: row.hint })
  })
}

export type TokenHolder = { tokenId: string; workspaceId: string; repo: string; system: RepoSystem | null }

/**
 * The repo a token belongs to, or null. Runs on the platform's handle (the caller has no workspace until the token names one): it reads only the
 * token's own row, by the hash of what was sent.
 */
export async function holderOf(platform: Queryable, header: string | undefined): Promise<TokenHolder | null> {
  const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!token?.startsWith(TOKEN_PREFIX) || token.length > 200) return null
  const row = (await platform.query(`select id::text, workspace_id::text, repo, system from core.timbre_repo_tokens where token_hash = $1 and revoked_at is null`, [hash(token)])).rows[0]
  return row ? { tokenId: row.id, workspaceId: row.workspace_id, repo: row.repo, system: row.system ?? null } : null
}

export const touchToken = (db: Queryable, holder: TokenHolder) => db.query(`update core.timbre_repo_tokens set last_used_at = now() where id::text = $1`, [holder.tokenId])

/**
 * Which base pack a repo uses: the system it was connected with (decided 2026-12-11: a repo picks its system), else the workspace's, the system of its
 * latest submitted import, Carbon when nothing was imported. Null: no pack for it yet.
 */
async function basePackFor(db: Queryable, workspaceId: string, chosen: RepoSystem | null): Promise<{ system: string; pack: BasePack } | null> {
  if (chosen) return { system: chosen, pack: BASE_PACKS[chosen] }
  const system = ((await db.query(`select system from core.timbre_imports where workspace_id = $1 and submitted_at is not null order by submitted_at desc limit 1`, [workspaceId])).rows[0]?.system as string | null | undefined) ?? 'carbon'
  return system === 'carbon' || system === 'shadcn' ? { system, pack: BASE_PACKS[system] } : null
}

/**
 * The rule pack a repo downloads: its system's pinned pack, with the modes set in Harmonic written into the profile (every rule named, and warn for any
 * rule a later checker adds), and a manifest for exactly these files, so the checker verifies it like any other pack. The version names the
 * workspace's latest released design system version.
 */
export async function packForRepo(db: Queryable, workspaceId: string, chosen: RepoSystem | null = null): Promise<{ manifest: PackManifest; files: Record<string, string> }> {
  const base = await basePackFor(db, workspaceId, chosen)
  if (!base) throw new TimbreRefused('Harmonic has no rule pack for this design system yet.', 'no_pack')
  const profile = JSON.parse(base.pack.files['profile.json'])
  const files = { ...base.pack.files, 'profile.json': JSON.stringify({ ...profile, rules: await profileModes(db, workspaceId), defaultMode: DEFAULT_RULE_MODE }, null, 2) + '\n' }
  const released = (await db.query(`select max(number) as n from core.timbre_versions where workspace_id = $1`, [workspaceId])).rows[0]?.n
  const version = released === null || released === undefined ? 'harmonic-unreleased' : `harmonic-v${Number(released)}`
  return { manifest: makeManifest(files, { name: base.pack.name, version, source: { repo: null, commit: null } }), files }
}

const MAX_FINDINGS = 2000
const ruleId = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80)
const path = z.string().min(1).max(400).refine((p) => !p.startsWith('/') && !p.split('/').includes('..'), 'A file path is relative to the repo.')
// Exactly the --json output of `design-rules check` (packages/cli), plus where it ran. strict(): a field it does not have is refused.
export const ciResultsSchema = z
  .object({
    run: z.object({
      branch: z.string().max(250).nullish(),
      commit: z.string().regex(/^[0-9a-f]{7,64}$/).nullish(),
      pullRequest: z.number().int().positive().nullish(),
    }).strict(),
    results: z.object({
      pack: z.object({ name: z.string().max(200), version: z.string().max(100), id: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
      files: z.number().int().min(0),
      passed: z.number().int().min(0),
      failed: z.number().int().min(0),
      warned: z.number().int().min(0),
      byRule: z.record(ruleId, z.number().int().min(0)),
      modes: z.record(ruleId, z.enum(['warn', 'enforce'])),
      findings: z.array(z.object({ rule: ruleId, mode: z.enum(['warn', 'enforce']), file: path, lines: z.array(z.number().int().positive()).max(500), count: z.number().int().min(0) }).strict()).max(20000),
    }).strict(),
  })
  .strict()

export type CiRun = { id: string; repo: string; branch: string | null; commit: string | null; pullRequest: number | null; packId: string | null; pass: boolean; files: number; enforced: number; warned: number; receivedAt: string }

/** Keeps one run a repo sent. Pass is the command's own verdict: no file failed on an enforced rule. */
export async function recordRun(db: Queryable, holder: TokenHolder, body: z.output<typeof ciResultsSchema>): Promise<CiRun> {
  const { run, results } = body
  const findings = results.findings.slice(0, MAX_FINDINGS)
  const enforced = results.findings.filter((f) => f.mode === 'enforce').length
  const row = (
    await db.query(
      `insert into core.timbre_ci_runs (workspace_id, token_id, repo, branch, commit_sha, pull_request, pack_id, pass, files, enforced, warned, findings, truncated)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13) returning id::text, received_at`,
      [holder.workspaceId, holder.tokenId, holder.repo, run.branch ?? null, run.commit ?? null, run.pullRequest ?? null, results.pack.id, results.failed === 0, results.files, enforced, results.findings.length - enforced, JSON.stringify(findings), findings.length < results.findings.length],
    )
  ).rows[0]
  return {
    id: row.id, repo: holder.repo, branch: run.branch ?? null, commit: run.commit ?? null, pullRequest: run.pullRequest ?? null, packId: results.pack.id,
    pass: results.failed === 0, files: results.files, enforced, warned: results.findings.length - enforced, receivedAt: new Date(row.received_at).toISOString(),
  }
}

/** How many runs this token sent in the last minute: a ceiling, so a looping workflow cannot fill the table. */
export const recentRuns = async (db: Queryable, holder: TokenHolder) =>
  Number((await db.query(`select count(*)::int as n from core.timbre_ci_runs where token_id::text = $1 and received_at > now() - interval '1 minute'`, [holder.tokenId])).rows[0].n)

const runOf = (r: any): CiRun => ({
  id: r.id, repo: r.repo, branch: r.branch ?? null, commit: r.commit_sha ?? null, pullRequest: r.pull_request ?? null, packId: r.pack_id ?? null,
  pass: r.pass, files: r.files, enforced: r.enforced, warned: r.warned, receivedAt: new Date(r.received_at).toISOString(),
})
const RUN_COLUMNS = `id::text, repo, branch, commit_sha, pull_request, pack_id, pass, files, enforced, warned, received_at`

/** The latest runs the workspace's repos sent, newest first (the Checks tab, task 6). */
export async function listRuns(db: Queryable, ctx: RequestContext, limit = 50): Promise<CiRun[]> {
  return (await db.query(`select ${RUN_COLUMNS} from core.timbre_ci_runs where workspace_id = $1 order by received_at desc limit $2`, [ctx.workspaceId, limit])).rows.map(runOf)
}

export type RunFindings = { rule: string; title: string; mode: 'warn' | 'enforce'; count: number; files: { file: string; lines: number[]; count: number }[] }

/** One run with its findings by rule: enforced rules first, then by how many. File paths and line numbers only, as the repo sent them. */
export async function getRun(db: Queryable, ctx: RequestContext, id: string): Promise<CiRun & { rules: RunFindings[]; truncated: boolean }> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new TimbreNotFound()
  const row = (await db.query(`select ${RUN_COLUMNS}, findings, truncated from core.timbre_ci_runs where workspace_id = $1 and id::text = $2`, [ctx.workspaceId, id])).rows[0]
  if (!row) throw new TimbreNotFound()
  const by = new Map<string, RunFindings>()
  for (const f of row.findings as { rule: string; mode: 'warn' | 'enforce'; file: string; lines: number[]; count: number }[]) {
    const r = by.get(f.rule) ?? { rule: f.rule, title: ruleTitle(f.rule), mode: f.mode, count: 0, files: [] }
    r.count += f.count
    r.files.push({ file: f.file, lines: f.lines, count: f.count })
    by.set(f.rule, r)
  }
  const rules = [...by.values()].sort((a, b) => (a.mode === b.mode ? b.count - a.count || a.title.localeCompare(b.title) : a.mode === 'enforce' ? -1 : 1))
  return { ...runOf(row), rules, truncated: !!row.truncated }
}

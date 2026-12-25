// Harmonic drift monitoring, slice 1: live pages a team watches, checked by hand. A check is the same rendered check a prototype gets (our browser, the core rules, the owner's
// rules, the latest released palette). A page keeps its newest findings in full; every check also adds a row of totals, which the history and trend (slice 3) read.
// Who may do what is timbreAccess, asked by the routes.
import { createHash } from 'node:crypto'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { CaptureError } from './capture.js'
import { insertMany } from './sql.js'
import { evaluate, RULE_PACK, type CheckResult, type Extra, type Finding, type Snapshot } from './timbre-rules.js'
import { createLink } from './current-work.js'
import { monitorRules, palette, reevaluatePages, TimbreNotFound, TimbreRefused, type CheckService } from './timbre.js'

export const MONITOR_WIDTHS = [1280, 1024] as const
export const MAX_MONITORED = 200
export type MonitorPage = {
  id: string; name: string; url: string; width: number
  /** A Current work design this page follows (slice 6): its newest final version is checked; the url is the design's page in the app. Null for a live page. */
  workDesignId: string | null
  score: number | null; errors: number | null; warnings: number | null
  checkedAt: string | null; checkedByName: string | null
  /** Why the last attempt could not open the page; null once a check has got through since. */
  lastError: string | null; lastErrorAt: string | null
  /** Why the score is lower than the check before: the page slipped (same rules), or what it is checked against changed. Null when it is not lower. */
  change: 'slipped' | 'rules' | null
  previousScore: number | null
  /** 'public': Harmonic opens it. 'signed-in': a repo's own CI opens it and reports what it read; url is '' and Run check does not apply. */
  kind: 'public' | 'signed-in'
  /** Signed-in only: the repo that reports it, when it last did, and whether that was too long ago (a page that stops reporting is stale, never clean). */
  sourceRepo: string | null
  reportedAt: string | null
  stale: boolean
  /** 'dark': the same page drawn with the dark colour scheme (OS setting and a dark class), checked against the dark theme. Exists only while the team has dark checks on. */
  scheme: 'light' | 'dark'
}
/** One check's totals, as the history keeps them. */
export type MonitorCheckTotals = { checkedAt: string; score: number; errors: number; warnings: number; ignored: number; dsVersion: number | null; rulesChanged: boolean }
/** The whole list at one moment: the findings open across the checked pages, and how many of them had no errors. */
export type MonitorTrendPoint = { at: string; pages: number; findings: number; cleanPages: number }
const HISTORY_SHOWN = 50
const TREND_SHOWN = 30
const ROUND_MS = 60 * 60 * 1000

type Against = { rule_pack: string; ds_version: number | null; basis: string | null }
/** Whether two checks were held to the same rules. An earlier check without a fingerprint is compared on the pack and version alone. */
const sameRules = (a: Against, b: Against) => a.rule_pack === b.rule_pack && a.ds_version === b.ds_version && (a.basis === null || b.basis === null || a.basis === b.basis)
const fingerprint = (custom: unknown[], flags: Record<string, string> = {}) => createHash('sha1').update(JSON.stringify([(custom as { template: string; params: unknown; severity: string }[]).map((r) => [r.template, r.params, r.severity]), Object.entries(flags).sort()])).digest('hex').slice(0, 16)

export type MonitorPageDetail = MonitorPage & {
  findings: Finding[]; truncated: boolean; dsVersion: number | null
  history: MonitorCheckTotals[]
}

/** A report older than this makes a signed-in page stale: the weekly run reports it as not checked. */
export const STALE_DAYS = 8
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const shape = (r: Record<string, any>): MonitorPage => {
  const lower = r.score !== null && r.prev_score !== null && r.prev_score !== undefined && r.score < r.prev_score
  return {
    id: r.id, name: r.name, url: r.kind === 'signed-in' ? '' : r.url, width: r.width, workDesignId: r.work_design_id ?? null, score: r.score ?? null, errors: r.errors ?? null, warnings: r.warnings ?? null,
    checkedAt: iso(r.checked_at), checkedByName: r.display_name ?? r.email ?? null, lastError: r.last_error ?? null, lastErrorAt: iso(r.last_error_at),
    change: !lower ? null : sameRules({ rule_pack: r.now_pack, ds_version: r.now_ds, basis: r.now_basis }, { rule_pack: r.prev_pack, ds_version: r.prev_ds, basis: r.prev_basis }) ? 'slipped' : 'rules',
    previousScore: r.prev_score ?? null,
    kind: r.kind === 'signed-in' ? 'signed-in' : 'public', sourceRepo: r.source_repo ?? null, reportedAt: iso(r.reported_at),
    scheme: r.scheme === 'dark' ? 'dark' : 'light',
    stale: r.kind === 'signed-in' && (!r.reported_at || Date.now() - new Date(r.reported_at).getTime() > STALE_DAYS * 86_400_000),
  }
}
// The page with the totals of its newest check and of the one before, which say whether it slipped.
const nth = (n: number) => `select score, rule_pack, ds_version, basis from core.timbre_monitor_checks k where k.page_id = p.id order by k.checked_at desc, k.id limit 1 offset ${n}`
const SELECT = `select p.*, u.display_name, u.email, c.rule_pack as now_pack, c.ds_version as now_ds, c.basis as now_basis, b.score as prev_score, b.rule_pack as prev_pack, b.ds_version as prev_ds, b.basis as prev_basis
  from core.timbre_monitor_pages p left join core.users u on u.id = p.checked_by left join lateral (${nth(0)}) c on true left join lateral (${nth(1)}) b on true`
const audit = (tx: Queryable, ctx: RequestContext, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_monitor_pages', entity_id: id, verb, after }])

/** The watched pages, worst first; pages never checked come last. */
export async function listMonitorPages(db: Queryable, ctx: RequestContext): Promise<MonitorPage[]> {
  const rows = (await db.query(`${SELECT} where p.workspace_id = $1 order by p.score asc nulls last, p.errors desc nulls last, lower(p.name), p.id`, [ctx.workspaceId])).rows
  return rows.map(shape)
}

export async function getMonitorPage(db: Queryable, ctx: RequestContext, id: string): Promise<MonitorPage> {
  const r = (await db.query(`${SELECT} where p.workspace_id = $1 and p.id = $2`, [ctx.workspaceId, id])).rows[0]
  if (!r) throw new TimbreNotFound()
  return shape(r)
}

/** How the whole list has moved: one point for each round of checks (checks less than an hour apart), from each page's newest totals at that moment. Removed pages drop out with their history. */
export async function monitorTrend(db: Queryable, ctx: RequestContext): Promise<MonitorTrendPoint[]> {
  const rows = (await db.query('select page_id, errors, warnings, checked_at, scheduled_week::text as week from core.timbre_monitor_checks where workspace_id = $1 order by checked_at, id', [ctx.workspaceId])).rows
  const latest = new Map<string, { errors: number; warnings: number }>()
  const points: MonitorTrendPoint[] = []
  for (const [i, r] of rows.entries()) {
    latest.set(r.page_id, { errors: r.errors, warnings: r.warnings })
    const next = rows[i + 1]
    // One weekly run is one round, however many hourly calls it took.
    if (next && (new Date(next.checked_at).getTime() - new Date(r.checked_at).getTime() < ROUND_MS || (r.week && next.week === r.week))) continue
    const all = [...latest.values()]
    points.push({ at: iso(r.checked_at)!, pages: all.length, findings: all.reduce((n, p) => n + p.errors + p.warnings, 0), cleanPages: all.filter((p) => !p.errors).length })
  }
  return points.slice(-TREND_SHOWN)
}

/** A page's checks, oldest first, each marked when it was held to other rules than the one before. */
async function monitorHistory(db: Queryable, ctx: RequestContext, id: string): Promise<MonitorCheckTotals[]> {
  const rows = (
    await db.query('select score, errors, warnings, ignored, rule_pack, ds_version, basis, checked_at from core.timbre_monitor_checks where workspace_id = $1 and page_id = $2 order by checked_at desc, id limit $3', [ctx.workspaceId, id, HISTORY_SHOWN])
  ).rows.reverse()
  return rows.map((r, i) => ({
    checkedAt: iso(r.checked_at)!, score: r.score, errors: r.errors, warnings: r.warnings, ignored: r.ignored, dsVersion: r.ds_version ?? null,
    rulesChanged: i > 0 && !sameRules(r as Against, rows[i - 1] as Against),
  }))
}

/** One page with everything its newest check found. */
export async function monitorPageDetail(db: Queryable, ctx: RequestContext, id: string): Promise<MonitorPageDetail> {
  const r = (await db.query(`${SELECT} where p.workspace_id = $1 and p.id = $2`, [ctx.workspaceId, id])).rows[0]
  if (!r) throw new TimbreNotFound()
  return { ...shape(r), findings: r.findings as Finding[], truncated: r.truncated, dsVersion: r.ds_version ?? null, history: await monitorHistory(db, ctx, id) }
}

export async function addMonitorPage(db: Db, ctx: RequestContext, input: { name: string; url: string; width: number }): Promise<MonitorPage> {
  const id = await db.transaction(async (tx) => {
    const n = (await tx.query('select count(*)::int as n from core.timbre_monitor_pages where workspace_id = $1', [ctx.workspaceId])).rows[0]
    if (n.n >= MAX_MONITORED) throw new TimbreRefused(`A workspace can watch up to ${MAX_MONITORED} pages. Remove one first.`, 'too_many_pages')
    const r = (
      await tx.query(
        `insert into core.timbre_monitor_pages (workspace_id, name, url, width, created_by) values ($1, $2, $3, $4, $5) on conflict (workspace_id, url, width, scheme) do nothing returning id`,
        [ctx.workspaceId, input.name, input.url, input.width, ctx.userId],
      )
    ).rows[0]
    if (!r) throw new TimbreRefused('This page is already watched at this width.', 'already_watched', 'url')
    await audit(tx, ctx, r.id, 'added', { name: input.name, width: input.width })
    if (await darkChecksOn(tx, ctx.workspaceId)) await addDarkSibling(tx, ctx, { name: input.name, url: input.url, width: input.width, workDesignId: null })
    return r.id as string
  })
  return getMonitorPage(db, ctx, id)
}

export async function removeMonitorPage(db: Db, ctx: RequestContext, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query('delete from core.timbre_monitor_pages where workspace_id = $1 and id = $2 returning name, url, width, scheme, kind', [ctx.workspaceId, id])
    if (!r.rows[0]) throw new TimbreNotFound()
    await audit(tx, ctx, id, 'removed', { name: r.rows[0].name })
    // A light page takes its dark check with it; a dark check is only removed by turning dark checks off.
    if (r.rows[0].scheme === 'light' && r.rows[0].kind === 'public') await tx.query(`delete from core.timbre_monitor_pages where workspace_id = $1 and url = $2 and width = $3 and scheme = 'dark'`, [ctx.workspaceId, r.rows[0].url, r.rows[0].width])
  })
}

async function finalAddress(db: Db, ctx: RequestContext, designId: string, previewUrl: string | undefined): Promise<string> {
  if (!previewUrl) throw new CaptureError('Current work is not set up on this deployment, so this design cannot be opened.')
  const v = (await db.query('select id from core.work_versions where workspace_id = $1 and design_id = $2 and final_at is not null order by number desc limit 1', [ctx.workspaceId, designId])).rows[0]
  if (!v) throw new CaptureError('This design has no final version now, so there is nothing to check.')
  return (await createLink(db, ctx, v.id, 'expiring', previewUrl)).url
}

/** Keeps one check's result: the page's newest findings in full and one row of totals for the history. Shared by a check Harmonic runs and a report a repo sends. */
async function storeResult(db: Db, ctx: RequestContext, id: string, snapshot: Snapshot, result: CheckResult, pal: { version: number | null }, rules: Extra, run: { week?: string; reported?: boolean }): Promise<void> {
  const counts = Object.fromEntries(result.findings.map((f) => [f.rule, f.count]))
  await db.transaction(async (tx) => {
    const updated = await tx.query(
      `update core.timbre_monitor_pages set score = $3, errors = $4, warnings = $5, findings = $6::jsonb, truncated = $7, rule_pack = $8, ds_version = $9, checked_at = now(), checked_by = $10,
          last_error = null, last_error_at = null, reported_at = case when $12::boolean then now() else reported_at end, snapshot = $11::jsonb, evaluated_at = now() where workspace_id = $1 and id = $2 returning id`,
      [ctx.workspaceId, id, result.score, result.errors, result.warnings, JSON.stringify(result.findings), snapshot.truncated, RULE_PACK, pal.version, ctx.userId, JSON.stringify(snapshot), !!run.reported],
    )
    if (!updated.rows[0]) throw new TimbreNotFound() // removed while it was being checked
    await insertMany(tx, 'core.timbre_monitor_checks', [{
      workspace_id: ctx.workspaceId, page_id: id, score: result.score, errors: result.errors, warnings: result.warnings, counts: JSON.stringify(counts), basis: fingerprint(rules.custom ?? [], rules.flags), ignored: 0, rule_pack: RULE_PACK, ds_version: pal.version, checked_by: ctx.userId, scheduled_week: run.week ?? null,
    }])
    await audit(tx, ctx, id, 'checked', { score: result.score, errors: result.errors, warnings: result.warnings })
  })
}

/** Checks one watched page. The browser is called before any transaction opens. A page that cannot be opened is recorded as such and keeps its earlier results: it is never shown as clean. */
export async function checkMonitorPage(db: Db, ctx: RequestContext, id: string, service: CheckService, run: { week?: string; previewUrl?: string } = {}): Promise<MonitorPage> {
  const page = await getMonitorPage(db, ctx, id)
  if (page.kind === 'signed-in') throw new TimbreRefused('This page is signed in, so Harmonic cannot open it. Your own CI checks it and reports the result.', 'signed_in_page')
  const pal = await palette(db, ctx, undefined, page.scheme)
  let address = page.url
  const open = async () => (await service(address, { width: page.width, ...(page.scheme === 'dark' ? { scheme: 'dark' as const } : {}) })).snapshot
  let snapshot
  try {
    // A Current work design is checked at its newest final version, through a link made for this check (an hour, never stored here).
    if (page.workDesignId) address = await finalAddress(db, ctx, page.workDesignId, run.previewUrl)
    snapshot = await open()
  } catch (err) {
    if (err instanceof CaptureError) {
      await db.transaction((tx) => tx.query('update core.timbre_monitor_pages set last_error = $3, last_error_at = now() where workspace_id = $1 and id = $2', [ctx.workspaceId, id, err.message]))
    }
    throw err
  }
  const rules = await monitorRules(db, ctx, id)
  let result = evaluate(snapshot, pal.colors, pal.fontFamily, rules)
  // A lower score is looked at a second time before it is recorded, to rule out a one-off (a slow image, a half-loaded page). If the second look cannot open the page, the first stands.
  if (page.score !== null && result.score < page.score) {
    try {
      snapshot = await open()
      result = evaluate(snapshot, pal.colors, pal.fontFamily, rules)
    } catch (err) {
      if (!(err instanceof CaptureError)) throw err
    }
  }
  await storeResult(db, ctx, id, snapshot, result, pal, rules, run)
  return getMonitorPage(db, ctx, id)
}

/**
 * A report from a repo's CI (slice 5): pages its runner opened with a read-only test account, as the facts the page reader took (never words, an address or a credential). The page is
 * made on the first report, named and keyed by the repo and its name, and from then on only a report from the same repo changes it. The facts are worked out with this workspace's
 * rules, so a rule change reaches these pages like any other (their snapshot is kept). Returns what each page now stands at.
 */
export async function recordReportedPages(db: Db, workspaceId: string, repo: string, pages: { name: string; width: number; scheme?: 'light' | 'dark'; snapshot: Snapshot }[]): Promise<{ name: string; width: number; scheme: 'light' | 'dark'; score: number; errors: number; warnings: number }[]> {
  const ctx = { workspaceId, userId: null, role: 'owner' } as unknown as RequestContext
  const out: { name: string; width: number; scheme: 'light' | 'dark'; score: number; errors: number; warnings: number }[] = []
  for (const p of pages) {
    const scheme = p.scheme ?? 'light'
    const pal = await palette(db, ctx, undefined, scheme)
    const key = `ci:${repo}:${p.name}`
    const id = await db.transaction(async (tx) => {
      const found = (await tx.query('select id, kind, source_repo from core.timbre_monitor_pages where workspace_id = $1 and url = $2 and width = $3 and scheme = $4', [workspaceId, key, p.width, scheme])).rows[0]
      if (found) return found.id as string
      const n = (await tx.query('select count(*)::int as n from core.timbre_monitor_pages where workspace_id = $1', [workspaceId])).rows[0]
      if (n.n >= MAX_MONITORED) throw new TimbreRefused(`A workspace can watch up to ${MAX_MONITORED} pages. Remove one first.`, 'too_many_pages')
      const r = (await tx.query(
        `insert into core.timbre_monitor_pages (workspace_id, name, url, width, kind, source_repo, scheme, created_by) values ($1, $2, $3, $4, 'signed-in', $5, $6, null) returning id`,
        [workspaceId, scheme === 'dark' ? `${p.name} (dark theme)` : p.name, key, p.width, repo, scheme],
      )).rows[0]
      await audit(tx, ctx, r.id, 'added', { name: p.name, width: p.width, signedIn: true, repo })
      return r.id as string
    })
    const rules = await monitorRules(db, ctx, id)
    const result = evaluate(p.snapshot, pal.colors, pal.fontFamily, rules)
    await storeResult(db, ctx, id, p.snapshot, result, pal, rules, { reported: true })
    out.push({ name: p.name, width: p.width, scheme, score: result.score, errors: result.errors, warnings: result.warnings })
  }
  return out
}


// ---- dark checks (slice D5) -----------------------------------------------------------------------------------------------------------------------------------------------------

/** Whether this team also checks its watched pages in the dark theme. Off unless an owner turned it on: a team with no dark theme is simply not checked in it. */
export async function darkChecksOn(db: Queryable, workspaceId: string): Promise<boolean> {
  return (await db.query(`select enabled from core.workspace_features where workspace_id = $1 and feature = 'timbre_dark_checks'`, [workspaceId])).rows[0]?.enabled === true
}

export async function addDarkSibling(tx: Queryable, ctx: RequestContext, p: { name: string; url: string; width: number; workDesignId: string | null }): Promise<void> {
  const r = (await tx.query(
    `insert into core.timbre_monitor_pages (workspace_id, name, url, width, work_design_id, scheme, created_by) values ($1, $2, $3, $4, $5, 'dark', $6) on conflict (workspace_id, url, width, scheme) do nothing returning id`,
    [ctx.workspaceId, `${p.name} (dark theme)`.slice(0, 200), p.url, p.width, p.workDesignId, ctx.userId],
  )).rows[0]
  if (r) await audit(tx, ctx, r.id, 'added', { name: p.name, width: p.width, scheme: 'dark' })
}

/** Turns dark checks on or off. On: every public page gets a dark check beside it. Off: the dark checks (and their history) are removed; turning on again starts them afresh. */
export async function setDarkChecks(db: Db, ctx: RequestContext, enabled: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const was = await darkChecksOn(tx, ctx.workspaceId)
    await tx.query(
      `insert into core.workspace_features (workspace_id, feature, enabled, updated_by) values ($1, 'timbre_dark_checks', $2, $3)
       on conflict (workspace_id, feature) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now()`,
      [ctx.workspaceId, enabled, ctx.userId],
    )
    if (enabled) {
      const pages = (await tx.query(`select name, url, width, work_design_id from core.timbre_monitor_pages where workspace_id = $1 and scheme = 'light' and kind = 'public'`, [ctx.workspaceId])).rows
      const room = MAX_MONITORED - (await tx.query('select count(*)::int as n from core.timbre_monitor_pages where workspace_id = $1', [ctx.workspaceId])).rows[0].n
      if (pages.length > room) throw new TimbreRefused(`Dark checks add a page for each watched page, and a workspace can watch up to ${MAX_MONITORED}. Remove some pages first.`, 'too_many_pages')
      for (const p of pages) await addDarkSibling(tx, ctx, { name: p.name, url: p.url, width: p.width, workDesignId: p.work_design_id ?? null })
    } else {
      await tx.query(`delete from core.timbre_monitor_pages where workspace_id = $1 and scheme = 'dark' and kind = 'public'`, [ctx.workspaceId])
    }
    if (was !== enabled) await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.workspace_features', entity_id: null, verb: enabled ? 'turned on' : 'turned off', after: { feature: 'timbre_dark_checks' } }])
  })
}

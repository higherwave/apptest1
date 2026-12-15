// Harmonic drift monitoring, slice 1: live pages a team watches, checked by hand. A check is the same rendered check a prototype gets (our browser, the core rules, the owner's
// rules, the latest released palette). A page keeps its newest findings in full; every check also adds a row of totals, which the history and trend (slice 3) read.
// Who may do what is timbreAccess, asked by the routes.
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { CaptureError } from './capture.js'
import { insertMany } from './sql.js'
import { evaluate, RULE_PACK, type Finding } from './timbre-rules.js'
import { assertRule, checkedException, monitorRules, palette, reevaluatePages, TimbreNotFound, TimbreRefused, type CheckService } from './timbre.js'

export const MONITOR_WIDTHS = [1280, 1024] as const
export const MAX_MONITORED = 200
export type MonitorPage = {
  id: string; name: string; url: string; width: number
  score: number | null; errors: number | null; warnings: number | null
  checkedAt: string | null; checkedByName: string | null
  /** Why the last attempt could not open the page; null once a check has got through since. */
  lastError: string | null; lastErrorAt: string | null
}

export type MonitorPageDetail = MonitorPage & {
  findings: Finding[]; truncated: boolean; dsVersion: number | null
  /** Whether a rule can be set aside now: the newest check kept what it read, so the findings can be worked out again. */
  canSetAside: boolean
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const shape = (r: Record<string, any>): MonitorPage => ({
  id: r.id, name: r.name, url: r.url, width: r.width, score: r.score ?? null, errors: r.errors ?? null, warnings: r.warnings ?? null,
  checkedAt: iso(r.checked_at), checkedByName: r.display_name ?? r.email ?? null, lastError: r.last_error ?? null, lastErrorAt: iso(r.last_error_at),
})
const SELECT = `select p.*, u.display_name, u.email from core.timbre_monitor_pages p left join core.users u on u.id = p.checked_by`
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

/** One page with everything its newest check found. */
export async function monitorPageDetail(db: Queryable, ctx: RequestContext, id: string): Promise<MonitorPageDetail> {
  const r = (await db.query(`${SELECT} where p.workspace_id = $1 and p.id = $2`, [ctx.workspaceId, id])).rows[0]
  if (!r) throw new TimbreNotFound()
  return { ...shape(r), findings: r.findings as Finding[], truncated: r.truncated, dsVersion: r.ds_version ?? null, canSetAside: r.snapshot !== null }
}

/** Sets one rule aside for one watched page until a date, with the reason. A second for the same rule replaces the first. */
export async function setMonitorException(db: Db, ctx: RequestContext, id: string, input: { rule: string; reason: string; expiresOn: string }): Promise<MonitorPageDetail> {
  const { reason, until } = checkedException(input)
  await db.transaction(async (tx) => {
    await assertRule(tx, ctx, input.rule)
    await getMonitorPage(tx, ctx, id)
    await tx.query(
      `insert into core.timbre_monitor_exceptions (workspace_id, page_id, rule_ref, reason, expires_at, created_by) values ($1, $2, $3, $4, $5, $6)
       on conflict (page_id, rule_ref) do update set reason = excluded.reason, expires_at = excluded.expires_at, created_by = excluded.created_by, created_at = now()`,
      [ctx.workspaceId, id, input.rule, reason, until.toISOString(), ctx.userId],
    )
    await audit(tx, ctx, id, 'set_aside', { rule: input.rule, until: until.toISOString() })
    await reevaluatePages(tx, ctx, id)
  })
  return monitorPageDetail(db, ctx, id)
}

/** Ends an exception now: the rule counts again. */
export async function removeMonitorException(db: Db, ctx: RequestContext, id: string, rule: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query('delete from core.timbre_monitor_exceptions where workspace_id = $1 and page_id = $2 and rule_ref = $3 returning id', [ctx.workspaceId, id, rule])
    if (!r.rows[0]) throw new TimbreNotFound()
    await audit(tx, ctx, id, 'counted_again', { rule })
    await reevaluatePages(tx, ctx, id)
  })
}

export async function addMonitorPage(db: Db, ctx: RequestContext, input: { name: string; url: string; width: number }): Promise<MonitorPage> {
  const id = await db.transaction(async (tx) => {
    const n = (await tx.query('select count(*)::int as n from core.timbre_monitor_pages where workspace_id = $1', [ctx.workspaceId])).rows[0]
    if (n.n >= MAX_MONITORED) throw new TimbreRefused(`A workspace can watch up to ${MAX_MONITORED} pages. Remove one first.`, 'too_many_pages')
    const r = (
      await tx.query(
        `insert into core.timbre_monitor_pages (workspace_id, name, url, width, created_by) values ($1, $2, $3, $4, $5) on conflict (workspace_id, url, width) do nothing returning id`,
        [ctx.workspaceId, input.name, input.url, input.width, ctx.userId],
      )
    ).rows[0]
    if (!r) throw new TimbreRefused('This page is already watched at this width.', 'already_watched', 'url')
    await audit(tx, ctx, r.id, 'added', { name: input.name, width: input.width })
    return r.id as string
  })
  return getMonitorPage(db, ctx, id)
}

export async function removeMonitorPage(db: Db, ctx: RequestContext, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query('delete from core.timbre_monitor_pages where workspace_id = $1 and id = $2 returning name', [ctx.workspaceId, id])
    if (!r.rows[0]) throw new TimbreNotFound()
    await audit(tx, ctx, id, 'removed', { name: r.rows[0].name })
  })
}

/** Checks one watched page. The browser is called before any transaction opens. A page that cannot be opened is recorded as such and keeps its earlier results: it is never shown as clean. */
export async function checkMonitorPage(db: Db, ctx: RequestContext, id: string, service: CheckService): Promise<MonitorPage> {
  const page = await getMonitorPage(db, ctx, id)
  const pal = await palette(db, ctx)
  let snapshot
  try {
    snapshot = (await service(page.url, { width: page.width })).snapshot
  } catch (err) {
    if (err instanceof CaptureError) {
      await db.transaction((tx) => tx.query('update core.timbre_monitor_pages set last_error = $3, last_error_at = now() where workspace_id = $1 and id = $2', [ctx.workspaceId, id, err.message]))
    }
    throw err
  }
  const result = evaluate(snapshot, pal.colors, pal.fontFamily, await monitorRules(db, ctx, id))
  const counts = Object.fromEntries(result.findings.filter((f) => !f.excepted).map((f) => [f.rule, f.count]))
  await db.transaction(async (tx) => {
    const updated = await tx.query(
      `update core.timbre_monitor_pages set score = $3, errors = $4, warnings = $5, findings = $6::jsonb, truncated = $7, rule_pack = $8, ds_version = $9, checked_at = now(), checked_by = $10,
          last_error = null, last_error_at = null, snapshot = $11::jsonb, evaluated_at = now() where workspace_id = $1 and id = $2 returning id`,
      [ctx.workspaceId, id, result.score, result.errors, result.warnings, JSON.stringify(result.findings), snapshot.truncated, RULE_PACK, pal.version, ctx.userId, JSON.stringify(snapshot)],
    )
    if (!updated.rows[0]) throw new TimbreNotFound() // removed while it was being checked
    await insertMany(tx, 'core.timbre_monitor_checks', [{
      workspace_id: ctx.workspaceId, page_id: id, score: result.score, errors: result.errors, warnings: result.warnings, counts: JSON.stringify(counts), rule_pack: RULE_PACK, ds_version: pal.version, checked_by: ctx.userId,
    }])
    await audit(tx, ctx, id, 'checked', { score: result.score, errors: result.errors, warnings: result.warnings })
  })
  return getMonitorPage(db, ctx, id)
}

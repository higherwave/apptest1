// Harmonic drift monitoring, slice 4: the weekly run. When an owner has switched it on, the scheduled job checks every watched page once a week, over the weekend, and keeps one report
// for the week. Owners and editors are told about it in Monday's digest only when something changed: a week with no change sends nothing. Names and counts only.
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { checkMonitorPage, listMonitorPages } from './timbre-monitor.js'
import type { CheckService } from './timbre.js'

export const MONITOR_REPORT = 'timbre.monitor_report'
/** A call starts no new page after this long, so the one in hand still finishes inside the server's 60 seconds. */
const BUDGET_MS = 30_000
const DAY = 86_400_000

/** The Monday a run is for. The week turns on Saturday (UTC), so the checks are done before anyone's Monday morning. */
export function weekOf(now: Date): string {
  const d = new Date(now.getTime() + 2 * DAY)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

export async function weeklyEnabled(db: Queryable, workspaceId: string): Promise<boolean> {
  return !!(await db.query(`select 1 from core.workspace_features where workspace_id = $1 and feature = 'timbre_weekly' and enabled`, [workspaceId])).rows[0]
}

export async function setWeekly(db: Db, ctx: RequestContext, enabled: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const was = await weeklyEnabled(tx, ctx.workspaceId)
    await tx.query(
      `insert into core.workspace_features (workspace_id, feature, enabled, updated_by) values ($1, 'timbre_weekly', $2, $3)
       on conflict (workspace_id, feature) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now()`,
      [ctx.workspaceId, enabled, ctx.userId],
    )
    if (was !== enabled) await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.workspace_features', entity_id: null, verb: enabled ? 'turned on' : 'turned off', after: { feature: 'timbre_weekly' } }])
  })
}

export type PageRef = { id: string; name: string }
export type RunSummary = { week: string; at: string; total: number; failed: number; findings: number; findingsBefore: number | null; slipped: PageRef[]; rulesChanged: PageRef[]; improved: PageRef[]; unreachable: PageRef[] }
type State = { score: number | null; findings: number; unreachable: boolean }
type Report = Omit<RunSummary, 'week' | 'at'> & { changed: boolean; pages: Record<string, State> }

const dayText = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10)

export async function lastRun(db: Queryable, ctx: RequestContext): Promise<RunSummary | null> {
  const r = (await db.query('select week::text as week, report, created_at from core.timbre_monitor_runs where workspace_id = $1 order by week desc limit 1', [ctx.workspaceId])).rows[0]
  if (!r) return null
  const { changed: _changed, pages: _pages, ...summary } = r.report as Report
  return { week: dayText(r.week), at: new Date(r.created_at).toISOString(), ...summary }
}

/** Writes the week's report once every page has been tried, and tells owners and editors if anything changed since the last one. */
async function report(db: Db, ctx: RequestContext, week: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const pages = await listMonitorPages(tx, ctx)
    if (!pages.length) return false
    const previous = ((await tx.query('select report from core.timbre_monitor_runs where workspace_id = $1 and week < $2 order by week desc limit 1', [ctx.workspaceId, week])).rows[0]?.report ?? null) as Report | null
    const out: Report = { total: pages.length, failed: 0, findings: 0, findingsBefore: null, slipped: [], rulesChanged: [], improved: [], unreachable: [], changed: false, pages: {} }
    let before = 0
    let compared = false
    for (const p of pages) {
      const ref = { id: p.id, name: p.name }
      // A signed-in page is reported by its repo's CI, not opened here: one that has stopped reporting counts as not checked, never as clean.
      const now: State = { score: p.score, findings: (p.errors ?? 0) + (p.warnings ?? 0), unreachable: p.lastError !== null || p.stale }
      out.pages[p.id] = now
      out.findings += now.findings
      // Against last week's report; on a first run, against the check before the newest one.
      let was: State | null = previous?.pages[p.id] ?? null
      if (!was) {
        const k = (await tx.query('select score, errors, warnings from core.timbre_monitor_checks where page_id = $1 order by checked_at desc, id limit 1 offset 1', [p.id])).rows[0]
        if (k) was = { score: k.score, findings: k.errors + k.warnings, unreachable: false }
      }
      if (now.unreachable) out.failed++
      if (now.unreachable && !was?.unreachable) { out.unreachable.push(ref); out.changed = true }
      if (!was) continue
      compared = true
      before += was.findings
      if (now.score !== null && was.score !== null && now.score < was.score) {
        ;(p.change === 'rules' ? out.rulesChanged : out.slipped).push(ref)
        out.changed = true
      } else if (now.score !== null && was.score !== null && now.score > was.score) {
        out.improved.push(ref)
        out.changed = true
      }
      if (now.findings !== was.findings) out.changed = true
    }
    out.findingsBefore = compared ? before : null
    const inserted = (await tx.query('insert into core.timbre_monitor_runs (workspace_id, week, report) values ($1, $2, $3::jsonb) on conflict (workspace_id, week) do nothing returning id', [ctx.workspaceId, week, JSON.stringify(out)])).rows[0]
    if (!inserted) return false
    if (out.changed) {
      const payload = JSON.stringify({ week, total: out.total, findings: out.findings, slipped: out.slipped.length, rulesChanged: out.rulesChanged.length, improved: out.improved.length, unreachable: out.unreachable.length })
      const people = (await tx.query(`select user_id from core.memberships where workspace_id = $1 and role in ('owner', 'editor')`, [ctx.workspaceId])).rows
      for (const m of people) {
        await tx.query(
          `insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, project_id, payload, status) values ($1, $2, $3, $4, null, $5, 'digest') on conflict (recipient_id, dedupe_key) do nothing`,
          [ctx.workspaceId, m.user_id, MONITOR_REPORT, `monitor:${ctx.workspaceId}:${week}`, payload],
        )
      }
    }
    return true
  })
}

export type WeeklyRun = { week: string; checked: number; failed: number; remaining: number; reports: number }

/**
 * Checks as many due pages as fit in one call, across the workspaces that have the weekly run on, and writes a workspace's report when none of its pages is left. `db` is the
 * unrestricted one, used only to find those workspaces (this acts for no person); everything else runs as the workspace. A page is taken before it is checked, so it is tried
 * once a week even if the call is cut off. `remaining` tells the caller to ask again.
 */
export async function runWeeklyChecks(db: Db, service: CheckService, opts: { now?: Date; budgetMs?: number; previewUrl?: string } = {}): Promise<WeeklyRun> {
  const started = Date.now()
  const week = weekOf(opts.now ?? new Date())
  const budget = opts.budgetMs ?? BUDGET_MS
  const out: WeeklyRun = { week, checked: 0, failed: 0, remaining: 0, reports: 0 }
  const on = (await db.query(
    `select w.workspace_id as id from core.workspace_features w join core.workspace_features t on t.workspace_id = w.workspace_id and t.feature = 'timbre' and t.enabled
      where w.feature = 'timbre_weekly' and w.enabled order by w.workspace_id`,
  )).rows as { id: string }[]
  for (const { id } of on) {
    try {
      const own = db.inWorkspace(id)
      const ctx = { workspaceId: id, userId: null, role: 'owner' } as unknown as RequestContext
      const done = (await own.query('select 1 from core.timbre_monitor_runs where workspace_id = $1 and week = $2', [id, week])).rows.length > 0
      // At least one page a call, however long the workspaces before this one took.
      while (out.checked + out.failed === 0 || Date.now() - started < budget) {
        const taken = (await own.query(
          `update core.timbre_monitor_pages set scheduled_week = $2 where id = (select id from core.timbre_monitor_pages where workspace_id = $1 and kind = 'public' and scheduled_week is distinct from $2::date order by checked_at asc nulls first, id limit 1) returning id`,
          [id, week],
        )).rows[0]
        if (!taken) break
        try {
          await checkMonitorPage(own, ctx, taken.id, service, { week, previewUrl: opts.previewUrl })
          out.checked++
        } catch (err) {
          out.failed++
          console.error('weekly page check failed', err instanceof Error ? err.name : 'error')
        }
      }
      const left = (await own.query(`select count(*)::int as n from core.timbre_monitor_pages where workspace_id = $1 and kind = 'public' and scheduled_week is distinct from $2::date`, [id, week])).rows[0].n
      out.remaining += left
      if (!left && !done && (await report(own, ctx, week))) out.reports++
    } catch (err) {
      console.error('weekly run failed for a workspace', err instanceof Error ? err.message : err)
    }
  }
  return out
}

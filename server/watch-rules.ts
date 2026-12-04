// The closed loop's thresholds, per workspace. The built-in defaults are RULES in closed-loop-verdict.ts; a workspace may change the five numbers below within safe limits
// (a verdict must never be easy to get by accident: "improving" cannot be made trivial, and the volume floors cannot be set to nothing). Only what was changed is stored.
import type { RequestContext } from './context.js'
import type { Queryable } from './db.js'
import { ApiError } from './errors.js'
import { RULES, type Rules } from './closed-loop-verdict.js'
import { insertMany } from './sql.js'

export const TUNABLE = ['MIN_DAYS', 'MIN_BASELINE_SIGNALS', 'MIN_BASELINE_ACCOUNTS', 'IMPROVING_RATIO', 'WORSE_RATIO'] as const
export type Tunable = (typeof TUNABLE)[number]
export const LIMITS: Record<Tunable, { min: number; max: number; integer: boolean }> = {
  MIN_DAYS: { min: 7, max: 60, integer: true },
  MIN_BASELINE_SIGNALS: { min: 3, max: 50, integer: true },
  MIN_BASELINE_ACCOUNTS: { min: 2, max: 20, integer: true },
  IMPROVING_RATIO: { min: 0.2, max: 0.8, integer: false },
  WORSE_RATIO: { min: 1.2, max: 3, integer: false },
}

export type WatchRules = { values: Record<Tunable, number>; defaults: Record<Tunable, number>; changed: Tunable[]; limits: typeof LIMITS }

const pick = (r: Rules): Record<Tunable, number> => Object.fromEntries(TUNABLE.map((k) => [k, r[k]])) as Record<Tunable, number>

/** The numbers a workspace's verdicts use: the defaults, with anything the workspace changed (anything stored that is now out of limits is ignored). */
export async function rulesFor(db: Queryable, workspaceId: string): Promise<Rules> {
  const row = (await db.query(`select rules from core.workspace_watch_rules where workspace_id = $1`, [workspaceId])).rows[0]
  const out: Rules = { ...RULES }
  for (const k of TUNABLE) {
    const v = row?.rules?.[k]
    if (typeof v === 'number' && Number.isFinite(v) && v >= LIMITS[k].min && v <= LIMITS[k].max) out[k] = v
  }
  return out
}

export async function getWatchRules(db: Queryable, workspaceId: string): Promise<WatchRules> {
  const rules = await rulesFor(db, workspaceId)
  return { values: pick(rules), defaults: pick(RULES), changed: TUNABLE.filter((k) => rules[k] !== RULES[k]), limits: LIMITS }
}

/** Saves the numbers sent (the rest keep what they were); a number equal to the default is simply not stored. `reset` clears them all. Owners only (the route says so). */
export async function saveWatchRules(db: { transaction: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T> } & Queryable, ctx: RequestContext, input: Partial<Record<Tunable, number>> | 'reset'): Promise<WatchRules> {
  const before = await rulesFor(db, ctx.workspaceId)
  const next: Rules = input === 'reset' ? { ...RULES } : { ...before }
  if (input !== 'reset') {
    for (const k of TUNABLE) {
      const v = input[k]
      if (v === undefined) continue
      const lim = LIMITS[k]
      if (!Number.isFinite(v) || v < lim.min || v > lim.max || (lim.integer && !Number.isInteger(v))) {
        throw new ApiError(422, 'validation_failed', `${k} must be ${lim.integer ? 'a whole number' : 'a number'} from ${lim.min} to ${lim.max}.`, k)
      }
      next[k] = v
    }
  }
  if (next.IMPROVING_RATIO >= 1 || next.WORSE_RATIO <= 1 || next.IMPROVING_RATIO >= next.WORSE_RATIO) throw new ApiError(422, 'validation_failed', 'Improving must be below 1 and worse above 1.', 'IMPROVING_RATIO')
  const stored = Object.fromEntries(TUNABLE.filter((k) => next[k] !== RULES[k]).map((k) => [k, next[k]]))
  await db.transaction(async (tx) => {
    await tx.query(
      `insert into core.workspace_watch_rules (workspace_id, rules, updated_by) values ($1, $2::jsonb, $3)
       on conflict (workspace_id) do update set rules = excluded.rules, updated_by = excluded.updated_by, updated_at = now()`,
      [ctx.workspaceId, JSON.stringify(stored), ctx.userId],
    )
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.workspace_watch_rules', entity_id: ctx.workspaceId, verb: input === 'reset' ? 'reset' : 'changed', before: pick(before), after: pick(next) }])
  })
  return getWatchRules(db, ctx.workspaceId)
}

// A launch's expectations: how the release will be judged, as a short list of rolled-up measures (adoption, engagement, time-to-value, ...) rather than one per
// requirement. Each is the one-sentence measure of shared/measure.mjs. The requirements a measure covers are an optional note. The list is replaced as a whole and can
// change until the final decision is "go" (or "go with conditions"); after that it is the record of what was expected. The launch's `measures_version` is the
// version a save is checked against.
import { codeText, daysBetween, planImport, suggestedStatus } from '../shared/measure-import.mjs'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'

export type LaunchMeasureKind = 'tickets' | 'adoption' | 'engagement' | 'time_to_value' | 'retention' | 'feedback' | 'other'
export type LaunchMeasureComparison = 'change' | 'below' | 'above' | 'between' | 'reach'
export type LaunchMeasure = {
  id: string
  /** The short permanent name (M-1041) an imported file uses; given once and kept through edits. */
  code: string
  metricKind: LaunchMeasureKind
  detail: string | null
  comparison: LaunchMeasureComparison
  valueA: string | null
  valueB: string | null
  unit: string | null
  /** Keys of the requirements it covers (R1, R2, ...); empty when it is about the release as a whole. */
  requirementKeys: string[]
  /** The readings taken since launch, oldest first. The newest is the result. */
  checkins: Reading[]
  /** The newest reading's verdict, or null before the first. */
  result: Reading['verdict'] | null
}
export type Reading = { on: string; value: string; verdict: 'worked' | 'needs_attention' | 'on_target' | 'too_early'; note: string | null; /** Set by the closed-loop watch (server/closed-loop-verdict.ts), not a person. */ auto?: boolean; /** Came from an imported file; with none (and not auto) a person typed it. */ source?: 'file'; /** Who imported it. */ byId?: string; by?: string }
export type LaunchMeasureInput = Omit<LaunchMeasure, 'id' | 'code' | 'checkins' | 'result'> & { id?: string | null }

export class MeasuresLocked extends Error {}
export class NotLaunched extends Error {}
export class MeasureNotFound extends Error {}
export class ImportRefused extends Error {}
export class MeasuresConflict extends Error {
  constructor(public current: number) {
    super('launch measures version conflict')
  }
}

/** True once the final decision is a go: the expectations are then fixed. A launch with no go yet, a no-go, or a decision reopened by a changed brief can still change them. */
export const measuresLocked = (finalState: string) => finalState === 'go' || finalState === 'go_with_conditions'

export async function getLaunchMeasures(db: Queryable, launchId: string): Promise<{ version: number; items: LaunchMeasure[] }> {
  const version = Number((await db.query(`select measures_version from delivery.launches where id = $1`, [launchId])).rows[0]?.measures_version ?? 0)
  const rows = (await db.query(`select id, metric_kind, detail, comparison, value_a, value_b, unit, requirement_keys, checkins, code from delivery.launch_measures where launch_id = $1 order by position`, [launchId])).rows
  const importers = [...new Set(rows.flatMap((r) => (Array.isArray(r.checkins) ? r.checkins : []).map((c: any) => c.byId).filter(Boolean)))]
  const names = new Map<string, string>(importers.length ? (await db.query(`select id, display_name from core.users where id = any($1::uuid[])`, [importers])).rows.map((u) => [u.id as string, u.display_name as string]) : [])
  return {
    version,
    items: rows.map((r) => {
      const checkins: Reading[] = (Array.isArray(r.checkins) ? r.checkins : []).map((c: any) => ({ on: c.on, value: c.value ?? '', verdict: c.verdict, note: c.note ?? null, ...(c.auto ? { auto: true } : {}), ...(c.source === 'file' ? { source: 'file' as const, byId: c.byId, ...(names.get(c.byId) ? { by: names.get(c.byId)! } : {}) } : {}) }))
      return { id: r.id, code: codeText(Number(r.code)), metricKind: r.metric_kind, detail: r.detail ?? null, comparison: r.comparison, valueA: r.value_a ?? null, valueB: r.value_b ?? null, unit: r.unit ?? null, requirementKeys: r.requirement_keys ?? [], checkins, result: checkins.length ? checkins[checkins.length - 1].verdict : null }
    }),
  }
}

/**
 * Replaces the launch's list of measures with `items` (in that order) against the version the person was looking at. `finalState` is the launch's final-decision
 * state now, so a launch already given the go cannot be changed. A measure that arrives with an id of this launch keeps it.
 */
export async function saveLaunchMeasures(db: Db, ctx: RequestContext, launchId: string, expected: number, finalState: string, items: LaunchMeasureInput[]): Promise<void> {
  if (measuresLocked(finalState)) throw new MeasuresLocked()
  await db.transaction(async (tx) => {
    const row = (await tx.query(`select name, measures_version from delivery.launches where id = $1 and workspace_id = $2 for update`, [launchId, ctx.workspaceId])).rows[0]
    if (!row) throw new MeasuresConflict(0)
    if (Number(row.measures_version) !== expected) throw new MeasuresConflict(Number(row.measures_version))
    const before = (await getLaunchMeasures(tx, launchId)).items
    const known = new Set(before.map((m) => m.id))
    // As stored, so nothing added for showing (a person's name) is written back.
    const readings = new Map((await tx.query(`select id, checkins, code from delivery.launch_measures where launch_id = $1`, [launchId])).rows.map((r) => [r.id as string, { checkins: JSON.stringify(r.checkins), code: Number(r.code) }]))
    await tx.query(`delete from delivery.launch_measures where launch_id = $1`, [launchId])
    let position = 0
    for (const m of items) {
      const keep = m.id && known.has(m.id) ? m.id : null
      await tx.query(
        `insert into delivery.launch_measures (id, workspace_id, launch_id, position, metric_kind, detail, comparison, value_a, value_b, unit, requirement_keys, checkins, created_by, updated_by, code)
         values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $13, coalesce($14::bigint, nextval('delivery.measure_code')))`,
        [keep, ctx.workspaceId, launchId, position++, m.metricKind, m.detail, m.comparison, m.valueA, m.valueB, m.unit, m.requirementKeys, keep ? readings.get(keep)!.checkins : '[]', ctx.userId, keep ? readings.get(keep)!.code : null],
      )
    }
    await tx.query(`update delivery.launches set measures_version = measures_version + 1, updated_by = $2 where id = $1`, [launchId, ctx.userId])
    const brief = (list: { metricKind: string; detail: string | null }[]) => list.map((m) => [m.metricKind, m.detail ?? ''].join(': '))
    await tx.query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, before, after) values ($1, $2, 'delivery.launches', $3, 'expectations changed', $4, $5)`, [
      ctx.workspaceId, ctx.userId, launchId, JSON.stringify({ launch: row.name, measures: brief(before) }), JSON.stringify({ launch: row.name, measures: brief(items) }),
    ])
  })
}

/**
 * Records a reading on one measure, after the launch has the final go. A reading for a day already read replaces it; otherwise it is added, so the history is kept and the
 * newest day is the result. `finalState` is the launch's final-decision state now.
 */
export async function saveReading(db: Db, ctx: RequestContext, launchId: string, measureId: string, finalState: string, reading: Reading): Promise<void> {
  if (!measuresLocked(finalState)) throw new NotLaunched()
  await db.transaction(async (tx) => {
    const row = (await tx.query(`select m.id, m.checkins, m.metric_kind, l.name from delivery.launch_measures m join delivery.launches l on l.id = m.launch_id where m.id = $1 and m.launch_id = $2 and m.workspace_id = $3 for update of m`, [measureId, launchId, ctx.workspaceId])).rows[0]
    if (!row) throw new MeasureNotFound()
    const list: Reading[] = (Array.isArray(row.checkins) ? row.checkins : []).filter((c: Reading) => c.on !== reading.on)
    list.push(reading)
    list.sort((a, b) => a.on.localeCompare(b.on))
    await tx.query(`update delivery.launch_measures set checkins = $2::jsonb, updated_by = $3 where id = $1`, [measureId, JSON.stringify(list.slice(-60)), ctx.userId])
    await tx.query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, before, after) values ($1, $2, 'delivery.launches', $3, 'reading recorded', null, $4)`, [
      ctx.workspaceId, ctx.userId, launchId, JSON.stringify({ launch: row.name, measure: row.metric_kind, on: reading.on, verdict: reading.verdict }),
    ])
  })
}

export type ImportPlan = Extract<ReturnType<typeof planImport>, { rows: unknown }>

const today = () => new Date().toISOString().slice(0, 10)

/** What importing this file would do, without saving anything. */
export async function previewImport(db: Queryable, launchId: string, goOn: string | null, csv: string): Promise<ImportPlan> {
  if (!goOn) throw new NotLaunched()
  const plan = planImport(csv, (await getLaunchMeasures(db, launchId)).items, goOn, today())
  if (plan.error !== undefined) throw new ImportRefused(plan.error)
  return plan
}

/**
 * Saves a file's readings, worked out again from the file against what is there now. A suggested status is applied unless the person unticked it (`keep`, measure ids);
 * otherwise a measure's status stays as it was. A replaced reading keeps its note.
 */
export async function importReadings(db: Db, ctx: RequestContext, launchId: string, goOn: string | null, csv: string, keep: string[]): Promise<number> {
  return db.transaction(async (tx) => {
    const locked = (await tx.query(`select id, checkins from delivery.launch_measures where launch_id = $1 and workspace_id = $2 order by position for update`, [launchId, ctx.workspaceId])).rows
    const plan = await previewImport(tx, launchId, goOn, csv)
    const saving = plan.rows.filter((r) => r.outcome !== 'skipped')
    if (!saving.length) throw new ImportRefused('No row in this file can be saved.')
    const measures = (await getLaunchMeasures(tx, launchId)).items
    for (const row of locked) {
      const mine = saving.filter((r) => r.measureId === row.id).sort((a, b) => a.date.localeCompare(b.date))
      if (!mine.length) continue
      const m = measures.find((x) => x.id === row.id)!
      const standing = m.result ?? 'too_early'
      const list: Reading[] = Array.isArray(row.checkins) ? [...row.checkins] : []
      for (const r of mine) {
        const suggestion = plan.suggestions.find((s) => s.measureId === m.id)
        const newest = r === mine[mine.length - 1]
        const verdict = keep.includes(m.id) ? standing : newest && suggestion ? suggestion.status : (suggestedStatus(m, r.value, daysBetween(goOn!, r.date)) ?? standing)
        const had = list.findIndex((c) => c.on === r.date)
        const next: Reading = { on: r.date, value: r.value, verdict, note: had >= 0 ? list[had].note : null, source: 'file', byId: ctx.userId }
        if (had >= 0) list[had] = next
        else list.push(next)
      }
      list.sort((a, b) => a.on.localeCompare(b.on))
      await tx.query(`update delivery.launch_measures set checkins = $2::jsonb, updated_by = $3 where id = $1`, [row.id, JSON.stringify(list.slice(-60)), ctx.userId])
    }
    const name = (await tx.query(`select name from delivery.launches where id = $1`, [launchId])).rows[0]?.name
    await tx.query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, before, after) values ($1, $2, 'delivery.launches', $3, 'readings imported', null, $4)`, [
      ctx.workspaceId, ctx.userId, launchId, JSON.stringify({ launch: name, readings: saving.length, skipped: plan.rows.length - saving.length }),
    ])
    return saving.length
  })
}

export type ProjectMeasures = { launchId: string; items: LaunchMeasure[] }

/** The launch's measures of a project (it has one launch), or null when it has no launch. */
export async function getProjectMeasures(db: Queryable, workspaceId: string, projectId: string): Promise<ProjectMeasures | null> {
  const l = (await db.query(`select id from delivery.launches where project_id = $1 and workspace_id = $2`, [projectId, workspaceId])).rows[0]
  return l ? { launchId: l.id as string, items: (await getLaunchMeasures(db, l.id)).items } : null
}

// "On target" is a measure's own status: to whatever judges success (requirements, themes) it is not yet proven, so it counts as too early.
const RANK = { needs_attention: 3, worked: 2, too_early: 1 } as const
type Proven = keyof typeof RANK
const proven = (v: Reading['verdict']): Proven => (v === 'on_target' ? 'too_early' : v)
/**
 * What the launches' measures say about each requirement: for every project, requirement key to the strongest result among the measures that cover it. Needs attention
 * outranks worked, which outranks too early. A measure that names requirements is about those; one that names none is about the release as a whole, and speaks only for a
 * requirement that no measure names (a requirement with its own measure is judged by that, read or not). A requirement with no read measure has no entry.
 */
export async function requirementResults(db: Queryable, workspaceId: string, projectIds: string[], requirementKeys: Map<string, string[]>): Promise<Map<string, Map<string, Proven>>> {
  const out = new Map<string, Map<string, Proven>>()
  if (!projectIds.length) return out
  const rows = (
    await db.query(
      `select l.project_id, m.requirement_keys, m.checkins
         from delivery.launch_measures m join delivery.launches l on l.id = m.launch_id
        where l.workspace_id = $1 and l.project_id = any($2::uuid[])`,
      [workspaceId, projectIds],
    )
  ).rows
  const named = new Map<string, Set<string>>()
  for (const r of rows) for (const k of (r.requirement_keys ?? []) as string[]) named.set(r.project_id, (named.get(r.project_id) ?? new Set<string>()).add(k))
  for (const r of rows) {
    const checkins: Reading[] = Array.isArray(r.checkins) ? r.checkins : []
    const latest = checkins[checkins.length - 1]?.verdict
    if (!latest) continue
    const verdict = proven(latest)
    const covered: string[] = r.requirement_keys?.length ? r.requirement_keys : (requirementKeys.get(r.project_id) ?? []).filter((k) => !named.get(r.project_id)?.has(k))
    const byKey = out.get(r.project_id) ?? new Map<string, Proven>()
    for (const k of covered) {
      const had = byKey.get(k)
      if (!had || RANK[verdict] > RANK[had]) byKey.set(k, verdict)
    }
    out.set(r.project_id, byKey)
  }
  return out
}

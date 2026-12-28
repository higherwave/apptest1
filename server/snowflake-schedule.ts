// Reading a launch's measures from Snowflake on a schedule (slice 3). An editor switches it on for one launch; the hourly job then reads every Monday and on days 30,
// 60 and 90 after the go, and stops at day 180. A new reading is saved and leaves the measure's status as it was. A status the reading suggests, and a changed value
// for a day already saved, wait for a person. A reading a person typed (or the watch made) is never replaced.
import { createHash } from 'node:crypto'
import { daysBetween, suggestedStatus } from '../shared/measure-import.mjs'
import type { RequestContext } from './context.js'
import type { Db, Env, Queryable } from './db.js'
import { launchForSystem, type Person } from './launches.js'
import { deliver } from './launch-notices.js'
import { getLaunchMeasures, previewSnowflake, type LaunchMeasure, type Reading } from './launch-measures.js'
import { launchSuccess } from './launch-success.js'
import type { Mailer } from './mailer.js'
import { SnowflakeError, type SnowflakeClient } from './snowflake.js'

/** The last day after the go on which anything is read. */
export const AUTO_DAYS = 180
/** A scheduled read waits for this hour (UTC), early morning in the Americas; a first read and a retry from an earlier day do not. */
const READ_HOUR = 12
const REVIEW_DAYS = [30, 60, 90]

type Replacement = { measureId: string; on: string; value: string; previous: string }
export type Waiting =
  | { key: string; kind: 'status'; measureId: string; code: string; on: string; value: string; status: Reading['verdict']; day: number }
  | { key: string; kind: 'value'; measureId: string; code: string; on: string; value: string; previous: string }

export type AutoRead = {
  on: boolean
  nextOn: string | null
  endsOn: string
  lastReadOn: string | null
  lastNew: number
  /** Set after two reads in a row have failed; a single failure is only tried again. */
  problem: { since: string; last: string; message: string } | null
  missing: string[]
  waiting: Waiting[]
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (day: string, n: number) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000))
const min = (days: string[]) => [...days].sort()[0]

/** The next day to read after `after`: the following Monday, or a review day that comes first; null once day 180 has passed. */
export function nextReadOn(goOn: string, after: string): string | null {
  const weekday = new Date(`${after}T00:00:00Z`).getUTCDay()
  const monday = addDays(after, ((8 - weekday) % 7) || 7)
  const next = min([monday, ...REVIEW_DAYS.map((d) => addDays(goOn, d)).filter((d) => d > after)])
  return next <= addDays(goOn, AUTO_DAYS) ? next : null
}

const sourced = (c: Reading | undefined) => !!c && !c.auto && (c.source === 'file' || c.source === 'snowflake')
const statusKey = (measureId: string, status: string, value: string) => `status:${measureId}:${status}:${value}`
const valueKey = (r: Replacement) => `value:${r.measureId}:${r.on}:${r.value}`

/** What a person has still to confirm, worked out from what is saved now. */
export function waitingFor(measures: LaunchMeasure[], goOn: string, replacements: Replacement[], dismissed: string[]): Waiting[] {
  const no = new Set(dismissed)
  const out: Waiting[] = []
  for (const m of measures) {
    const latest = m.checkins[m.checkins.length - 1]
    if (latest?.source === 'snowflake' && latest.scheduled) {
      const day = daysBetween(goOn, latest.on)
      const status = suggestedStatus(m, latest.value, day)
      const key = status ? statusKey(m.id, status, latest.value) : ''
      if (status && status !== latest.verdict && !no.has(key)) out.push({ key, kind: 'status', measureId: m.id, code: m.code, on: latest.on, value: latest.value, status, day })
    }
    for (const r of replacements.filter((x) => x.measureId === m.id)) {
      const had = m.checkins.find((c) => c.on === r.on)
      if (sourced(had) && had!.value === r.previous && !no.has(valueKey(r))) out.push({ key: valueKey(r), kind: 'value', measureId: m.id, code: m.code, on: r.on, value: r.value, previous: r.previous })
    }
  }
  return out
}

type Row = {
  enabled: boolean; enabled_by: string | null; next_on: string | null; last_read_on: string | null; last_new: number; failures: number; failed_since: string | null
  last_failed_on: string | null; last_error: string | null; missing: string[]; replacements: Replacement[]; dismissed: string[]
}
const day = (column: string) => `to_char(${column}, 'YYYY-MM-DD') as ${column}`
const COLUMNS = `enabled, enabled_by, ${day('next_on')}, ${day('last_read_on')}, last_new, failures, ${day('failed_since')}, ${day('last_failed_on')}, last_error, missing, replacements, dismissed`
const rowOf = async (db: Queryable, launchId: string, lock = false): Promise<Row | null> =>
  ((await db.query(`select ${COLUMNS} from delivery.launch_auto_reads where launch_id = $1${lock ? ' for update' : ''}`, [launchId])).rows[0] as Row | undefined) ?? null

/** How scheduled reading stands for one launch with the go. */
export async function autoRead(db: Queryable, launchId: string, goOn: string): Promise<AutoRead> {
  const row = await rowOf(db, launchId)
  const measures = row ? (await getLaunchMeasures(db, launchId)).items : []
  return {
    on: !!row?.enabled,
    nextOn: row?.enabled ? row.next_on : null,
    endsOn: addDays(goOn, AUTO_DAYS),
    lastReadOn: row?.last_read_on ?? null,
    lastNew: row?.last_new ?? 0,
    problem: row && row.enabled && row.failures >= 2 && row.failed_since && row.last_failed_on ? { since: row.failed_since, last: row.last_failed_on, message: row.last_error ?? 'It could not be read.' } : null,
    missing: row?.enabled ? row.missing : [],
    waiting: row ? waitingFor(measures, goOn, row.replacements, row.dismissed) : [],
  }
}

const audit = async (db: Queryable, workspaceId: string, actor: string | null, launchId: string, verb: string, after: Record<string, unknown>) => {
  const name = (await db.query(`select name from delivery.launches where id = $1`, [launchId])).rows[0]?.name
  await db.query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, before, after) values ($1, $2, 'delivery.launches', $3, $4, null, $5)`, [workspaceId, actor, launchId, verb, JSON.stringify({ launch: name, ...after })])
}

/** Switches it on (the first read is the next hourly run) or off. */
export async function setAutoRead(db: Db, ctx: RequestContext, launchId: string, goOn: string, on: boolean, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const had = await rowOf(tx, launchId, true)
    if (on === !!had?.enabled) return
    if (on) {
      const first = dayOf(now) <= addDays(goOn, AUTO_DAYS) ? dayOf(now) : null
      await tx.query(
        `insert into delivery.launch_auto_reads (launch_id, workspace_id, enabled, enabled_by, next_on) values ($1, $2, true, $3, $4)
         on conflict (launch_id) do update set enabled = true, enabled_by = excluded.enabled_by, next_on = excluded.next_on, last_read_on = null, failures = 0, failed_since = null, last_failed_on = null, last_error = null, missing = '{}'`,
        [launchId, ctx.workspaceId, ctx.userId, first],
      )
    } else await tx.query(`update delivery.launch_auto_reads set enabled = false where launch_id = $1`, [launchId])
    await audit(tx, ctx.workspaceId, ctx.userId, launchId, on ? 'automatic reading turned on' : 'automatic reading turned off', {})
  })
}

/**
 * A person's answer to what is waiting: `seen` is what they were shown, `accept` what they ticked. The rest of what they saw is turned down and not asked again
 * unless the value changes. Anything no longer waiting is left alone.
 */
export async function confirmWaiting(db: Db, ctx: RequestContext, launchId: string, goOn: string, seen: string[], accept: string[]): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await rowOf(tx, launchId, true)
    if (!row) return
    const stored = (await tx.query(`select id, checkins from delivery.launch_measures where launch_id = $1 and workspace_id = $2 for update`, [launchId, ctx.workspaceId])).rows
    const waiting = waitingFor((await getLaunchMeasures(tx, launchId)).items, goOn, row.replacements, row.dismissed).filter((w) => seen.includes(w.key))
    const yes = waiting.filter((w) => accept.includes(w.key))
    for (const s of stored) {
      // Values first, then the status, which belongs to the newest reading.
      const mine = yes.filter((w) => w.measureId === s.id).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'value' ? -1 : 1))
      if (!mine.length) continue
      const list: (Reading & { scheduled?: boolean })[] = [...(s.checkins as Reading[])]
      for (const w of mine) {
        const i = w.kind === 'value' ? list.findIndex((c) => c.on === w.on) : list.length - 1
        list[i] = w.kind === 'value' ? { ...list[i], value: w.value, source: 'snowflake', scheduled: true, byId: ctx.userId } : { ...list[i], verdict: w.status, byId: ctx.userId }
      }
      await tx.query(`update delivery.launch_measures set checkins = $2::jsonb, updated_by = $3 where id = $1`, [s.id, JSON.stringify(list), ctx.userId])
    }
    const turnedDown = waiting.filter((w) => !accept.includes(w.key)).map((w) => w.key)
    const done = new Set(waiting.filter((w) => w.kind === 'value').map((w) => w.key))
    await tx.query(`update delivery.launch_auto_reads set dismissed = $2::jsonb, replacements = $3::jsonb where launch_id = $1`, [launchId, JSON.stringify([...row.dismissed, ...turnedDown].slice(-200)), JSON.stringify(row.replacements.filter((r) => !done.has(valueKey(r))))])
    if (waiting.length) await audit(tx, ctx.workspaceId, ctx.userId, launchId, 'readings confirmed', { accepted: yes.length, turnedDown: turnedDown.length })
  })
}

export type ScheduleDeps = { db: Db; env: Env; mailer: Mailer; clientFor: (workspaceId: string) => Promise<SnowflakeClient | null>; now?: Date; /** Stop starting new launches after this long; the rest wait for the next run. */ budgetMs?: number }
export type ScheduleResult = { read: number; failed: number; saved: number }

/** Tells whoever switched reading on and the launch's owner (and, for a failing connection, the workspace's owners), in the bell and the weekly digest. */
async function tell(deps: ScheduleDeps, db: Db, workspaceId: string, launchId: string, enabledBy: string | null, kind: 'launch.data_waiting' | 'launch.data_failed', key: string, payload: Record<string, unknown>): Promise<void> {
  const found = await launchForSystem(db, workspaceId, launchId)
  if (!found) return
  const launch = { ...found, workspaceId }
  const people = new Map<string, Person>()
  if (launch.createdBy) people.set(launch.createdBy.userId, launch.createdBy)
  const also = await db.query(
    `select u.id, u.display_name, u.email from core.memberships m join core.users u on u.id = m.user_id
      where m.workspace_id = $1 and (m.user_id = $2 or ($3 and m.role = 'owner'))`,
    [workspaceId, enabledBy, kind === 'launch.data_failed'],
  )
  for (const r of also.rows) people.set(r.id as string, { userId: r.id as string, name: r.display_name as string, email: r.email as string })
  // Both kinds wait for the Monday digest, so nothing is emailed here and there is no message to build.
  for (const to of people.values()) await deliver({ db, env: deps.env, mailer: deps.mailer }, launch, { to, kind, key, payload, build: () => ({ subject: 'Signal Flow', text: '', html: '' }) })
}

async function readOne(deps: ScheduleDeps, workspaceId: string, launchId: string, now: Date, result: ScheduleResult): Promise<void> {
  const db = deps.db.inWorkspace(workspaceId)
  const today = dayOf(now)
  const push = (next: string | null) => db.query(`update delivery.launch_auto_reads set next_on = $2 where launch_id = $1`, [launchId, next])
  const success = await launchSuccess(db, workspaceId, launchId)
  // The decision can be reopened: nothing is read until it is a go again.
  if (!success?.locked || !success.approvedOn) return void (await push(addDays(today, 1)))
  const goOn = success.approvedOn
  if (today > addDays(goOn, AUTO_DAYS)) return void (await push(null))
  // Disconnected on purpose: wait quietly.
  const client = await deps.clientFor(workspaceId)
  if (!client) return void (await push(addDays(today, 1)))

  const before = await rowOf(db, launchId)
  if (!before?.enabled) return
  let plan: Awaited<ReturnType<typeof previewSnowflake>>
  let missing: string[]
  try {
    plan = await previewSnowflake(db, launchId, goOn, client)
    const names = [...new Set(success.measures.map((m) => m.sourceName ?? m.code))]
    const latest = names.length ? await client.latest(names) : new Map<string, string>()
    missing = names.filter((n) => !latest.has(n.toUpperCase()))
  } catch (err) {
    if (!(err instanceof SnowflakeError)) throw err
    const since = before.failed_since ?? today
    await db.query(
      `update delivery.launch_auto_reads set failures = failures + 1, failed_since = $2, last_failed_on = $3, last_error = $4, next_on = $5 where launch_id = $1`,
      [launchId, since, today, err.message.slice(0, 300), today < addDays(goOn, AUTO_DAYS) ? addDays(today, 1) : null],
    )
    result.failed++
    if (before.failures + 1 >= 2) await tell(deps, db, workspaceId, launchId, before.enabled_by, 'launch.data_failed', `data-failed:${launchId}:${since}`, {})
    return
  }

  const saved = await db.transaction(async (tx) => {
    const row = await rowOf(tx, launchId, true)
    // Switched off, or read by another run, while Snowflake was being asked.
    if (!row?.enabled || !row.next_on || row.next_on > today) return null
    const stored = (await tx.query(`select id, checkins from delivery.launch_measures where launch_id = $1 and workspace_id = $2 for update`, [launchId, workspaceId])).rows
    const measures = (await getLaunchMeasures(tx, launchId)).items
    const replacements: Replacement[] = []
    let added = 0
    for (const s of stored) {
      const m = measures.find((x) => x.id === s.id)!
      const list: (Reading & { scheduled?: boolean })[] = [...(s.checkins as Reading[])]
      let changed = false
      for (const r of plan.rows.filter((x) => x.measureId === s.id)) {
        const had = list.find((c) => c.on === r.date)
        if (had) {
          if (sourced(had) && had.value !== r.value) replacements.push({ measureId: s.id as string, on: r.date, value: r.value, previous: had.value })
        } else if (r.outcome === 'new') {
          list.push({ on: r.date, value: r.value, verdict: m.result ?? 'too_early', note: null, source: 'snowflake', scheduled: true, ...(row.enabled_by ? { byId: row.enabled_by } : {}) })
          changed = true
          added++
        }
      }
      if (!changed) continue
      list.sort((a, b) => a.on.localeCompare(b.on))
      await tx.query(`update delivery.launch_measures set checkins = $2::jsonb where id = $1`, [s.id, JSON.stringify(list.slice(-60))])
    }
    await tx.query(
      `update delivery.launch_auto_reads set next_on = $2, last_read_on = $3, last_new = $4, failures = 0, failed_since = null, last_failed_on = null, last_error = null, missing = $5, replacements = $6::jsonb where launch_id = $1`,
      [launchId, nextReadOn(goOn, today), today, added, missing, JSON.stringify(replacements)],
    )
    if (added) await audit(tx, workspaceId, row.enabled_by, launchId, 'readings read from Snowflake', { readings: added, scheduled: true })
    return { added, row }
  })
  if (!saved) return
  result.read++
  result.saved += saved.added
  const waiting = (await autoRead(db, launchId, goOn)).waiting
  if (waiting.length) {
    const hash = createHash('sha256').update(waiting.map((w) => w.key).sort().join('|')).digest('hex').slice(0, 16)
    await tell(deps, db, workspaceId, launchId, saved.row.enabled_by, 'launch.data_waiting', `data-waiting:${launchId}:${hash}`, { count: waiting.length })
  }
}

/** The hourly run: every launch that is due, oldest first. One launch's trouble never stops the others. */
export async function runSnowflakeSchedule(deps: ScheduleDeps): Promise<ScheduleResult> {
  const now = deps.now ?? new Date()
  const started = Date.now()
  const result: ScheduleResult = { read: 0, failed: 0, saved: 0 }
  const due = (
    await deps.db.query(
      `select workspace_id, launch_id from delivery.launch_auto_reads
        where enabled and (next_on < $1::date or (next_on = $1::date and (last_read_on is null or $2))) order by next_on limit 50`,
      [dayOf(now), now.getUTCHours() >= READ_HOUR],
    )
  ).rows
  for (const d of due) {
    if (Date.now() - started > (deps.budgetMs ?? 20_000)) break
    await readOne(deps, d.workspace_id as string, d.launch_id as string, now, result).catch((err) => console.error('scheduled snowflake read failed', err instanceof Error ? err.name : 'error', err instanceof Error ? err.message : ''))
  }
  return result
}

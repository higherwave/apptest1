// The closed loop: after a launch that came from Conversational Intelligence (Pulse) topics, watch what customers say about those topics and judge the launch from it, with rules (no
// model, no cost). This file is the WATCH: the baseline frozen when the launch gets its final go. The verdicts built on it are in server/closed-loop-verdict.ts.
//
//   topics    the topics the project was started from (a merged topic is followed to the one it became)
//   cohort    the customer accounts that raised those topics before launch: the people the fix was for, so the first thing to look at
//   baseline  what was said before launch: problem signals of the cohort and of the topic, and of all topics together (for the topic's share), in the BASELINE_DAYS before the go
//
// A "problem signal" is any kept signal that is not praise. Dated by the day it was said (`occurred_on`), else the day it arrived.
import type { Db, Env, Queryable } from './db.js'
import type { Mailer } from './mailer.js'
import { noticeVerdict } from './launch-notices.js'
import { normalizeAccount } from './pulse-accounts.js'
import { checkWatches, worthTelling } from './closed-loop-verdict.js'

export const BASELINE_DAYS = 60

export type WatchedTopic = { id: string; title: string }
export type Counts = { days: number; from: string; to: string; cohort: number; topic: number; all: number; cohortAccounts: number }
export type Watch = { id: string; launchId: string; projectId: string; startedOn: string; topics: WatchedTopic[]; cohort: string[]; baseline: Counts }
export type StartResult = 'created' | 'exists' | 'not_launched' | 'not_from_pulse'

const day = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return day(x)
}

type SignalRow = { id: string; on: string; account: string | null; topicId: string | null }

/** Problem signals (kept, not praise) dated from `from` up to but not including `to`, each with the topic it is in. */
async function problemSignals(db: Queryable, workspaceId: string, from: string, to: string): Promise<SignalRow[]> {
  const rows = (
    await db.query(
      `select s.id, to_char(coalesce(s.occurred_on, s.created_at::date), 'YYYY-MM-DD') as day, s.account, ts.topic_id
         from core.pulse_signals s left join core.pulse_topic_signals ts on ts.signal_id = s.id
        where s.workspace_id = $1 and s.status = 'kept' and s.kind <> 'praise' and coalesce(s.occurred_on, s.created_at::date) >= $2::date and coalesce(s.occurred_on, s.created_at::date) < $3::date`,
      [workspaceId, from, to],
    )
  ).rows
  return rows.map((r) => ({ id: r.id as string, on: r.day as string, account: r.account ? normalizeAccount(String(r.account)) || null : null, topicId: (r.topic_id as string | null) ?? null }))
}

/** The counts for the days from `from` up to but not including `to`, for these topics and this cohort. */
export async function countsBetween(db: Queryable, workspaceId: string, topicIds: string[], cohort: string[], from: string, to: string): Promise<Counts> {
  const rows = await problemSignals(db, workspaceId, from, to)
  const topic = new Set(topicIds)
  const mine = rows.filter((r) => r.topicId && topic.has(r.topicId))
  const inCohort = new Set(cohort)
  const cohortRows = mine.filter((r) => r.account && inCohort.has(r.account))
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
  return { days, from, to, cohort: cohortRows.length, topic: mine.length, all: rows.filter((r) => r.topicId).length, cohortAccounts: new Set(cohortRows.map((r) => r.account)).size }
}

/** The live topics a project was started from: a topic that was merged is followed to the one it became; one that is gone is left out. */
export async function watchedTopics(db: Queryable, workspaceId: string, projectId: string): Promise<WatchedTopic[]> {
  const links = (await db.query(`select topic_id from core.pulse_project_links where workspace_id = $1 and project_id = $2 and topic_id is not null`, [workspaceId, projectId])).rows as { topic_id: string }[]
  const out = new Map<string, WatchedTopic>()
  for (const l of links) {
    let id: string | null = l.topic_id
    for (let hops = 0; id && hops < 6; hops++) {
      const t: { id: string; title: string; status: string; merged_into: string | null } | undefined = (await db.query(`select id, title, status, merged_into from core.pulse_topics where id = $1 and workspace_id = $2`, [id, workspaceId])).rows[0] as any
      if (!t) break
      if (t.status === 'active') {
        out.set(t.id, { id: t.id, title: t.title })
        break
      }
      id = t.merged_into ?? null
    }
  }
  return [...out.values()]
}

/** The day of the launch's final go, or null when the latest final decision is not a go (or there is none). */
export async function goDay(db: Queryable, launchId: string): Promise<string | null> {
  const r = (await db.query(`select answer, to_char(answered_at at time zone 'UTC', 'YYYY-MM-DD') as day from delivery.launch_answers where launch_id = $1 and step = 'final_decision' order by answered_at desc limit 1`, [launchId])).rows[0]
  return r && (r.answer === 'go' || r.answer === 'go_with_conditions') ? (r.day as string) : null
}

const toWatch = (r: Record<string, any>): Watch => ({ id: r.id, launchId: r.launch_id, projectId: r.project_id, startedOn: r.started_on, topics: r.topics ?? [], cohort: r.cohort ?? [], baseline: r.baseline ?? {} })

export async function getWatch(db: Queryable, workspaceId: string, launchId: string): Promise<Watch | null> {
  const r = (await db.query(`select id, launch_id, project_id, to_char(started_on, 'YYYY-MM-DD') as started_on, topics, cohort, baseline from delivery.launch_watches where workspace_id = $1 and launch_id = $2`, [workspaceId, launchId])).rows[0]
  return r ? toWatch(r) : null
}

/**
 * Freezes the watch for a launch that has its final go and came from Pulse topics. Safe to call again: a launch has one watch, and once it exists it is left as it was (what was
 * expected stays the record). The baseline is read from the signals dated before the go, so a launch approved before this existed gets the same baseline it would have had.
 */
export async function startWatch(db: Queryable, workspaceId: string, launchId: string): Promise<StartResult> {
  const launch = (await db.query(`select project_id from delivery.launches where id = $1 and workspace_id = $2`, [launchId, workspaceId])).rows[0]
  if (!launch) return 'not_launched'
  const started = await goDay(db, launchId)
  if (!started) return 'not_launched'
  if ((await db.query(`select 1 from delivery.launch_watches where launch_id = $1`, [launchId])).rows.length) return 'exists'
  const topics = await watchedTopics(db, workspaceId, launch.project_id)
  if (!topics.length) return 'not_from_pulse'
  const topicIds = topics.map((t) => t.id)
  // The cohort: every account that raised these topics before the go, however long ago.
  const before = await problemSignals(db, workspaceId, '1970-01-01', started)
  const cohort = [...new Set(before.filter((r) => r.topicId && topicIds.includes(r.topicId) && r.account).map((r) => r.account as string))].sort()
  const baseline = await countsBetween(db, workspaceId, topicIds, cohort, addDays(started, -BASELINE_DAYS), started)
  const made = await db.query(
    `insert into delivery.launch_watches (workspace_id, launch_id, project_id, started_on, topics, cohort, baseline) values ($1, $2, $3, $4::date, $5::jsonb, $6::jsonb, $7::jsonb)
     on conflict (launch_id) do nothing returning id`,
    [workspaceId, launchId, launch.project_id, started, JSON.stringify(topics), JSON.stringify(cohort), JSON.stringify(baseline)],
  )
  return made.rows.length ? 'created' : 'exists'
}

/** Starts the watch of every launch that has its go and came from Pulse but has none yet (launches approved before watches existed, or whose start failed). Returns how many were started. */
export async function startMissingWatches(db: Queryable, workspaceId: string): Promise<number> {
  const rows = (
    await db.query(
      `select l.id from delivery.launches l
        where l.workspace_id = $1 and not exists (select 1 from delivery.launch_watches w where w.launch_id = l.id)
          and exists (select 1 from core.pulse_project_links k where k.project_id = l.project_id)`,
      [workspaceId],
    )
  ).rows as { id: string }[]
  let started = 0
  for (const r of rows) {
    try {
      if ((await startWatch(db, workspaceId, r.id)) === 'created') started++
    } catch (err) {
      console.error('watch start failed', err instanceof Error ? err.message : err)
    }
  }
  return started
}

/** The hourly run, for every workspace that shows Conversational Intelligence. Never throws for one workspace. */
export async function runClosedLoop(deps: { db: Db; env: Env; mailer: Mailer; now?: Date }): Promise<{ workspaces: number; started: number; checked: number; changed: number; told: number }> {
  const platformDb = deps.db
  const now = deps.now ?? new Date()
  let told = 0
  const on = (await platformDb.query(`select workspace_id from core.workspace_features where feature = 'pulse' and enabled`)).rows as { workspace_id: string }[]
  let started = 0
  let checked = 0
  let changed = 0
  for (const { workspace_id } of on) {
    try {
      const db = platformDb.inWorkspace(workspace_id)
      started += await startMissingWatches(db, workspace_id)
      const readings = await checkWatches(db, workspace_id, now)
      checked += readings.length
      changed += readings.filter((r) => r.check.changed).length
      // A verdict that moved is told to the people around the launch (the bell and an email), once. A failed message never fails the run.
      for (const r of readings.filter((x) => worthTelling(x.check))) {
        try {
          told += await noticeVerdict({ db, env: deps.env, mailer: deps.mailer }, workspace_id, r.launchId, r.check)
        } catch (err) {
          console.error('verdict notice failed', err instanceof Error ? err.message : err)
        }
      }
    } catch (err) {
      console.error('closed loop failed', err instanceof Error ? err.message : err)
    }
  }
  return { workspaces: on.length, started, checked, changed, told }
}

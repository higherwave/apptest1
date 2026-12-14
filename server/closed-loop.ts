// The closed loop: after a launch that came from Pulse topics, watch what customers say about those topics and judge the launch from it, with rules (no
// model, no cost). This file is the WATCH: the baseline frozen when the launch gets its final go. The verdicts built on it are in server/closed-loop-verdict.ts.
//
//   topics    the topics the project was started from (a merged topic is followed to the one it became)
//   cohort    the customer accounts that raised those topics before launch: the people the fix was for, so the first thing to look at
//   baseline  what was said before launch: problem signals of the cohort and of the topic, and of all topics together (for the topic's share), in the BASELINE_DAYS before the go
//
// A "problem signal" is any kept signal that is not praise. Dated by the day it was said (`occurred_on`), else the day it arrived.
import type { Db, Env, Queryable } from './db.js'
import type { Mailer } from './mailer.js'
import type { RequestContext } from './context.js'
import { ApiError } from './errors.js'
import { insertMany } from './sql.js'
import { noticeVerdict } from './launch-notices.js'
import { normalizeAccount } from './pulse-accounts.js'
import { aiMatchingOn, COUNTS_SQL, inferTopicLinks } from './topic-links.js'
import { terms } from './pulse-topics.js'
import { rulesFor } from './watch-rules.js'
import { recordTopicVerdicts } from './topic-verdicts.js'
import { checkWatches, worthTelling } from './closed-loop-verdict.js'

export const BASELINE_DAYS = 60

export type WatchedTopic = { id: string; title: string }
export type Counts = { days: number; from: string; to: string; cohort: number; topic: number; all: number; cohortAccounts: number }
export type Scope = 'topic' | 'words'
export type Watch = { id: string; launchId: string; projectId: string; startedOn: string; topics: WatchedTopic[]; cohort: string[]; baseline: Counts; /** 'words': only signals that use at least MIN_SHARED of `words` count; 'topic': the whole topic. */ scope: Scope; words: string[]; /** The cohort's accounts that have the release, when it did not reach all of them; null: everyone. */ rollout: string[] | null }

/** A signal is about the release when it uses at least this many of its words. */
export const MIN_SHARED = 2
export type StartResult = 'created' | 'exists' | 'not_launched' | 'not_from_pulse'

const day = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return day(x)
}

export type SignalRow = { id: string; on: string; account: string | null; topicId: string | null; body: string; /** Which channel it was heard in: each is its own source in the shared verdict. */ channel?: string }

/** Problem signals (kept, not praise) dated from `from` up to but not including `to`, each with the topic it is in. */
export async function problemSignals(db: Queryable, workspaceId: string, from: string, to: string): Promise<SignalRow[]> {
  const rows = (
    await db.query(
      `select s.id, to_char(coalesce(s.occurred_on, s.created_at::date), 'YYYY-MM-DD') as day, s.account, s.body, s.channel, ts.topic_id
         from core.pulse_signals s left join core.pulse_topic_signals ts on ts.signal_id = s.id
        where s.workspace_id = $1 and s.status = 'kept' and s.kind <> 'praise' and coalesce(s.occurred_on, s.created_at::date) >= $2::date and coalesce(s.occurred_on, s.created_at::date) < $3::date`,
      [workspaceId, from, to],
    )
  ).rows
  return rows.map((r) => ({ id: r.id as string, on: r.day as string, account: r.account ? normalizeAccount(String(r.account)) || null : null, topicId: (r.topic_id as string | null) ?? null, body: r.body as string, channel: r.channel as string }))
}

/** Whether a signal uses at least MIN_SHARED of the release's words. */
export const aboutWords = (body: string, words: string[]): boolean => {
  const set = new Set(words)
  let n = 0
  for (const w of new Set(terms(body))) if (set.has(w) && ++n >= MIN_SHARED) return true
  return false
}

/** The words of a project's published requirements (titles and summaries), the vocabulary of what the release is about. At most 60, the ones used most first. */
export async function releaseWords(db: Queryable, workspaceId: string, projectId: string): Promise<string[]> {
  const spec = (await db.query(`select id from delivery.specs where project_id = $1 and workspace_id = $2 and status = 'published' order by published_at desc limit 1`, [projectId, workspaceId])).rows[0]
  if (!spec) return []
  const used = new Map<string, number>()
  for (const r of (await db.query(`select title, summary from delivery.stories where spec_id = $1 and kind = 'requirement'`, [spec.id])).rows) for (const w of terms(`${r.title} ${r.summary ?? ''}`)) used.set(w, (used.get(w) ?? 0) + 1)
  return [...used.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 60).map(([w]) => w)
}

/** The counts for the days from `from` up to but not including `to`, for these topics and this cohort. */
export async function countsBetween(db: Queryable, workspaceId: string, topicIds: string[], cohort: string[], from: string, to: string, words: string[] | null = null): Promise<Counts> {
  const rows = await problemSignals(db, workspaceId, from, to)
  const topic = new Set(topicIds)
  const mine = rows.filter((r) => r.topicId && topic.has(r.topicId) && (!words || aboutWords(r.body, words)))
  const inCohort = new Set(cohort)
  const cohortRows = mine.filter((r) => r.account && inCohort.has(r.account))
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
  return { days, from, to, cohort: cohortRows.length, topic: mine.length, all: rows.filter((r) => r.topicId).length, cohortAccounts: new Set(cohortRows.map((r) => r.account)).size }
}

/** The accounts whose reading counts: the whole cohort, or only the ones that have the release. */
export const reachedAccounts = (w: Pick<Watch, 'cohort' | 'rollout'>): string[] => (w.rollout ? w.cohort.filter((a) => w.rollout!.includes(a)) : w.cohort)

/** What the reached accounts said in the days before the go: the frozen baseline when everyone has the release, else the same window counted for only those accounts. */
export async function baselineOf(db: Queryable, workspaceId: string, w: Watch): Promise<Counts> {
  if (!w.rollout) return w.baseline
  return countsBetween(db, workspaceId, w.topics.map((t) => t.id), reachedAccounts(w), addDays(w.startedOn, -BASELINE_DAYS), w.startedOn, w.scope === 'words' ? w.words : null)
}

/** How many problem signals each account (normalised name) raised in these topics from `from` up to but not including `to`; accounts with none are absent. */
export async function accountCountsBetween(db: Queryable, workspaceId: string, topicIds: string[], from: string, to: string, words: string[] | null = null): Promise<Map<string, number>> {
  const topic = new Set(topicIds)
  const out = new Map<string, number>()
  for (const r of await problemSignals(db, workspaceId, from, to)) {
    if (!r.account || !r.topicId || !topic.has(r.topicId) || (words && !aboutWords(r.body, words))) continue
    out.set(r.account, (out.get(r.account) ?? 0) + 1)
  }
  return out
}

/** The live topics a project was started from: a topic that was merged is followed to the one it became; one that is gone is left out. */
export async function watchedTopics(db: Queryable, workspaceId: string, projectId: string): Promise<WatchedTopic[]> {
  const links = (await db.query(`select k.topic_id from core.pulse_project_links k where k.workspace_id = $1 and k.project_id = $2 and k.topic_id is not null and ${COUNTS_SQL}`, [workspaceId, projectId])).rows as { topic_id: string }[]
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
  const r = (await db.query(`select answer, to_char(answered_at at time zone 'UTC', 'YYYY-MM-DD') as day from delivery.launch_approval_answers where launch_id = $1 and step = 'final_decision' order by answered_at desc limit 1`, [launchId])).rows[0]
  return r && (r.answer === 'go' || r.answer === 'go_with_conditions') ? (r.day as string) : null
}

const toWatch = (r: Record<string, any>): Watch => ({ id: r.id, launchId: r.launch_id, projectId: r.project_id, startedOn: r.started_on, topics: r.topics ?? [], cohort: r.cohort ?? [], baseline: r.baseline ?? {}, scope: r.scope ?? 'topic', words: r.words ?? [], rollout: Array.isArray(r.rollout) ? r.rollout : null })

export async function getWatch(db: Queryable, workspaceId: string, launchId: string): Promise<Watch | null> {
  const r = (await db.query(`select id, launch_id, project_id, to_char(started_on, 'YYYY-MM-DD') as started_on, topics, cohort, baseline, scope, words, rollout from delivery.launch_watches where workspace_id = $1 and launch_id = $2`, [workspaceId, launchId])).rows[0]
  return r ? toWatch(r) : null
}

/**
 * What a watch is judged on, from the links that count now and the signals dated before the go: the topics, the cohort (every account that raised them before the go, however
 * long ago; first by the words of the release, since a broad topic may be split over several projects, and when too little matches to compare with, the whole topic), and the
 * baseline counts. Null when no topic counts. Used when the watch starts, and again when a person changes the links after the go (slice 5), so both follow the same rules.
 */
async function watchInputs(db: Queryable, workspaceId: string, projectId: string, started: string): Promise<{ topics: WatchedTopic[]; cohort: string[]; baseline: Counts; scope: Scope; words: string[] } | null> {
  const topics = await watchedTopics(db, workspaceId, projectId)
  if (!topics.length) return null
  const topicIds = topics.map((t) => t.id)
  // The cohort: every account that raised these topics before the go, however long ago. First by the words of the release (a broad topic may be split over several projects); when too little
  // matches to compare with, the whole topic is watched instead.
  const before = await problemSignals(db, workspaceId, '1970-01-01', started)
  const inTopic = before.filter((r) => r.topicId && topicIds.includes(r.topicId) && r.account)
  const words = await releaseWords(db, workspaceId, projectId)
  const cohortOf = (rows: SignalRow[]) => [...new Set(rows.map((r) => r.account as string))].sort()
  let scope: Scope = 'topic'
  let cohort = cohortOf(inTopic)
  let baseline = await countsBetween(db, workspaceId, topicIds, cohort, addDays(started, -BASELINE_DAYS), started)
  if (words.length >= 4) {
    const narrow = cohortOf(inTopic.filter((r) => aboutWords(r.body, words)))
    const counts = await countsBetween(db, workspaceId, topicIds, narrow, addDays(started, -BASELINE_DAYS), started, words)
    const rules = await rulesFor(db, workspaceId)
    if (counts.cohort >= rules.MIN_BASELINE_SIGNALS && counts.cohortAccounts >= rules.MIN_BASELINE_ACCOUNTS) {
      scope = 'words'
      cohort = narrow
      baseline = counts
    }
  }
  return { topics, cohort, baseline, scope, words }
}

/**
 * A person changed a launched project's topic links (slice 5): the watch now follows the links as they are, with its cohort and baseline worked out again from the signals
 * before the go, by the same rules as at the start. The checks already made stay as they were (they are the record of what was judged then); later checks use the new topics.
 * Its rollout is kept. Nothing happens when no topic counts any more (the API refuses removing the last one).
 */
export async function refreshWatchTopics(db: Queryable, workspaceId: string, projectId: string): Promise<boolean> {
  const w = (await db.query(`select id, to_char(started_on, 'YYYY-MM-DD') as started_on from delivery.launch_watches where workspace_id = $1 and project_id = $2`, [workspaceId, projectId])).rows[0] as { id: string; started_on: string } | undefined
  if (!w) return false
  const inputs = await watchInputs(db, workspaceId, projectId, w.started_on)
  if (!inputs) return false
  await db.query(`update delivery.launch_watches set topics = $2::jsonb, cohort = $3::jsonb, baseline = $4::jsonb, scope = $5, words = $6::jsonb where id = $1`, [w.id, JSON.stringify(inputs.topics), JSON.stringify(inputs.cohort), JSON.stringify(inputs.baseline), inputs.scope, JSON.stringify(inputs.scope === 'words' ? inputs.words : [])])
  return true
}

/**
 * Freezes the watch for a launch that has its final go and came from Pulse topics. Safe to call again: a launch has one watch, and once it exists it is left as it was (what was
 * expected stays the record). The baseline is read from the signals dated before the go, so a launch approved before this existed gets the same baseline it would have had.
 */
/** `wordMatching`: find the strong topics by shared words first (as before). False when AI matching is on: the model's links, at most an hour old, stand as they are. */
export async function startWatch(db: Queryable, workspaceId: string, launchId: string, wordMatching = true): Promise<StartResult> {
  const launch = (await db.query(`select project_id from delivery.launches where id = $1 and workspace_id = $2`, [launchId, workspaceId])).rows[0]
  if (!launch) return 'not_launched'
  const started = await goDay(db, launchId)
  if (!started) return 'not_launched'
  if ((await db.query(`select 1 from delivery.launch_watches where launch_id = $1`, [launchId])).rows.length) return 'exists'
  // Topics the project is about but was not started from are found now, so the watch includes the strong ones.
  if (wordMatching) await inferTopicLinks(db, workspaceId, launch.project_id)
  const inputs = await watchInputs(db, workspaceId, launch.project_id, started)
  if (!inputs) return 'not_from_pulse'
  const { topics, cohort, baseline, scope, words } = inputs
  const made = await db.query(
    `insert into delivery.launch_watches (workspace_id, launch_id, project_id, started_on, topics, cohort, baseline, scope, words) values ($1, $2, $3, $4::date, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9::jsonb)
     on conflict (launch_id) do nothing returning id`,
    [workspaceId, launchId, launch.project_id, started, JSON.stringify(topics), JSON.stringify(cohort), JSON.stringify(baseline), scope, JSON.stringify(scope === 'words' ? words : [])],
  )
  return made.rows.length ? 'created' : 'exists'
}

/** Starts the watch of every launch that has its go and came from Pulse but has none yet (launches approved before watches existed, or whose start failed). Returns how many were started. */
export async function startMissingWatches(db: Queryable, workspaceId: string, wordMatching = true): Promise<number> {
  const rows = (
    await db.query(
      `select l.id from delivery.launches l
        where l.workspace_id = $1 and not exists (select 1 from delivery.launch_watches w where w.launch_id = l.id)
          and exists (select 1 from delivery.launch_approval_answers a where a.launch_id = l.id and a.step = 'final_decision' and a.answered_at > now() - interval '200 days')`,
      [workspaceId],
    )
  ).rows as { id: string }[]
  let started = 0
  for (const r of rows) {
    try {
      if ((await startWatch(db, workspaceId, r.id, wordMatching)) === 'created') started++
    } catch (err) {
      console.error('watch start failed', err instanceof Error ? err.message : err)
    }
  }
  return started
}

/** The hourly run, for every workspace that shows Pulse. Never throws for one workspace. */
export async function runClosedLoop(deps: { db: Db; env: Env; mailer: Mailer; now?: Date }): Promise<{ workspaces: number; started: number; checked: number; changed: number; told: number; recorded: number }> {
  const platformDb = deps.db
  const now = deps.now ?? new Date()
  let told = 0
  const on = (await platformDb.query(`select workspace_id from core.workspace_features where feature = 'pulse' and enabled`)).rows as { workspace_id: string }[]
  let started = 0
  let checked = 0
  let changed = 0
  let recorded = 0
  for (const { workspace_id } of on) {
    try {
      const db = platformDb.inWorkspace(workspace_id)
      started += await startMissingWatches(db, workspace_id, !aiMatchingOn(deps.env))
      const readings = await checkWatches(db, workspace_id, now)
      checked += readings.length
      changed += readings.filter((r) => r.check.changed).length
      // Each watched topic's own reading, by source, recorded for the day (the shared verdict). A failure here never stops the launch checks above.
      recorded += await recordTopicVerdicts(db, workspace_id, now.toISOString().slice(0, 10)).catch((err) => {
        console.error('topic verdicts not recorded', err instanceof Error ? err.message : err)
        return 0
      })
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
  return { workspaces: on.length, started, checked, changed, told, recorded }
}

/**
 * Says which of the accounts that raised the problem have the release (null: all of them). The verdict is then judged on those accounts alone, against what they said before the go, so
 * accounts the release never reached cannot make it look like it worked (or failed). Accounts must come from the watch's own cohort; naming all of them is the same as null.
 * The caller reads the watch again afterwards (checkWatch) so the verdict follows at once.
 */
export async function setRollout(db: Db | Queryable, ctx: Pick<RequestContext, 'workspaceId' | 'userId'>, launchId: string, accounts: string[] | null): Promise<Watch> {
  const watch = await getWatch(db, ctx.workspaceId, launchId)
  if (!watch) throw new ApiError(404, 'not_found', 'This launch has no watch.')
  let next: string[] | null = null
  if (accounts) {
    const known = new Set(watch.cohort)
    const wanted = [...new Set(accounts)]
    const unknown = wanted.filter((a) => !known.has(a))
    if (unknown.length) throw new ApiError(422, 'validation_failed', 'Some of those accounts did not raise this problem before launch, so they are not part of what is watched.', 'accounts')
    if (!wanted.length) throw new ApiError(422, 'validation_failed', 'Choose at least one account, or say everyone has it.', 'accounts')
    next = wanted.length === watch.cohort.length ? null : watch.cohort.filter((a) => wanted.includes(a))
  }
  const write = async (q: Queryable) => {
    await q.query(`update delivery.launch_watches set rollout = $3::jsonb where id = $1 and workspace_id = $2`, [watch.id, ctx.workspaceId, next ? JSON.stringify(next) : null])
    await insertMany(q, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'delivery.launch_watches', entity_id: watch.id, verb: 'rollout', before: { accounts: watch.rollout?.length ?? null }, after: { accounts: next?.length ?? null, of: watch.cohort.length } }])
  }
  if ('transaction' in db) await db.transaction(write)
  else await write(db)
  return (await getWatch(db, ctx.workspaceId, launchId))!
}

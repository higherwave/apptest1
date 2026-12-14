// The closed loop's judgement: from what customers said before a launch (the watch's baseline) and what they have said since, one of five verdicts, by fixed rules (no model).
//
//   improving          fewer problem signals than before, and enough was expected that the quiet means something
//   no change          about the same as before
//   worse              clearly more than before
//   too early to tell  the launch is young, or the volume expected is still too small
//   not enough signal  there was too little before launch to compare with, or still too little long after
//
// The principle: silence is not success. "Improving" needs a volume behind it: at the earlier pace, at least IMPROVING_EXPECTED signals should have been heard by now. A launch that
// was never talked about much cannot be shown to have worked, only left unproven.
//
// The cohort (accounts that raised the topic before launch) leads; the topic's share of everything said is the second view and sets the confidence.
import type { Queryable } from './db.js'
import type { Reading } from './launch-measures.js'
import { rulesFor } from './watch-rules.js'
import { addDays, baselineOf, countsBetween, getWatch, reachedAccounts, type Counts, type Watch } from './closed-loop.js'
import { launchTopics, rollUp, type CheckTopic, type LaunchResult } from './topic-verdicts.js'

export type Verdict = 'improving' | 'no_change' | 'worse' | 'too_early' | 'not_enough_signal'
export type Confidence = 'high' | 'medium' | 'low'

/** The numbers the rules use, in one place so they can be shown and later made settings. */
export const RULES = {
  /** Days after the go before any verdict beyond "too early". */
  MIN_DAYS: 14,
  /** What the cohort said before launch, at least, for a comparison to mean anything: signals and distinct accounts. */
  MIN_BASELINE_SIGNALS: 5,
  MIN_BASELINE_ACCOUNTS: 3,
  /** Signals expected (at the earlier pace) or heard, at least, before "no change" or "worse" is said. */
  MIN_VOLUME: 3,
  /** Signals expected at the earlier pace, at least, before "improving" is said. */
  IMPROVING_EXPECTED: 4,
  /** After/before pace: at most this is improving, at least WORSE_RATIO is worse. */
  IMPROVING_RATIO: 0.6,
  WORSE_RATIO: 1.4,
  /** Days a watch is read for after the go. */
  WATCH_DAYS: 180,
  /** A young launch is "too early" (not "not enough signal") until this many days. */
  YOUNG_DAYS: 45,
} as const

/** The numbers the rules use (the defaults are RULES; a workspace may change some of them, see watch-rules.ts). */
export type Rules = { -readonly [K in keyof typeof RULES]: number }

export type Judgement = { verdict: Verdict; confidence: Confidence; reason: string; counts: AfterCounts }
export type AfterCounts = { days: number; cohort: number; topic: number; all: number; cohortAccounts: number; expected: number }

const per30 = (n: number, days: number) => (days > 0 ? (n * 30) / days : 0)
const share = (topic: number, all: number) => (all > 0 ? topic / all : 0)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const round1 = (n: number) => Math.round(n * 10) / 10

/** The verdict for a watch, from the counts before and the counts since. Pure: the same numbers always give the same answer. */
export function judge(baseline: Counts, after: Counts, rules: Rules = RULES): Judgement {
  const R = rules
  const days = after.days
  const expected = round1(per30(baseline.cohort, baseline.days) * (days / 30))
  const counts: AfterCounts = { days, cohort: after.cohort, topic: after.topic, all: after.all, cohortAccounts: after.cohortAccounts, expected }
  const out = (verdict: Verdict, confidence: Confidence, reason: string): Judgement => ({ verdict, confidence, reason, counts })

  if (days < R.MIN_DAYS) return out('too_early', 'low', `The launch is ${plural(days, 'day', 'days')} old. A verdict waits until it is at least ${R.MIN_DAYS} days old.`)
  if (baseline.cohort < R.MIN_BASELINE_SIGNALS || baseline.cohortAccounts < R.MIN_BASELINE_ACCOUNTS) {
    return out('not_enough_signal', 'low', `Before launch, ${plural(baseline.cohortAccounts, 'account', 'accounts')} raised this ${plural(baseline.cohort, 'time', 'times')} in ${baseline.days} days. That is too little to compare with (it takes ${R.MIN_BASELINE_SIGNALS} signals from ${R.MIN_BASELINE_ACCOUNTS} accounts).`)
  }
  const volume = Math.max(expected, after.cohort)
  if (volume < R.MIN_VOLUME) {
    return days < R.YOUNG_DAYS
      ? out('too_early', 'low', `At the earlier pace only about ${expected} signals would be heard by now, too few to tell quiet from improvement. It is ${days} days in.`)
      : out('not_enough_signal', 'low', `Even ${days} days in, the earlier pace would give only about ${expected} signals. There is too little to say whether it worked.`)
  }
  const ratio = expected > 0 ? after.cohort / expected : after.cohort > 0 ? Infinity : 1
  // The second view: the topic's share of everything customers said. It agreeing raises the confidence; disagreeing lowers it.
  const before = share(baseline.topic, baseline.all)
  const now = share(after.topic, after.all)
  const shareFell = now <= before * 0.9
  const shareRose = now >= before * 1.1
  const level = (agrees: boolean): Confidence => {
    const big = volume >= 8 ? 2 : volume >= 5 ? 1 : 0
    const score = big + (agrees ? 1 : -1)
    return score >= 2 ? 'high' : score >= 0 ? 'medium' : 'low'
  }
  const said = `Accounts that raised this before launch have said ${plural(after.cohort, 'thing', 'things')} in ${days} days, against about ${expected} at the earlier pace.`

  if (ratio >= R.WORSE_RATIO && after.cohort >= R.MIN_VOLUME) return out('worse', level(shareRose || now >= before), `${said} It is more than before.`)
  if (ratio <= R.IMPROVING_RATIO) {
    if (expected < R.IMPROVING_EXPECTED) {
      return days < R.YOUNG_DAYS
        ? out('too_early', 'low', `${said} It is quieter, but only about ${expected} signals were expected by now, too few to call it improving. It is ${days} days in.`)
        : out('not_enough_signal', 'low', `${said} It is quieter, but at the earlier pace so few signals were expected that the quiet does not prove it worked.`)
    }
    return out('improving', level(shareFell), `${said} It is quieter.`)
  }
  return out('no_change', level(!shareRose && !shareFell), `${said} About the same.`)
}

export type Check = {
  id: string; checkedOn: string; verdict: Verdict; confidence: Confidence; changed: boolean; counts: AfterCounts; reason: string
  /** The launch's result, rolled up from its topics (the shared verdict); null on checks made before the roll-up, which show `verdict` instead. */
  result: LaunchResult | null
  /** Each topic's own reading on the day, the roll-up's evidence. */
  topics: CheckTopic[]
  /** The verdict and result of the reading before this one; set only on a reading just made. */
  previous?: Verdict | null
  previousResult?: LaunchResult | null
}

/**
 * Whether a reading is worth telling people about: the launch's result moved since the last reading (worked, needs attention, watching). The first reading is not, and
 * neither is the first one with a result after readings without (the roll-up arriving is not news).
 */
export const worthTelling = (c: Pick<Check, 'result' | 'previousResult'>) => !!c.result && !!c.previousResult && c.previousResult !== c.result

/** Whether this reading changed the launch's standing: its result moved. Against a reading made before the roll-up, nothing has moved yet. */
export const changedFrom = (prior: { result: LaunchResult | null } | undefined, result: LaunchResult) => !prior || (prior.result !== null && prior.result !== result)

const toCheck = (r: Record<string, any>): Check => ({ id: r.id, checkedOn: r.checked_on, verdict: r.verdict, confidence: r.confidence, changed: !!r.changed, counts: r.counts, reason: r.reason, result: r.result ?? null, topics: Array.isArray(r.topics) ? r.topics : [] })

/** The readings of a watch, oldest first. */
export async function getChecks(db: Queryable, workspaceId: string, watchId: string): Promise<Check[]> {
  const rows = (await db.query(`select id, to_char(checked_on, 'YYYY-MM-DD') as checked_on, verdict, confidence, changed, counts, reason, result, topics from delivery.launch_watch_checks where workspace_id = $1 and watch_id = $2 order by checked_on`, [workspaceId, watchId])).rows
  return rows.map(toCheck)
}

const todayOf = (now: Date) => now.toISOString().slice(0, 10)
// Readings at 30, 60 and 90 days, and one at 180 when a reading is confirmed (CONFIRMED_AFTER_DAYS) and the watch ends, so the confirmed reading is always taken.
const REVIEW_DAYS = [30, 60, 90, 180]

const AUTO_VERDICT: Record<LaunchResult, Reading['verdict']> = { worked: 'worked', needs_attention: 'needs_attention', watching: 'too_early' }
export const VERDICT_LABEL: Record<Verdict, string> = { improving: 'Improving', no_change: 'No change', worse: 'Worse', too_early: 'Too early to tell', not_enough_signal: 'Not enough signal' }
export const RESULT_LABEL: Record<LaunchResult, string> = { worked: 'Worked', needs_attention: 'Needs attention', watching: 'Still watching' }
const DIRECTION_WORD: Record<CheckTopic['direction'], string> = { better: 'better', unchanged: 'still raised', worse: 'worse', unclear: 'too little said yet' }
/** "Trust in the health score better; Manual reporting still raised." */
export const topicsLine = (topics: CheckTopic[]) => topics.map((t) => `${t.title} ${DIRECTION_WORD[t.direction]}`).join('; ')

/**
 * Puts the reading on the launch's customer-facing measures (feedback and tickets): the verdict sets their status itself, marked automatic. A reading a person made on a measure holds
 * until the verdict changes (they may know something the numbers do not); a changed verdict takes over again, and that change is what is announced. Never throws for one measure.
 */
async function recordAutomatic(db: Queryable, workspaceId: string, watch: Watch, check: Check): Promise<void> {
  const rows = (await db.query(`select id, checkins from delivery.launch_measures where launch_id = $1 and metric_kind in ('feedback', 'tickets')`, [watch.launchId])).rows as { id: string; checkins: Reading[] | null }[]
  for (const m of rows) {
    const all: Reading[] = Array.isArray(m.checkins) ? m.checkins : []
    // The newest reading, a person's or the watch's: if it is a person's and the verdict has not changed, it stands (also when it is dated the same day as this check).
    const latest = all[all.length - 1]
    if (latest && !latest.auto && !check.changed) continue
    const list = all.filter((c) => c.on !== check.checkedOn)
    const result = check.result ?? 'watching'
    list.push({ on: check.checkedOn, value: `${RESULT_LABEL[result]}: ${topicsLine(check.topics) || 'no topics to read'}`, verdict: AUTO_VERDICT[result], note: check.topics.map((t) => `${t.title}: ${t.reason}`).join(' ') || check.reason, auto: true })
    list.sort((a, b) => a.on.localeCompare(b.on))
    await db.query(`update delivery.launch_measures set checkins = $2::jsonb where id = $1 and workspace_id = $3`, [m.id, JSON.stringify(list.slice(-60)), workspaceId])
  }
}

/** Reads one watch as of `today` and keeps the reading. A day already read is replaced (the counts may have moved). Returns the reading. */
export async function checkWatch(db: Queryable, workspaceId: string, watch: Watch, today: string): Promise<Check> {
  const days = Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${watch.startedOn}T00:00:00Z`)) / 86_400_000))
  // The topics are followed to where they are now (a merged topic's signals live in the one it became).
  const after = await countsBetween(db, workspaceId, watch.topics.map((t) => t.id), reachedAccounts(watch), watch.startedOn, addDays(today, 1), watch.scope === 'words' ? watch.words : null)
  const rules = await rulesFor(db, workspaceId)
  const j = judge(await baselineOf(db, workspaceId, watch), { ...after, days }, rules)
  // The result is the roll-up of the topics, each read on its own (server/topic-verdicts.ts). The launch-level verdict above is kept beside it as history.
  const topics = await launchTopics(db, workspaceId, watch, today, rules)
  const result = rollUp(topics)
  const prior = (await db.query(`select verdict, result from delivery.launch_watch_checks where watch_id = $1 and checked_on < $2::date order by checked_on desc limit 1`, [watch.id, today])).rows[0] as { verdict: Verdict; result: LaunchResult | null } | undefined
  const changed = changedFrom(prior, result)
  const row = (
    await db.query(
      `insert into delivery.launch_watch_checks (workspace_id, watch_id, checked_on, verdict, confidence, changed, counts, reason, result, topics) values ($1, $2, $3::date, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb)
       on conflict (watch_id, checked_on) do update set verdict = excluded.verdict, confidence = excluded.confidence, changed = excluded.changed, counts = excluded.counts, reason = excluded.reason, result = excluded.result, topics = excluded.topics
       returning id`,
      [workspaceId, watch.id, today, j.verdict, j.confidence, changed, JSON.stringify(j.counts), j.reason, result, JSON.stringify(topics)],
    )
  ).rows[0]
  const check: Check = { id: row.id, checkedOn: today, verdict: j.verdict, confidence: j.confidence, changed, counts: j.counts, reason: j.reason, result, topics, previous: prior?.verdict ?? null, previousResult: prior?.result ?? null }
  await recordAutomatic(db, workspaceId, watch, check)
  return check
}

/** True when the watch is due a reading on `today`: it has none, the last is a week old, or a 30, 60 or 90 day review point has passed since the last. Stops after WATCH_DAYS. */
export function due(watch: Pick<Watch, 'startedOn'>, lastChecked: string | null, today: string): boolean {
  if (today > addDays(watch.startedOn, RULES.WATCH_DAYS)) return false
  if (!lastChecked) return true
  if (addDays(lastChecked, 7) <= today) return true
  return REVIEW_DAYS.some((d) => addDays(watch.startedOn, d) <= today && addDays(watch.startedOn, d) > lastChecked)
}

/** Reads every watch of the workspace that is due. Returns the readings made, with the launch each belongs to. */
export async function checkWatches(db: Queryable, workspaceId: string, now: Date = new Date()): Promise<{ launchId: string; check: Check }[]> {
  const today = todayOf(now)
  const rows = (
    await db.query(
      `select w.launch_id, last.checked_on as last, last.result is null and last.checked_on is not null as before_rollup
         from delivery.launch_watches w
         left join lateral (select to_char(c.checked_on, 'YYYY-MM-DD') as checked_on, c.result from delivery.launch_watch_checks c where c.watch_id = w.id order by c.checked_on desc limit 1) last on true
        where w.workspace_id = $1`,
      [workspaceId],
    )
  ).rows as { launch_id: string; last: string | null; before_rollup: boolean }[]
  const out: { launchId: string; check: Check }[] = []
  for (const r of rows) {
    const watch = await getWatch(db, workspaceId, r.launch_id)
    // A watch whose latest reading predates the roll-up is read again at once (once), so every launch shows its result without waiting a week.
    if (!watch || !(due(watch, r.last, today) || (r.before_rollup && today <= addDays(watch.startedOn, RULES.WATCH_DAYS)))) continue
    out.push({ launchId: r.launch_id, check: await checkWatch(db, workspaceId, watch, today) })
  }
  return out
}

/** Whether a launch's latest reading lets it count as a case study: no roll-up yet (measures decide alone), or worked with every topic better and confirmed. Pure. */
export const provenByTopics = (latest: { result: LaunchResult | null; topics: Pick<CheckTopic, 'direction' | 'confidence'>[] } | null | undefined) =>
  !latest?.result || (latest.result === 'worked' && latest.topics.every((t) => t.direction === 'better' && t.confidence === 'confirmed'))

/** The projects among `projectIds` whose launch's latest reading is not yet proven by its topics (see provenByTopics). */
export async function unprovenProjects(db: Queryable, workspaceId: string, projectIds: string[]): Promise<Set<string>> {
  if (!projectIds.length) return new Set()
  const rows = (
    await db.query(
      `select distinct on (w.launch_id) w.project_id, c.result, c.topics
         from delivery.launch_watches w join delivery.launch_watch_checks c on c.watch_id = w.id
        where w.workspace_id = $1 and w.project_id = any($2::uuid[]) order by w.launch_id, c.checked_on desc`,
      [workspaceId, projectIds],
    )
  ).rows
  return new Set(rows.filter((r) => !provenByTopics({ result: r.result ?? null, topics: Array.isArray(r.topics) ? r.topics : [] })).map((r) => r.project_id as string))
}

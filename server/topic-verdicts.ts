// What customers say about each topic since a launch addressed it, topic by topic (decided 2026-12-12). A launch can address several topics, and one that worked must not hide
// one that did not, so every topic is judged on its own: the accounts that raised THAT topic before the go, what they said in the BASELINE_DAYS before it and what they have
// said since, read by the same rules as the launch's own verdict (judge in closed-loop-verdict.ts). Nothing is stored: it is worked out from the signals each time, so a topic
// that customers start raising again comes back by itself.
//
// What it does to the topic's place in Pulse (the one ranked list both tabs show):
//   watching      too early, or not enough said to tell: keeps its rank, tagged "Launched · watching"
//   still_raised  no change: keeps its full rank
//   worse         counts WORSE_WEIGHT times, so it moves up
//   improving     counts IMPROVING_WEIGHT, so it moves down
//   resolved      improving at the RESOLVED_AFTER_DAYS review and still improving now: goes to the end of the list (out of Top Priorities while others remain)
// Readings stop WATCH_DAYS after the go; the topic keeps the state it had then.
//
// The shared verdict (step 2, decided 2026-12-13): each channel a topic is heard in is its own source, read by the same rules on that channel's signals alone, so a topic
// heard in two channels that disagree says so. Over all of them the topic has a direction (better, unchanged, worse, unclear) and a confidence (too early, early signal,
// or confirmed once CONFIRMED_AFTER_DAYS have passed since the go: time to value at the right scale can take a couple of releases, decided 2026-12-14). The hourly run records each topic's reading once a day (core.topic_verdict_days) so its history can be shown.
import type { Queryable } from './db.js'
import { addDays, aboutWords, BASELINE_DAYS, problemSignals, type Counts, type SignalRow, type WatchedTopic } from './closed-loop.js'
import { judge, RULES, type Rules, type Verdict } from './closed-loop-verdict.js'
import { rulesFor } from './watch-rules.js'

export type TopicStatus = 'watching' | 'still_raised' | 'worse' | 'improving' | 'resolved'
export type Direction = 'better' | 'unchanged' | 'worse' | 'unclear'
export type VerdictConfidence = 'too_early' | 'early' | 'confirmed'
/** One channel's own reading of a topic. */
export type SourceReading = { channel: string; direction: Direction; reason: string }
export type TopicReading = {
  verdict: Verdict; status: TopicStatus; reason: string; direction: Direction; confidence: VerdictConfidence; sources: SourceReading[]; disagree: boolean
  /** Solved: better and confirmed, agreed by at least two sources, one of them direct customer feedback, and no source worse (see isSolved). */
  solved: boolean
}

/** Channels where customers speak for themselves (decided 2026-12-13): call notes, Slack and Salesforce opportunity notes. HubSpot tickets are operational. */
export const DIRECT_CHANNELS: readonly string[] = ['call_notes', 'slack', 'salesforce']
/** How many sources must say better before a topic is solved. */
export const SOLVED_SOURCES = 2

/**
 * Solved (step 2 slice 4): still quieter at the 90-day review (status resolved) and confirmed at CONFIRMED_AFTER_DAYS, at least SOLVED_SOURCES sources say better, at least one of them direct
 * customer feedback, and none says worse. Silence is not success: a source with too little to judge does not count either way. Pure.
 */
export function isSolved(r: Pick<TopicReading, 'status' | 'confidence' | 'sources'>): boolean {
  const better = r.sources.filter((s) => s.direction === 'better')
  return r.status === 'resolved' && r.confidence === 'confirmed' && better.length >= SOLVED_SOURCES && better.some((s) => DIRECT_CHANNELS.includes(s.channel)) && !r.sources.some((s) => s.direction === 'worse')
}

export const directionOf = (v: Verdict): Direction => (v === 'improving' ? 'better' : v === 'no_change' ? 'unchanged' : v === 'worse' ? 'worse' : 'unclear')

export const RESOLVED_AFTER_DAYS = 90
/** A reading is confirmed (and a topic can be solved, and a launch's "still raised" needs attention) only this long after the go, decided 2026-12-14: customers need time to
 * upgrade, adopt, engage and find value, so 90 days is an early signal. Readings still come at 30, 60 and 90 days, and "better at 90 days" stays the provisional tag. */
export const CONFIRMED_AFTER_DAYS = 180
export const WORSE_WEIGHT = 1.5
export const IMPROVING_WEIGHT = 0.5
/** How much a topic's score counts toward its rank, by what customers say since the launch. */
export const PRIORITY_WEIGHT: Record<TopicStatus, number> = { watching: 1, still_raised: 1, worse: WORSE_WEIGHT, improving: IMPROVING_WEIGHT, resolved: IMPROVING_WEIGHT }

/** The watch fields a topic's reading needs. */
export type WatchLike = { startedOn: string; topics: WatchedTopic[]; scope: string; words: string[]; rollout: string[] | null; /** The launch, so its measures can be read as a source; absent in the pure tests. */ launchId?: string }

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** One topic of a watch, judged on its own, overall and channel by channel. Pure: the signals are given. */
export function readTopic(rows: SignalRow[], watch: WatchLike, topicId: string, today: string, rules: Rules = RULES): TopicReading {
  const all = judgeTopic(rows, watch, topicId, today, rules)
  const go = watch.startedOn
  const end = today < addDays(go, rules.WATCH_DAYS) ? today : addDays(go, rules.WATCH_DAYS)
  const channels = [...new Set(rows.filter((r) => r.topicId === topicId && r.channel).map((r) => r.channel as string))].sort()
  const sources = channels.map((channel) => {
    const own = judgeTopic(rows.filter((r) => r.channel === channel), watch, topicId, today, rules)
    return { channel, direction: directionOf(own.verdict), reason: own.reason }
  })
  const heard = new Set(sources.map((s) => s.direction).filter((d) => d !== 'unclear'))
  const confidence: VerdictConfidence = all.verdict === 'too_early' ? 'too_early' : daysBetween(go, end) >= CONFIRMED_AFTER_DAYS ? 'confirmed' : 'early'
  const reading = { ...all, direction: directionOf(all.verdict), confidence, sources, disagree: heard.size > 1 }
  return { ...reading, solved: isSolved(reading) }
}

function judgeTopic(rows: SignalRow[], watch: WatchLike, topicId: string, today: string, rules: Rules): { verdict: Verdict; status: TopicStatus; reason: string } {
  const go = watch.startedOn
  const words = watch.scope === 'words' && watch.words.length ? watch.words : null
  const mine = rows.filter((r) => r.topicId === topicId && (!words || aboutWords(r.body, words)))
  const raisedBefore = new Set(mine.filter((r) => r.on < go && r.account).map((r) => r.account as string))
  const cohort = watch.rollout ? new Set([...raisedBefore].filter((a) => watch.rollout!.includes(a))) : raisedBefore
  const counts = (from: string, to: string): Counts => {
    const inWindow = (r: SignalRow) => r.on >= from && r.on < to
    const topic = mine.filter(inWindow)
    const fromCohort = topic.filter((r) => r.account && cohort.has(r.account))
    return { days: daysBetween(from, to), from, to, cohort: fromCohort.length, topic: topic.length, all: rows.filter((r) => r.topicId && inWindow(r)).length, cohortAccounts: new Set(fromCohort.map((r) => r.account)).size }
  }
  const baseline = counts(addDays(go, -BASELINE_DAYS), go)
  const end = today < addDays(go, rules.WATCH_DAYS) ? today : addDays(go, rules.WATCH_DAYS)
  const now = judge(baseline, { ...counts(go, addDays(end, 1)), days: Math.max(0, daysBetween(go, end)) }, rules)
  const at90 = daysBetween(go, end) >= RESOLVED_AFTER_DAYS ? judge(baseline, { ...counts(go, addDays(go, RESOLVED_AFTER_DAYS + 1)), days: RESOLVED_AFTER_DAYS }, rules) : null
  const status: TopicStatus =
    now.verdict === 'improving' ? (at90?.verdict === 'improving' ? 'resolved' : 'improving') : now.verdict === 'no_change' ? 'still_raised' : now.verdict === 'worse' ? 'worse' : 'watching'
  return { verdict: now.verdict, status, reason: now.reason }
}

/** Every watched topic of the workspace, read as of `today`. A topic watched by more than one launch is read for the latest. */
export async function topicReadings(db: Queryable, workspaceId: string, watches: (WatchLike & { launchId: string })[], today: string): Promise<Map<string, TopicReading & { launchId: string }>> {
  const out = new Map<string, TopicReading & { launchId: string }>()
  if (!watches.length) return out
  const rows = await problemSignals(db, workspaceId, '1970-01-01', addDays(today, 1))
  const rules = await rulesFor(db, workspaceId)
  const measures = await launchMeasureSources(db, workspaceId, watches.map((w) => w.launchId))
  for (const w of [...watches].sort((a, b) => a.startedOn.localeCompare(b.startedOn))) {
    for (const t of w.topics) out.set(t.id, { ...withSource(readTopic(rows, w, t.id, today, rules), measures.get(w.launchId)), launchId: w.launchId })
  }
  return out
}

/**
 * Records today's reading of every watched topic, once a day (a second run the same day rewrites that day's row, so the row is the day's latest reading).
 * Run from the hourly closed loop. Returns how many topics were recorded.
 */
export async function recordTopicVerdicts(db: Queryable, workspaceId: string, today: string): Promise<number> {
  const readings = await currentTopicVerdicts(db, workspaceId, today)
  for (const [topicId, r] of readings) {
    await db.query(
      `insert into core.topic_verdict_days (workspace_id, topic_id, launch_id, on_day, direction, confidence, status, disagree, sources, solved)
       values ($1, $2, $3, $4::date, $5, $6, $7, $8, $9::jsonb, $10)
       on conflict (workspace_id, topic_id, on_day) do update set launch_id = excluded.launch_id, direction = excluded.direction, confidence = excluded.confidence, status = excluded.status, disagree = excluded.disagree, sources = excluded.sources, solved = excluded.solved, recorded_at = now()`,
      [workspaceId, topicId, r.launchId, today, r.direction, r.confidence, r.status, r.disagree, JSON.stringify(r.sources), r.solved],
    )
  }
  return readings.size
}

export type VerdictDay = { on: string; direction: Direction; confidence: VerdictConfidence; disagree: boolean }
/** A topic's recorded readings, oldest first. */
export async function verdictHistory(db: Queryable, workspaceId: string, topicId: string): Promise<VerdictDay[]> {
  const rows = (
    await db.query(`select to_char(on_day, 'YYYY-MM-DD') as on_day, direction, confidence, disagree from core.topic_verdict_days where workspace_id = $1 and topic_id = $2 order by on_day`, [workspaceId, topicId])
  ).rows
  return rows.map((r) => ({ on: r.on_day as string, direction: r.direction as Direction, confidence: r.confidence as VerdictConfidence, disagree: !!r.disagree }))
}

// The launch roll-up (step 2 slice 2, decided 2026-12-13): a launch's result is read from its topics, so Pulse and Resonance cannot disagree.
export type LaunchResult = 'worked' | 'needs_attention' | 'watching'
/** One topic's reading as a launch check keeps it. */
export type CheckTopic = { id: string; title: string; direction: Direction; confidence: VerdictConfidence; status: TopicStatus; reason: string; disagree: boolean }

/** Worked when every topic is better; needs attention when any is worse, or still raised once confirmed; otherwise still being watched. No topics: watching. Pure. */
export function rollUp(topics: Pick<CheckTopic, 'direction' | 'confidence'>[]): LaunchResult {
  if (!topics.length) return 'watching'
  if (topics.some((t) => t.direction === 'worse' || (t.direction === 'unchanged' && t.confidence === 'confirmed'))) return 'needs_attention'
  if (topics.every((t) => t.direction === 'better')) return 'worked'
  return 'watching'
}

/** Each topic of one watch read as of `today`, for that watch (a topic shared with a later launch is still read from this launch's go). */
export async function launchTopics(db: Queryable, workspaceId: string, watch: WatchLike, today: string, rules?: Rules): Promise<CheckTopic[]> {
  if (!watch.topics.length) return []
  const rows = await problemSignals(db, workspaceId, addDays(watch.startedOn, -BASELINE_DAYS), addDays(today, 1))
  const r = rules ?? (await rulesFor(db, workspaceId))
  const measure = watch.launchId ? (await launchMeasureSources(db, workspaceId, [watch.launchId])).get(watch.launchId) : undefined
  return watch.topics.map((t) => {
    const x = withSource(readTopic(rows, watch, t.id, today, r), measure)
    return { id: t.id, title: t.title, direction: x.direction, confidence: x.confidence, status: x.status, reason: x.reason, disagree: x.disagree }
  })
}

/**
 * Every watched topic's verdict now: the one reading Pulse, the Customer topics card and Platform Insights all show (step 2 slice 3), so the apps cannot disagree.
 * A topic watched by more than one launch is read for the latest. No watches: an empty map, and no signals are read.
 */
export async function currentTopicVerdicts(db: Queryable, workspaceId: string, today: string): Promise<Map<string, TopicReading & { launchId: string }>> {
  const watches = (
    await db.query(`select launch_id, topics, to_char(started_on, 'YYYY-MM-DD') as started_on, scope, words, rollout from delivery.launch_watches where workspace_id = $1`, [workspaceId])
  ).rows
  return topicReadings(db, workspaceId, watches.map((w) => ({ launchId: w.launch_id, startedOn: w.started_on, topics: w.topics ?? [], scope: w.scope ?? 'topic', words: w.words ?? [], rollout: Array.isArray(w.rollout) ? w.rollout : null })), today)
}

/** What a theme's status becomes from the topics it covers that are being watched: worked, needs attention, or (still watching) too early. Null when none is watched. Pure. */
export function themeStatusFromTopics(readings: Pick<TopicReading, 'direction' | 'confidence'>[]): 'worked' | 'needs_attention' | 'too_early' | null {
  if (!readings.length) return null
  const r = rollUp(readings)
  return r === 'watching' ? 'too_early' : r
}

/**
 * Since when each solved topic has been solved without a break: the first day of its latest run of solved days in the daily record. A topic solved now but not yet
 * recorded (the hourly run has not reached today) is solved since `today`. Only topics in `solvedNow` are answered.
 */
export async function solvedSince(db: Queryable, workspaceId: string, solvedNow: string[], today: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!solvedNow.length) return out
  const rows = (
    await db.query(
      `select topic_id, to_char(min(on_day), 'YYYY-MM-DD') as since from core.topic_verdict_days d
        where workspace_id = $1 and topic_id = any($2::text[]) and solved
          and on_day > coalesce((select max(n.on_day) from core.topic_verdict_days n where n.workspace_id = d.workspace_id and n.topic_id = d.topic_id and not n.solved), '-infinity'::date)
        group by topic_id`,
      [workspaceId, solvedNow],
    )
  ).rows as { topic_id: string; since: string }[]
  for (const id of solvedNow) out.set(id, rows.find((r) => r.topic_id === id)?.since ?? today)
  return out
}

// People's own readings as a source (step 2 slice 5, 2026-12-14). The measures a launch's team records ("worked", "needs attention", "too early") are one operational
// source for every topic the launch addresses, since a measure is about the release as a whole. Only readings a person made count: the watch's own automatic readings
// (auto) would feed the verdict back into itself. The topic's direction still comes from what customers say; this source can agree (and be one of the two a topic needs
// to be solved, never the direct one) or disagree (shown, and it stops "solved").
export const MEASURES_SOURCE = 'launch_measures'
type MeasureReading = { on: string; verdict: string; auto?: boolean }

/** One launch's measures as a source: each measure's newest reading by a person; any needs attention is worse, else any worked is better, else unclear. Null with none. Pure. */
export function measureSource(measures: MeasureReading[][]): SourceReading | null {
  const latest = measures.map((m) => m.filter((r) => !r.auto).sort((a, b) => a.on.localeCompare(b.on)).at(-1)).filter((r): r is MeasureReading => !!r)
  if (!latest.length) return null
  const n = (v: string) => latest.filter((r) => r.verdict === v).length
  const plural = (k: number) => `${k} ${k === 1 ? 'measure' : 'measures'}`
  if (n('needs_attention')) return { channel: MEASURES_SOURCE, direction: 'worse', reason: `The team recorded ${plural(n('needs_attention'))} as needing attention.` }
  if (n('worked')) return { channel: MEASURES_SOURCE, direction: 'better', reason: `The team recorded ${plural(n('worked'))} as worked.` }
  if (n('on_target')) return { channel: MEASURES_SOURCE, direction: 'unclear', reason: `The team has ${plural(n('on_target'))} on target; too early to call it worked.` }
  return { channel: MEASURES_SOURCE, direction: 'unclear', reason: 'The team has recorded only "too early" so far.' }
}

/** Adds a source to a reading and works out again whether its sources disagree and whether it is solved. The direction is unchanged. Pure. */
export function withSource<R extends TopicReading>(r: R, extra: SourceReading | null | undefined): R {
  if (!extra) return r
  const sources = [...r.sources, extra]
  const heard = new Set(sources.map((s) => s.direction).filter((d) => d !== 'unclear'))
  const next = { ...r, sources, disagree: heard.size > 1 }
  return { ...next, solved: isSolved(next) }
}

/** Each launch's measures as a source, for the launches that have a reading by a person. */
export async function launchMeasureSources(db: Queryable, workspaceId: string, launchIds: string[]): Promise<Map<string, SourceReading>> {
  const out = new Map<string, SourceReading>()
  if (!launchIds.length) return out
  const rows = (await db.query(`select launch_id, checkins from delivery.launch_measures where workspace_id = $1 and launch_id = any($2::uuid[])`, [workspaceId, launchIds])).rows as { launch_id: string; checkins: MeasureReading[] | null }[]
  const byLaunch = new Map<string, MeasureReading[][]>()
  for (const r of rows) byLaunch.set(r.launch_id, [...(byLaunch.get(r.launch_id) ?? []), Array.isArray(r.checkins) ? r.checkins : []])
  for (const [id, measures] of byLaunch) {
    const src = measureSource(measures)
    if (src) out.set(id, src)
  }
  return out
}

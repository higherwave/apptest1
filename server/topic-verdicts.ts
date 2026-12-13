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
import type { Queryable } from './db.js'
import { addDays, aboutWords, BASELINE_DAYS, problemSignals, type Counts, type SignalRow, type WatchedTopic } from './closed-loop.js'
import { judge, RULES, type Rules, type Verdict } from './closed-loop-verdict.js'
import { rulesFor } from './watch-rules.js'

export type TopicStatus = 'watching' | 'still_raised' | 'worse' | 'improving' | 'resolved'
export type TopicReading = { verdict: Verdict; status: TopicStatus; reason: string }

export const RESOLVED_AFTER_DAYS = 90
export const WORSE_WEIGHT = 1.5
export const IMPROVING_WEIGHT = 0.5
/** How much a topic's score counts toward its rank, by what customers say since the launch. */
export const PRIORITY_WEIGHT: Record<TopicStatus, number> = { watching: 1, still_raised: 1, worse: WORSE_WEIGHT, improving: IMPROVING_WEIGHT, resolved: IMPROVING_WEIGHT }

/** The watch fields a topic's reading needs. */
export type WatchLike = { startedOn: string; topics: WatchedTopic[]; scope: string; words: string[]; rollout: string[] | null }

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** One topic of a watch, judged on its own. Pure: the signals are given. */
export function readTopic(rows: SignalRow[], watch: WatchLike, topicId: string, today: string, rules: Rules = RULES): TopicReading {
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
  for (const w of [...watches].sort((a, b) => a.startedOn.localeCompare(b.startedOn))) {
    for (const t of w.topics) out.set(t.id, { ...readTopic(rows, w, t.id, today, rules), launchId: w.launchId })
  }
  return out
}

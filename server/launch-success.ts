// "How will we know it worked?": a launch's expectations. It gathers what is already known (the goals from the product brief), the launch's own measures (a short
// rolled-up list, set here until the final decision is a go), and when to look: 30, 60 and 90 days after that final approval. Measures are not kept by requirement;
// a measure may name the requirements it covers, as context.
import type { Queryable } from './db.js'
import { launchForSystem } from './launches.js'
import { baselineOf, getWatch, reachedAccounts, type WatchedTopic, type Counts } from './closed-loop.js'
import { normalizeAccount } from './pulse-accounts.js'
import { watchArr, type WatchArr } from './watch-arr.js'
import { getChecks, type Check } from './closed-loop-verdict.js'
import { getLaunchMeasures, measuresLocked, type LaunchMeasure } from './launch-measures.js'

export type ReviewPoint = { key: string; label: string; days: number; on: string | null }
export type LaunchSuccess = {
  published: boolean
  projectId: string
  problem: string | null
  goals: string[] | null
  /** The launch's expectations: a short list, and the version a save is checked against. */
  measures: LaunchMeasure[]
  measuresVersion: number
  /** True once the final decision is a go: the expectations are fixed. */
  locked: boolean
  /** The day the final decision was a go, when the clock for the review points started; null before that. */
  approvedOn: string | null
  reviewPoints: ReviewPoint[]
  reviewer: string | null
  /** What customers say about the topics the launch came from (rules, no model); null when it did not come from Pulse topics or has no go. */
  watch: LaunchWatchView | null
}
export type LaunchWatchView = { startedOn: string; topics: WatchedTopic[]; cohortAccounts: number; /** The revenue behind the accounts, only for people who may see Conversational Intelligence's ARR and only when ARR has been copied from Salesforce. */ arr: WatchArr | null; /** Every account that raised the problem before launch, each with the name as people wrote it. */ cohort: { id: string; name: string }[]; /** The ids of the accounts that have the release when it did not reach all of them; null: everyone. */ reached: string[] | null; baseline: Counts; latest: Check | null; history: Check[]; /** What is watched: the whole topic, or only the signals that use the words of the release's requirements (and those words). */ scope: 'topic' | 'words'; words: string[]; /** Other launches watching one of the same topics: what customers say is then shared between them. */ others: { launchId: string; launchName: string; startedOn: string }[] }

/** Each normalised account name with the way people wrote it in the signals (the commonest spelling), for showing; sorted by name. */
async function accountNames(db: Queryable, workspaceId: string, ids: string[]): Promise<{ id: string; name: string }[]> {
  const seen = new Map<string, Map<string, number>>()
  for (const r of (await db.query(`select account, count(*)::int as n from core.pulse_signals where workspace_id = $1 and account is not null group by account`, [workspaceId])).rows) {
    const id = normalizeAccount(String(r.account))
    if (!ids.includes(id)) continue
    const m = seen.get(id) ?? new Map<string, number>()
    m.set(String(r.account), (m.get(String(r.account)) ?? 0) + Number(r.n))
    seen.set(id, m)
  }
  return ids
    .map((id) => ({ id, name: [...(seen.get(id) ?? new Map([[id, 1]])).entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0] }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

const POINTS = [
  { key: 'd30', label: '30 days', days: 30 },
  { key: 'd60', label: '60 days', days: 60 },
  { key: 'd90', label: '90 days', days: 90 },
]

const addDays = (day: string, days: number) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The success view of one launch, or null when the launch is not there. Not for an external approver (the caller refuses them). */
export async function launchSuccess(db: Queryable, workspaceId: string, launchId: string, opts: { arr?: boolean } = {}): Promise<LaunchSuccess | null> {
  const launch = await launchForSystem(db, workspaceId, launchId, { withBrief: true })
  if (!launch) return null
  const locked = measuresLocked(launch.summary.state)
  const approvedOn = locked
    ? ((await db.query(`select to_char(answered_at at time zone 'UTC', 'YYYY-MM-DD') as day from delivery.launch_approval_answers where launch_id = $1 and step = 'final_decision' order by answered_at desc limit 1`, [launchId])).rows[0]?.day ?? null)
    : null
  const { version, items } = await getLaunchMeasures(db, launchId)
  const w = await getWatch(db, workspaceId, launchId)
  const history = w ? await getChecks(db, workspaceId, w.id) : []
  const others = w
    ? (
        await db.query(
          `select w2.launch_id, l.name, to_char(w2.started_on, 'YYYY-MM-DD') as started_on from delivery.launch_watches w2 join delivery.launches l on l.id = w2.launch_id
            where w2.workspace_id = $1 and w2.launch_id <> $2 and exists (select 1 from jsonb_array_elements(w2.topics) t where t->>'id' = any($3::text[])) order by w2.started_on`,
          [workspaceId, launchId, w.topics.map((t) => t.id)],
        )
      ).rows.map((r) => ({ launchId: r.launch_id as string, launchName: r.name as string, startedOn: r.started_on as string }))
    : []
  const watch: LaunchWatchView | null = w ? { startedOn: w.startedOn, topics: w.topics, cohortAccounts: reachedAccounts(w).length, arr: opts.arr ? await watchArr(db, workspaceId, w, new Date().toISOString().slice(0, 10)) : null, cohort: await accountNames(db, workspaceId, w.cohort), reached: w.rollout ? reachedAccounts(w) : null, baseline: await baselineOf(db, workspaceId, w), latest: history[history.length - 1] ?? null, history, scope: w.scope, words: w.scope === 'words' ? w.words.slice(0, 12) : [], others } : null
  return {
    published: launch.brief.published,
    projectId: launch.projectId,
    problem: launch.brief.problem,
    goals: launch.brief.goals,
    measures: items,
    measuresVersion: version,
    locked,
    approvedOn,
    reviewPoints: POINTS.map((p) => ({ ...p, on: approvedOn ? addDays(approvedOn, p.days) : null })),
    reviewer: launch.createdBy?.name ?? null,
    watch,
  }
}

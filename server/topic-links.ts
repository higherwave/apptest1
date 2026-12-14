// Which Pulse topics a project is about. A link exists when Pulse started the project from the topic ('started_from'), when a person adds one ('added'), or when the system
// finds one by the words the project and the topic share ('inferred', a SUGGESTION). Nothing here blocks anyone: a person can start a project from a clean study and still have it
// connected, and can confirm or remove any suggestion.
//
// What counts (for the watch, for "projects started from it", for the flag on a topic): a confirmed link, or a suggestion strong enough (STRONG) that a person would almost surely agree.
// A weaker suggestion is shown, never counted, until someone confirms it. A removed link is never counted and never suggested again. Rules only (word overlap): no model, no cost.
import { createHash } from 'node:crypto'
import type { RequestContext } from './context.js'
import type { Env, Queryable } from './db.js'
import { terms } from './pulse-topics.js'
import { callAi, getProvider, type Ai, type AiProvider } from './ai.js'
import { LINK_PROMPT_VERSION, linkStrength, MAX_CANDIDATES, SAMPLES_PER_TOPIC, type LinkInput } from './ai-topic-links.js'

/** A suggestion at least this good counts without a person's confirmation; a weaker one waits for it. */
export const STRONG = 0.7
/** A match worse than this is not even suggested. */
export const MIN_SUGGEST = 0.35

/** The SQL condition for "this link counts", on a table aliased `k`. A suggestion made after the launch's go never counts by itself (slice 5): a person confirms it. */
export const COUNTS_SQL = `(k.state = 'confirmed' or (k.state = 'suggested' and k.strength >= ${STRONG} and not k.after_launch))`

export type LinkState = 'confirmed' | 'suggested' | 'removed'
export type LinkOrigin = 'started_from' | 'inferred' | 'added'
export type TopicLink = { id: string; topicId: string; title: string; origin: LinkOrigin; state: LinkState; strength: number | null; reason: string | null; signals: number; counts: boolean; /** Linked after the launch's go. */ afterLaunch: boolean }
export type TopicChoice = { id: string; title: string; signals: number }
export type TopicLinks = { links: TopicLink[]; available: TopicChoice[]; /** True once the launch's watch has started: a link made from then on is marked as after launch and counts only when a person makes or confirms it. */ locked: boolean }

const pulseEnabled = async (db: Queryable, workspaceId: string) => !!(await db.query(`select enabled from core.workspace_features where workspace_id = $1 and feature = 'pulse'`, [workspaceId])).rows[0]?.enabled

/** Removing the last topic a launched project is watched on would leave nothing to judge it by. */
export class LastWatchedTopic extends Error {}
export class UnknownTopic extends Error {}

/** Whether a link counts, from its state and strength. The same rule as COUNTS_SQL. */
export const counts = (l: { state: LinkState; strength: number | null; afterLaunch?: boolean }) => l.state === 'confirmed' || (l.state === 'suggested' && (l.strength ?? 0) >= STRONG && !l.afterLaunch)

/**
 * How well a topic fits a project, from the words in the project's text and the topic's title and signals. `strength` is 60% how much of the topic's title the project uses and 40% how many
 * words that at least two of the topic's signals use are also in the project (five is full marks). Pure, so the tests can read it.
 */
export function scoreTopic(project: Set<string>, topic: { title: string; bodies: string[] }): { strength: number; shared: string[] } {
  const title = [...new Set(terms(topic.title))]
  const titleHits = title.filter((w) => project.has(w))
  const coverage = title.length ? titleHits.length / title.length : 0
  const uses = new Map<string, number>()
  for (const body of topic.bodies) for (const w of new Set(terms(body))) uses.set(w, (uses.get(w) ?? 0) + 1)
  const sharedBody = [...uses.entries()].filter(([w, n]) => n >= 2 && project.has(w)).map(([w]) => w)
  const strength = Math.round((0.6 * coverage + 0.4 * Math.min(1, sharedBody.length / 5)) * 1000) / 1000
  // A match on the body words alone, with no word of the title, is too loose to suggest.
  if (!titleHits.length) return { strength: Math.min(strength, MIN_SUGGEST - 0.01), shared: sharedBody.slice(0, 6) }
  return { strength, shared: [...new Set([...titleHits, ...sharedBody])].slice(0, 6) }
}

/** What a project says it is about: its name, what it is testing and expecting, the titles of its themes, and its published requirements. Null when there is no such project. */
export async function projectText(db: Queryable, workspaceId: string, projectId: string): Promise<{ name: string; about: string[] } | null> {
  const parts: string[] = []
  const p = (await db.query(`select name from core.projects where id = $1 and workspace_id = $2`, [projectId, workspaceId])).rows[0]
  if (!p) return null
  const study = (await db.query(`select what_testing, outcomes from research.studies where project_id = $1`, [projectId])).rows[0]
  if (study) parts.push(study.what_testing ?? '', ...((study.outcomes ?? []) as string[]))
  for (const t of (await db.query(`select title, description from research.themes where project_id = $1`, [projectId])).rows) parts.push(t.title, t.description ?? '')
  const spec = (await db.query(`select id from delivery.specs where project_id = $1 and status = 'published' order by published_at desc limit 1`, [projectId])).rows[0]
  if (spec) for (const s of (await db.query(`select title, summary from delivery.stories where spec_id = $1 and kind = 'requirement'`, [spec.id])).rows) parts.push(s.title, s.summary ?? '')
  return { name: p.name as string, about: parts.filter((x) => x && x.trim()) }
}

/** The words that describe a project (projectText as words). */
export async function projectTerms(db: Queryable, workspaceId: string, projectId: string): Promise<Set<string>> {
  const text = await projectText(db, workspaceId, projectId)
  return text ? new Set(terms([text.name, ...text.about].join(' \n '))) : new Set()
}

export type TopicRow = { id: string; title: string; bodies: string[] }
export const liveTopics = async (db: Queryable, workspaceId: string): Promise<TopicRow[]> => {
  const topics = (await db.query(`select id, title from core.pulse_topics where workspace_id = $1 and status = 'active' order by created_at`, [workspaceId])).rows as { id: string; title: string }[]
  const bodies = new Map<string, string[]>()
  for (const r of (await db.query(`select ts.topic_id, s.body from core.pulse_topic_signals ts join core.pulse_signals s on s.id = ts.signal_id where ts.workspace_id = $1 and s.status = 'kept' order by s.occurred_on desc, s.id`, [workspaceId])).rows) bodies.set(r.topic_id, [...(bodies.get(r.topic_id) ?? []), r.body])
  return topics.map((t) => ({ ...t, bodies: bodies.get(t.id) ?? [] })).filter((t) => t.bodies.length > 0)
}

/**
 * Finds the topics a project is about and records them as suggestions. A confirmed, added or removed link is never touched; a suggestion is brought up to date, and one that no longer fits is
 * dropped. Does nothing when Pulse is off.
 */
export async function inferTopicLinks(db: Queryable, workspaceId: string, projectId: string, preloaded?: TopicRow[], opts: WriteOpts = {}): Promise<void> {
  if (!preloaded && !(await pulseEnabled(db, workspaceId))) return
  const words = await projectTerms(db, workspaceId, projectId)
  if (!words.size) return
  const topics = preloaded ?? (await liveTopics(db, workspaceId))
  const found = new Map<string, { strength: number; reason: string }>()
  for (const t of topics) {
    const { strength, shared } = scoreTopic(words, t)
    if (strength >= MIN_SUGGEST) found.set(t.id, { strength, reason: `Shares ${shared.map((w) => `“${w}”`).join(', ')}` })
  }
  await writeSuggestions(db, workspaceId, projectId, topics, found, opts)
}

/** `afterLaunch`: the project's launch is being watched, so only new suggestions are added, marked as after launch (they never count by themselves), and the links the
 * watch was started with are left exactly as they are. */
type WriteOpts = { afterLaunch?: boolean }

/**
 * Records what matching found as suggestions. A confirmed, added or removed link is never touched; a suggestion is brought up to date, and one that no longer fits
 * is dropped. Shared by word matching and the model.
 */
async function writeSuggestions(db: Queryable, workspaceId: string, projectId: string, topics: TopicRow[], found: Map<string, { strength: number; reason: string }>, opts: WriteOpts = {}): Promise<void> {
  const existing = new Map(((await db.query(`select id, topic_id, state from core.pulse_project_links where workspace_id = $1 and project_id = $2 and topic_id is not null`, [workspaceId, projectId])).rows as { id: string; topic_id: string; state: LinkState }[]).map((r) => [r.topic_id, r]))
  const keep = new Set<string>()
  for (const t of topics) {
    const f = found.get(t.id)
    if (!f) continue
    const { strength, reason } = f
    const have = existing.get(t.id)
    if (!have) {
      await db.query(`insert into core.pulse_project_links (workspace_id, project_id, topic_id, topic_title, origin, state, strength, reason, after_launch) values ($1, $2, $3, $4, 'inferred', 'suggested', $5, $6, $7)`, [workspaceId, projectId, t.id, t.title, strength, reason, !!opts.afterLaunch])
      keep.add(t.id)
    } else if (have.state === 'suggested' && !opts.afterLaunch) {
      await db.query(`update core.pulse_project_links set strength = $2, reason = $3, topic_title = $4 where id = $1`, [have.id, strength, reason, t.title])
      keep.add(t.id)
    }
  }
  // A suggestion that no longer fits goes; what a person decided stays. After the go nothing is taken away: the watch was started from these.
  if (opts.afterLaunch) return
  for (const [topicId, row] of existing) if (row.state === 'suggested' && !keep.has(topicId)) await db.query(`delete from core.pulse_project_links where id = $1 and state = 'suggested'`, [row.id])
}


/**
 * AI matching (automatic matching, slice 2) is on when TOPIC_MATCHING_AI is "true" and a live model that can judge links is configured. Off by default: it stays
 * off until the matches have been reviewed on the demo data (the gate after slice 2). While it is on, word matching is only the fallback, so the two never
 * overwrite each other's suggestions.
 */
export function aiMatchingOn(env: Env, provider?: AiProvider): boolean {
  if (env.TOPIC_MATCHING_AI !== 'true') return false
  const p = provider ?? getProvider(env)
  return p.live && !!p.linkTopics
}

/** Most model calls one workspace makes in one hourly run; the rest wait for the next hour. */
export const MAX_AI_PER_RUN = 40

const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')

/**
 * What the model is asked about one piece of work (a project, or a Platform Insights theme): the closest MAX_CANDIDATES topics by shared words (all of them, in a workspace
 * with fewer), each with its newest signals, and the hash that says whether anything that matters changed. New signals alone do not change it: what a topic is about is its
 * title, and the work is its text.
 */
export function modelQuestion(text: { name: string; about: string[] }, topics: TopicRow[]): { input: LinkInput; hash: string } {
  const words = new Set(terms([text.name, ...text.about].join(' \n ')))
  const candidates = topics
    .map((t) => ({ t, s: scoreTopic(words, t).strength }))
    .sort((a, b) => b.s - a.s || a.t.title.localeCompare(b.t.title))
    .slice(0, MAX_CANDIDATES)
    .map((x) => x.t)
  return {
    input: { project: text, topics: candidates.map((t) => ({ id: t.id, title: t.title, samples: t.bodies.slice(0, SAMPLES_PER_TOPIC) })) },
    hash: sha([LINK_PROMPT_VERSION, text, candidates.map((t) => [t.id, t.title]).sort()]),
  }
}

/**
 * The model judges a project's topics. The closest MAX_CANDIDATES by shared words are sent (all of them, in a workspace with fewer), each with its newest
 * signals. Asked again only when the project's text or the topics sent have changed (`core.topic_link_runs`), so an untouched project costs nothing.
 * Throws when the model cannot be used (budget, credit, an unusable reply); the caller falls back to word matching.
 */
export async function matchWithModel(db: Queryable, ai: Ai, workspaceId: string, projectId: string, topics: TopicRow[], opts: WriteOpts = {}): Promise<'ai' | 'unchanged'> {
  const text = await projectText(db, workspaceId, projectId)
  if (!text) return 'unchanged'
  const { input, hash } = modelQuestion(text, topics)
  const last = (await db.query(`select input_hash, method from core.topic_link_runs where project_id = $1`, [projectId])).rows[0]
  if (last?.method === 'ai' && last.input_hash === hash) return 'unchanged'
  const result = await callAi(db, ai, workspaceId, 'topic_link', (p) => p.linkTopics!(input))
  const found = new Map<string, { strength: number; reason: string }>()
  for (const j of result.judgements) {
    const strength = linkStrength(j)
    if (strength !== null) found.set(j.topicId, { strength, reason: j.reason || (j.decision === 'same' ? 'The same customer problem' : 'A related customer problem') })
  }
  await writeSuggestions(db, workspaceId, projectId, topics, found, opts)
  await db.query(
    `insert into core.topic_link_runs (project_id, workspace_id, input_hash, method, prompt_version, matched_at) values ($1, $2, $3, 'ai', $4, now())
     on conflict (project_id) do update set input_hash = excluded.input_hash, method = 'ai', prompt_version = excluded.prompt_version, matched_at = now()`,
    [projectId, workspaceId, hash, result.promptVersion],
  )
  return 'ai'
}

const watched = async (db: Queryable, projectId: string) => (await db.query(`select 1 from delivery.launch_watches where project_id = $1`, [projectId])).rows.length > 0

/**
 * Matching at every meaningful moment (automatic matching, slice 1): called right after a save that changes what a project is about (created, its plan saved, its
 * research analysed or a theme edited, its requirements published). Never fails or undoes the save: a failure is logged and the hourly run catches up. A project
 * whose launch is being watched keeps the topics it had (links after launch come later, and only by a person). With AI matching on, nothing runs here: the save
 * stays fast and the hourly run asks the model, because the project's text has changed.
 */
export async function matchAfterChange(db: Queryable, ai: Pick<Ai, 'env' | 'provider'>, workspaceId: string, projectId: string | null | undefined): Promise<void> {
  if (!projectId || aiMatchingOn(ai.env, ai.provider)) return
  try {
    if (await watched(db, projectId)) return
    await inferTopicLinks(db, workspaceId, projectId)
  } catch (err) {
    console.error('topic matching failed', err instanceof Error ? err.message : err)
  }
}

/**
 * The hourly run: every project not yet watched, in every workspace with Pulse on, is matched again, so a new or merged topic, or new signals on one, reach the projects
 * without anyone opening them. With AI matching on, the model judges each project whose text or topics changed (at most MAX_AI_PER_RUN calls a workspace an hour), and
 * word matching stands in when the model cannot be used. Without it, word matching only, which costs nothing. The topics are read once per workspace. Runs on the owner
 * role (the scheduler acts for no one workspace), and every query names its workspace. One project's failure never stops the others.
 */
export async function runTopicMatching(db: Queryable, ai?: Ai): Promise<{ workspaces: number; projects: number; byModel: number; failed: number }> {
  const out = { workspaces: 0, projects: 0, byModel: 0, failed: 0 }
  const useModel = !!ai && aiMatchingOn(ai.env, ai.provider)
  const spaces = (await db.query(`select workspace_id from core.workspace_features where feature = 'pulse' and enabled`)).rows as { workspace_id: string }[]
  for (const { workspace_id: ws } of spaces) {
    out.workspaces++
    const topics = await liveTopics(db, ws)
    // Launched projects too (slice 5): what is found after the go is only ever a question for a person.
    const projects = (await db.query(`select p.id, exists (select 1 from delivery.launch_watches w where w.project_id = p.id) as watched from core.projects p where p.workspace_id = $1 order by p.created_at`, [ws])).rows as { id: string; watched: boolean }[]
    let calls = 0
    for (const p of projects) {
      try {
        if (useModel && calls < MAX_AI_PER_RUN) {
          try {
            if ((await matchWithModel(db, ai!, ws, p.id, topics, { afterLaunch: p.watched })) === 'ai') {
              calls++
              out.byModel++
            }
            out.projects++
            continue
          } catch (err) {
            console.error('topic matching by model failed; using shared words', err instanceof Error ? err.message : err)
          }
        }
        // Waiting for the model's turn (over this hour's calls): leave the project as it is rather than overwrite the model's suggestions with words.
        if (useModel && calls >= MAX_AI_PER_RUN) continue
        await inferTopicLinks(db, ws, p.id, topics, { afterLaunch: p.watched })
        out.projects++
      } catch (err) {
        out.failed++
        console.error('topic matching failed', err instanceof Error ? err.message : err)
      }
    }
  }
  return out
}

/** The links of a project with what each topic holds now, and the topics a person could add. `infer` brings the suggestions up to date first (only someone who may write does that). */
export async function listTopicLinks(db: Queryable, workspaceId: string, projectId: string, infer: boolean): Promise<TopicLinks> {
  if (!(await pulseEnabled(db, workspaceId))) return { links: [], available: [], locked: false }
  const locked = await watched(db, projectId)
  if (infer && !locked) await inferTopicLinks(db, workspaceId, projectId)
  const rows = (
    await db.query(
      `select k.id, k.topic_id, k.topic_title, k.origin, k.state, k.strength, k.reason, k.after_launch, t.title as live_title,
              (select count(*) from core.pulse_topic_signals ts join core.pulse_signals s on s.id = ts.signal_id where ts.topic_id = k.topic_id and s.status = 'kept')::int as signals
         from core.pulse_project_links k left join core.pulse_topics t on t.id = k.topic_id and t.status = 'active'
        where k.workspace_id = $1 and k.project_id = $2 and k.topic_id is not null and k.state <> 'removed' order by k.state, k.strength desc nulls first, k.created_at`,
      [workspaceId, projectId],
    )
  ).rows
  const links: TopicLink[] = rows
    .filter((r) => r.live_title)
    .map((r) => {
      const strength = r.strength === null ? null : Number(r.strength)
      return { id: r.id, topicId: r.topic_id, title: r.live_title, origin: r.origin, state: r.state, strength, reason: r.reason ?? null, signals: Number(r.signals), counts: counts({ state: r.state, strength, afterLaunch: !!r.after_launch }), afterLaunch: !!r.after_launch }
    })
  const taken = new Set((await db.query(`select topic_id from core.pulse_project_links where workspace_id = $1 and project_id = $2 and state <> 'removed' and topic_id is not null`, [workspaceId, projectId])).rows.map((r) => r.topic_id as string))
  const available = (await liveTopics(db, workspaceId)).filter((t) => !taken.has(t.id)).map((t) => ({ id: t.id, title: t.title, signals: t.bodies.length })).sort((a, b) => b.signals - a.signals || a.title.localeCompare(b.title))
  return { links, available, locked }
}

/**
 * A person confirms, removes or adds a link. After the launch's go too (slice 5): a link that did not already count is then marked as after launch, and the caller rebuilds
 * the watch from the links as they are now (`watched` in the answer). The last topic a launched project is watched on cannot be removed.
 */
export async function setLinkState(db: Queryable, ctx: Pick<RequestContext, 'workspaceId' | 'userId'>, projectId: string, topicId: string, state: 'confirmed' | 'removed'): Promise<{ watched: boolean }> {
  const isWatched = await watched(db, projectId)
  const topic = (await db.query(`select id, title from core.pulse_topics where id = $1 and workspace_id = $2 and status = 'active'`, [topicId, ctx.workspaceId])).rows[0]
  if (!topic) throw new UnknownTopic()
  const row = (await db.query(`select k.id, k.state, (${COUNTS_SQL}) as counted from core.pulse_project_links k where k.workspace_id = $1 and k.project_id = $2 and k.topic_id = $3 limit 1`, [ctx.workspaceId, projectId, topicId])).rows[0]
  if (isWatched && state === 'removed' && row?.counted) {
    const others = (await db.query(`select count(*)::int n from core.pulse_project_links k where k.workspace_id = $1 and k.project_id = $2 and k.topic_id <> $3 and ${COUNTS_SQL}`, [ctx.workspaceId, projectId, topicId])).rows[0]
    if (!others || Number(others.n) === 0) throw new LastWatchedTopic()
  }
  const late = isWatched && state === 'confirmed' && !row?.counted
  if (row) await db.query(`update core.pulse_project_links set state = $2, decided_by = $3, decided_at = now(), after_launch = after_launch or $4 where id = $1`, [row.id, state, ctx.userId, late])
  else if (state === 'confirmed') await db.query(`insert into core.pulse_project_links (workspace_id, project_id, topic_id, topic_title, origin, state, decided_by, decided_at, created_by, after_launch) values ($1, $2, $3, $4, 'added', 'confirmed', $5, now(), $5, $6)`, [ctx.workspaceId, projectId, topicId, topic.title, ctx.userId, late])
  const verb = state === 'confirmed' ? (late ? 'confirmed a topic link after launch' : 'confirmed a topic link') : isWatched ? 'removed a topic link after launch' : 'removed a topic link'
  await db.query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, after) values ($1, $2, 'core.pulse_project_links', $3, $4, $5)`, [ctx.workspaceId, ctx.userId, projectId, verb, JSON.stringify({ topic: topic.title })])
  return { watched: isWatched }
}

export type Stage = 'research' | 'requirements' | 'launch' | 'launched'
export type LifecycleEntry = { projectId: string; projectName: string; origin: LinkOrigin; counts: boolean; stage: Stage; launchId: string | null; launchName: string | null; goOn: string | null; verdict: string | null }

/** The projects linked to a topic and how far each has come: researching, requirements published, launch being prepared, launched (with the day of the go and what customers say now). Oldest go first. */
export async function topicLifecycle(db: Queryable, workspaceId: string, topicId: string): Promise<LifecycleEntry[]> {
  const rows = (
    await db.query(
      `select k.project_id, p.name as project_name, k.origin, k.state, k.strength, k.after_launch,
              exists (select 1 from delivery.specs sp where sp.project_id = k.project_id and sp.status = 'published') as published,
              l.id as launch_id, l.name as launch_name,
              (select to_char(a.answered_at at time zone 'UTC', 'YYYY-MM-DD') from delivery.launch_approval_answers a where a.launch_id = l.id and a.step = 'final_decision' and a.answer in ('go', 'go_with_conditions')
                 and not exists (select 1 from delivery.launch_approval_answers b where b.launch_id = l.id and b.step = 'final_decision' and b.answered_at > a.answered_at and b.answer not in ('go', 'go_with_conditions')) order by a.answered_at desc limit 1) as go_on,
              (select coalesce(c.result, c.verdict) from delivery.launch_watches w join delivery.launch_watch_checks c on c.watch_id = w.id where w.launch_id = l.id order by c.checked_on desc limit 1) as verdict
         from core.pulse_project_links k join core.projects p on p.id = k.project_id left join delivery.launches l on l.project_id = k.project_id
        where k.workspace_id = $1 and k.topic_id = $2 and k.state <> 'removed' order by k.created_at`,
      [workspaceId, topicId],
    )
  ).rows
  const rank: Record<Stage, number> = { launched: 0, launch: 1, requirements: 2, research: 3 }
  return rows
    .map((r): LifecycleEntry => {
      const stage: Stage = r.go_on ? 'launched' : r.launch_id ? 'launch' : r.published ? 'requirements' : 'research'
      const strength = r.strength === null ? null : Number(r.strength)
      return { projectId: r.project_id, projectName: r.project_name, origin: r.origin, counts: counts({ state: r.state, strength, afterLaunch: !!r.after_launch }), stage, launchId: r.launch_id ?? null, launchName: r.launch_name ?? null, goOn: r.go_on ?? null, verdict: r.verdict ?? null }
    })
    .sort((a, b) => rank[a.stage] - rank[b.stage] || (a.goOn ?? '9999').localeCompare(b.goOn ?? '9999') || a.projectName.localeCompare(b.projectName))
}

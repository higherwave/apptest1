// Automatic matching, slice 6: "What we already know". When a project is linked to a customer topic, its Customer topics card says what is already known about that topic, so a
// team does not start research from nothing or redo it: how many accounts raised it, the other projects on it and how far each got (with what customers say since a launch),
// and the Platform Insights themes that already cover it. Assembled by rules from what is stored; no model.
//
// The other projects are only those in teams the caller can see (the teams rule: a list of projects takes the caller's visible teams), so the card never shows another team's work.
import type { Queryable } from './db.js'
import { linksFor } from './pulse-links.js'
import { liveTopics, topicLifecycle, type Stage } from './topic-links.js'
import { currentTopicVerdicts, type Direction, type VerdictConfidence } from './topic-verdicts.js'

export type Known = {
  topicId: string
  /** Distinct accounts that raised the topic (kept signals). */
  accounts: number
  /** Other projects on the topic that the caller can see, launched first. */
  projects: { id: string; name: string; stage: Stage; verdict: string | null }[]
  /** Platform Insights themes that already cover the topic. */
  themes: { id: string; title: string }[]
  /** The topic's verdict now (the shared verdict, the same one Pulse shows), when a launch is watching it; null otherwise. */
  reading: { direction: Direction; confidence: VerdictConfidence; solved: boolean } | null
}

export async function knownAbout(db: Queryable, workspaceId: string, projectId: string, topicIds: string[], visibleTeams: string[] | null): Promise<Known[]> {
  const ids = [...new Set(topicIds)]
  if (!ids.length) return []
  const accounts = new Map(
    ((await db.query(
      `select ts.topic_id, count(distinct lower(trim(s.account)))::int as n from core.pulse_topic_signals ts join core.pulse_signals s on s.id = ts.signal_id
        where ts.workspace_id = $1 and ts.topic_id = any($2::uuid[]) and s.status = 'kept' and s.account is not null and trim(s.account) <> '' group by ts.topic_id`,
      [workspaceId, ids],
    )).rows as { topic_id: string; n: number }[]).map((r) => [r.topic_id, Number(r.n)]),
  )
  const topics = (await liveTopics(db, workspaceId)).filter((t) => ids.includes(t.id))
  const themes = await linksFor(db, workspaceId, topics)
  const verdicts = await currentTopicVerdicts(db, workspaceId, new Date().toISOString().slice(0, 10))
  const out: Known[] = []
  for (const id of ids) {
    const others = (await topicLifecycle(db, workspaceId, id)).filter((e) => e.projectId !== projectId && e.counts)
    const teamOf = new Map(
      others.length
        ? ((await db.query(`select id, team_id from core.projects where id = any($1::uuid[])`, [others.map((e) => e.projectId)])).rows as { id: string; team_id: string | null }[]).map((r) => [r.id, r.team_id])
        : [],
    )
    const seen = new Set<string>()
    const projects = others
      .filter((e) => visibleTeams === null || visibleTeams.includes(teamOf.get(e.projectId) ?? ''))
      .filter((e) => (seen.has(e.projectId) ? false : (seen.add(e.projectId), true)))
      .map((e) => ({ id: e.projectId, name: e.projectName, stage: e.stage, verdict: e.verdict }))
    const v = verdicts.get(id)
    out.push({ topicId: id, accounts: accounts.get(id) ?? 0, projects, themes: themes.get(id)?.researched ?? [], reading: v ? { direction: v.direction, confidence: v.confidence, solved: v.solved } : null })
  }
  return out
}

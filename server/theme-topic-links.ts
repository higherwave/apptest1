// Automatic matching, slice 4: one matcher for themes too. Which Pulse topics a Platform Insights theme covers ("already researched" on a topic, "heard in Pulse" on a theme)
// is judged by the same model, prompt and rules as a project's topics (server/topic-links.ts, server/ai-topic-links.ts): a theme is treated as a piece of work whose text
// is its title and the project themes under it. Only "same" with high confidence counts as covered; there is no one to ask about a theme, so weaker matches are not kept.
//
// While AI matching is on, the hourly run stores what the model found (insights.theme_topic_links) and when (insights.theme_topic_runs). With it off, the stored rows are
// cleared and a theme is matched by shared words on read (matchThemes in server/pulse-links.ts), as before. A theme the model has not judged yet also uses shared words.
import type { Queryable } from './db.js'
import { callAi, type Ai } from './ai.js'
import { linkStrength } from './ai-topic-links.js'
import { aiMatchingOn, liveTopics, MAX_AI_PER_RUN, modelQuestion, STRONG } from './topic-links.js'

/** Each platform theme with the text that describes it: its title, and the titles and descriptions of the project themes rolled up into it. */
async function themeTexts(db: Queryable, workspaceId: string): Promise<{ id: string; name: string; about: string[] }[]> {
  const themes = (await db.query(`select id, title from insights.platform_themes where workspace_id = $1 order by title`, [workspaceId])).rows as { id: string; title: string }[]
  if (!themes.length) return []
  const about = new Map<string, string[]>()
  const sources = (
    await db.query(`select s.platform_theme_id, t.title, t.description from insights.platform_theme_sources s join research.themes t on t.id = s.theme_id where s.platform_theme_id = any($1::uuid[]) order by t.title`, [themes.map((t) => t.id)])
  ).rows as { platform_theme_id: string; title: string; description: string | null }[]
  for (const r of sources) about.set(r.platform_theme_id, [...(about.get(r.platform_theme_id) ?? []), r.title, r.description ?? ''].filter((x) => x.trim()))
  return themes.map((t) => ({ id: t.id, name: t.title, about: about.get(t.id) ?? [] }))
}

/**
 * The hourly run for themes, after the one for projects. With AI matching on, the model judges each theme whose text or topics changed, at most MAX_AI_PER_RUN calls a
 * workspace an hour; a failure leaves that theme on shared words until the next hour. With it off, the stored judgements are cleared. Runs on the owner role (the
 * scheduler acts for no one workspace), and every query names its workspace.
 */
export async function runThemeMatching(db: Queryable, ai?: Ai): Promise<{ workspaces: number; themes: number; byModel: number; failed: number }> {
  const out = { workspaces: 0, themes: 0, byModel: 0, failed: 0 }
  const useModel = !!ai && aiMatchingOn(ai.env, ai.provider)
  const spaces = (await db.query(`select workspace_id from core.workspace_features where feature = 'pulse' and enabled`)).rows as { workspace_id: string }[]
  for (const { workspace_id: ws } of spaces) {
    out.workspaces++
    if (!useModel) {
      await db.query(`delete from insights.theme_topic_links where workspace_id = $1`, [ws])
      await db.query(`delete from insights.theme_topic_runs where workspace_id = $1`, [ws])
      continue
    }
    const topics = await liveTopics(db, ws)
    const last = new Map(((await db.query(`select platform_theme_id, input_hash from insights.theme_topic_runs where workspace_id = $1`, [ws])).rows as { platform_theme_id: string; input_hash: string }[]).map((r) => [r.platform_theme_id, r.input_hash]))
    let calls = 0
    for (const theme of await themeTexts(db, ws)) {
      out.themes++
      const { input, hash } = modelQuestion({ name: theme.name, about: theme.about }, topics)
      if (last.get(theme.id) === hash || calls >= MAX_AI_PER_RUN) continue
      try {
        calls++
        const result = await callAi(db, ai!, ws, 'topic_link', (p) => p.linkTopics!(input))
        await db.query(`delete from insights.theme_topic_links where platform_theme_id = $1`, [theme.id])
        for (const j of result.judgements) {
          const strength = linkStrength(j)
          if (strength === null || strength < STRONG) continue
          await db.query(`insert into insights.theme_topic_links (platform_theme_id, topic_id, workspace_id, strength, reason) values ($1, $2, $3, $4, $5)`, [theme.id, j.topicId, ws, strength, j.reason || null])
        }
        await db.query(
          `insert into insights.theme_topic_runs (platform_theme_id, workspace_id, input_hash, matched_at) values ($1, $2, $3, now())
           on conflict (platform_theme_id) do update set input_hash = excluded.input_hash, matched_at = now()`,
          [theme.id, ws, hash],
        )
        out.byModel++
      } catch (err) {
        out.failed++
        console.error('theme matching by model failed; shared words stand in', err instanceof Error ? err.message : err)
      }
    }
  }
  return out
}

/** What the model found for a workspace: the themes it has judged (their stored answer stands), and, per topic, the themes that cover it, strongest first. */
export async function storedThemeLinks(db: Queryable, workspaceId: string): Promise<{ judged: Set<string>; byTopic: Map<string, { themeId: string; strength: number }[]> }> {
  const judged = new Set(((await db.query(`select platform_theme_id from insights.theme_topic_runs where workspace_id = $1`, [workspaceId])).rows as { platform_theme_id: string }[]).map((r) => r.platform_theme_id))
  const byTopic = new Map<string, { themeId: string; strength: number }[]>()
  if (!judged.size) return { judged, byTopic }
  for (const r of (await db.query(`select platform_theme_id, topic_id, strength from insights.theme_topic_links where workspace_id = $1 order by strength desc`, [workspaceId])).rows as { platform_theme_id: string; topic_id: string; strength: string }[]) {
    byTopic.set(r.topic_id, [...(byTopic.get(r.topic_id) ?? []), { themeId: r.platform_theme_id, strength: Number(r.strength) }])
  }
  return { judged, byTopic }
}

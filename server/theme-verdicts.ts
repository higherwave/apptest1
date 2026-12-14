// The shared verdict on Platform Insights (step 2 slice 3, 2026-12-13): a theme takes the verdict of the customer topics it covers. A theme covers a Pulse topic when the
// one matcher says so (server/pulse-links.ts linksFor: the model's stored judgement, or shared words for a theme it has not judged). Only topics a launch is watching have a
// verdict; a theme that covers none keeps the status its requirements' measures give it. No topic names leave here: only the readings, for the status.
import type { Queryable } from './db.js'
import { linksFor } from './pulse-links.js'
import { liveTopics } from './topic-links.js'
import { currentTopicVerdicts, themeStatusFromTopics, type TopicReading } from './topic-verdicts.js'

/** Each theme's status from its watched topics, for the themes that cover at least one. */
export async function themeStatusesFromTopics(db: Queryable, workspaceId: string, today: string): Promise<Map<string, 'worked' | 'needs_attention' | 'too_early'>> {
  const out = new Map<string, 'worked' | 'needs_attention' | 'too_early'>()
  const verdicts = await currentTopicVerdicts(db, workspaceId, today)
  if (!verdicts.size) return out
  const topics = (await liveTopics(db, workspaceId)).filter((t) => verdicts.has(t.id))
  const byTheme = new Map<string, Pick<TopicReading, 'direction' | 'confidence'>[]>()
  for (const [topicId, links] of await linksFor(db, workspaceId, topics)) {
    const v = verdicts.get(topicId)!
    for (const theme of links.researched) byTheme.set(theme.id, [...(byTheme.get(theme.id) ?? []), v])
  }
  for (const [themeId, readings] of byTheme) {
    const s = themeStatusFromTopics(readings)
    if (s) out.set(themeId, s)
  }
  return out
}

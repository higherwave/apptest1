// Automatic matching, slice 4: Platform Insights themes go through the same matcher as projects. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDemoDatabase } from './test-utils.js'
import { simulatedProvider, type AiProvider } from './ai.js'
import type { Judgement, LinkInput } from './ai-topic-links.js'
import { linksFor } from './pulse-links.js'
import { runThemeMatching, storedThemeLinks } from './theme-topic-links.js'

async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  const ws = ((await pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  await pg.query(`insert into core.workspace_features (workspace_id, feature, enabled) values ($1, 'pulse', true) on conflict do nothing`, [ws])
  await pg.query(`update core.workspace_features set enabled = true where workspace_id = $1 and feature = 'pulse'`, [ws])
  const topic = async (title: string, bodies: string[]) => {
    const id = ((await pg.query<any>(`insert into core.pulse_topics (workspace_id, title) values ($1, $2) returning id`, [ws, title])).rows[0] as { id: string }).id
    for (const body of bodies) {
      const s = (await pg.query<any>(`insert into core.pulse_signals (workspace_id, body, kind, source, channel, occurred_on, status, kept_at) values ($1, $2, 'complaint', 'manual', 'other', current_date, 'kept', now()) returning id`, [ws, body])).rows[0] as { id: string }
      await pg.query(`insert into core.pulse_topic_signals (signal_id, topic_id, workspace_id) values ($1, $2, $3)`, [s.id, id, ws])
    }
    return { id, title, bodies }
  }
  const theme = async (title: string) => ((await pg.query<any>(`insert into insights.platform_themes (workspace_id, title, category) values ($1, $2, 'pain_point') returning id`, [ws, title])).rows[0] as { id: string }).id
  // Words alone link "Exports" to the export theme; the model links "Leadership reporting" to it instead, by meaning.
  const exportsTopic = await topic('Exports', ['the exports are slow', 'exports fail at night'])
  const reporting = await topic('Leadership reporting', ['the board slide is rebuilt by hand', 'my monthly deck takes hours'])
  const exportTheme = await theme('Slow exports')
  return { pg, db, ws, exportsTopic, reporting, exportTheme }
}

function fakeModel(decide: (input: LinkInput, title: string) => Omit<Judgement, 'topicId'>, env: Record<string, string> = { TOPIC_MATCHING_AI: 'true' }) {
  const calls: LinkInput[] = []
  const provider: AiProvider = {
    ...simulatedProvider,
    name: 'fake',
    live: true,
    linkTopics: async (input) => {
      calls.push(input)
      return { value: { judgements: input.topics.map((t) => ({ topicId: t.id, ...decide(input, t.title) })), promptVersion: 'test' }, usage: { inputTokens: 50, outputTokens: 20, costUsd: 0.0001, model: 'claude-haiku-5-5' } }
    },
  }
  return { calls, ai: { provider, env } }
}
const meaning = (input: LinkInput, title: string): Omit<Judgement, 'topicId'> => (input.project.name === 'Slow exports' && title === 'Leadership reporting' ? { decision: 'same', confidence: 0.9, reason: 'Both are about slow reports' } : { decision: 'different', confidence: 0.8, reason: '' })

test('without the model, a theme is matched to topics by shared words, as before', async () => {
  const f = await fixture()
  const links = await linksFor(f.db, f.ws, [f.exportsTopic, f.reporting])
  assert.deepEqual(links.get(f.exportsTopic.id)!.researched.map((t) => t.id), [f.exportTheme])
  assert.deepEqual(links.get(f.reporting.id)!.researched, [])
})

test('with the model, a judged theme keeps its answer in Pulse: same and sure counts, shared words alone do not', async () => {
  const f = await fixture()
  const m = fakeModel(meaning)
  const run = await runThemeMatching(f.db, m.ai)
  assert.equal(run.failed, 0)
  assert.ok(run.byModel >= 1)
  const sent = m.calls.find((c) => c.project.name === 'Slow exports')!
  assert.ok(sent, 'the theme is sent with its title as the work')
  const links = await linksFor(f.db, f.ws, [f.exportsTopic, f.reporting])
  assert.deepEqual(links.get(f.reporting.id)!.researched.map((t) => t.id), [f.exportTheme], 'found by meaning')
  assert.deepEqual(links.get(f.exportsTopic.id)!.researched, [], 'the model said different, so the shared word no longer links it')
})

test('a theme is judged again only when it or the topics changed; related is not kept for a theme', async () => {
  const f = await fixture()
  const m = fakeModel((_, title) => (title === 'Exports' ? { decision: 'related', confidence: 0.9, reason: 'close' } : { decision: 'different', confidence: 0.9, reason: '' }))
  await runThemeMatching(f.db, m.ai)
  const first = m.calls.length
  await runThemeMatching(f.db, m.ai)
  assert.equal(m.calls.length, first, 'nothing changed: no call')
  const stored = await storedThemeLinks(f.db, f.ws)
  assert.ok(stored.judged.has(f.exportTheme))
  assert.equal(stored.byTopic.size, 0, 'related is not covered')
  await f.pg.query(`update insights.platform_themes set title = 'Slow exports and reports' where id = $1`, [f.exportTheme])
  await runThemeMatching(f.db, m.ai)
  assert.ok(m.calls.length > first, 'the theme changed: judged again')
})

test('switching AI matching off clears what the model found, so shared words are back', async () => {
  const f = await fixture()
  await runThemeMatching(f.db, fakeModel(meaning).ai)
  assert.ok((await storedThemeLinks(f.db, f.ws)).judged.size > 0)
  await runThemeMatching(f.db, fakeModel(meaning, {}).ai)
  const stored = await storedThemeLinks(f.db, f.ws)
  assert.equal(stored.judged.size, 0)
  const links = await linksFor(f.db, f.ws, [f.exportsTopic])
  assert.deepEqual(links.get(f.exportsTopic.id)!.researched.map((t) => t.id), [f.exportTheme])
})

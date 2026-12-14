// The Customer topics card: what counts is listed, and at most three questions wait for a person, strongest first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_QUESTIONS, splitLinks } from './topicCard'

const link = (topicId: string, state: 'confirmed' | 'suggested', counts: boolean, strength: number | null) => ({ id: `l-${topicId}`, topicId, title: `Topic ${topicId}`, origin: 'inferred' as const, state, strength, reason: null, signals: 3, counts, afterLaunch: false })

test('links that count are listed; the rest are questions, strongest first, three at most', () => {
  const r = splitLinks([link('a', 'confirmed', true, null), link('b', 'suggested', true, 0.9), link('c', 'suggested', false, 0.4), link('d', 'suggested', false, 0.6), link('e', 'suggested', false, 0.5), link('f', 'suggested', false, 0.45)])
  assert.deepEqual(r.linked.map((l) => l.topicId), ['a', 'b'])
  assert.equal(MAX_QUESTIONS, 3)
  assert.deepEqual(r.questions.map((l) => l.topicId), ['d', 'e', 'f'])
  assert.equal(r.more, 1)
})

test('nothing linked and nothing to ask', () => {
  assert.deepEqual(splitLinks([]), { linked: [], questions: [], more: 0 })
})

test('another project on the topic says how far it got, and what customers say once launched', async () => {
  const { projectStatus, knowsMore } = await import('./topicCard')
  assert.equal(projectStatus({ stage: 'research', verdict: null }), 'researching')
  assert.equal(projectStatus({ stage: 'launched', verdict: 'improving' }), 'launched, improving')
  assert.equal(projectStatus({ stage: 'launched', verdict: null }), 'launched')
  assert.equal(projectStatus({ stage: 'launched', verdict: 'worked' }), 'launched, worked', 'the launch result rolled up from its topics')
  assert.equal(projectStatus({ stage: 'launched', verdict: 'needs_attention' }), 'launched, needs attention')
  assert.equal(knowsMore(undefined), false)
  assert.equal(knowsMore({ topicId: 't', accounts: 0, projects: [], themes: [], reading: null }), false)
  assert.equal(knowsMore({ topicId: 't', accounts: 2, projects: [], themes: [], reading: null }), true)
})

test('a shared-word reason is said plainly; the model’s reason is shown as it is', async () => {
  const { reasonText } = await import('./topicCard')
  assert.equal(reasonText({ reason: 'Shares “renewal”, “prepar”' }), 'Uses the same words as this project')
  assert.equal(reasonText({ reason: 'Both are about rebuilding the report by hand' }), 'Both are about rebuilding the report by hand')
  assert.equal(reasonText({ reason: null }), null)
})

test('a linked topic shows its verdict now, the one Pulse shows: green when better, red when worse or still raised once confirmed', async () => {
  const { readingTag, readingText } = await import('./topicCard')
  assert.equal(readingText({ direction: 'better', confidence: 'early' }), 'Better, early signal')
  assert.equal(readingTag({ direction: 'better', confidence: 'early' }), 'green')
  assert.equal(readingTag({ direction: 'worse', confidence: 'early' }), 'red')
  assert.equal(readingTag({ direction: 'unchanged', confidence: 'early' }), 'outline')
  assert.equal(readingTag({ direction: 'unchanged', confidence: 'confirmed' }), 'red')
  assert.equal(readingText({ direction: 'unclear', confidence: 'too_early' }), 'Too little said yet, too early')
})

test('a solved topic says so on the card', async () => {
  const { readingText } = await import('./topicCard')
  assert.equal(readingText({ direction: 'better', confidence: 'confirmed', solved: true }), 'Solved')
  assert.equal(readingText({ direction: 'better', confidence: 'confirmed', solved: false }), 'Better, confirmed')
})

// Automatic matching, slice 2: the model's judgement of which topics a project is about. Fake replies only; scripts/topic-match-review.ts runs the real model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildLinkPrompt, linkStrength, linkWithModel, MAX_CANDIDATES, parseLinks, type LinkInput } from './ai-topic-links.js'
import { ModelOutputError, type ModelCall } from './ai-analysis.js'

const input: LinkInput = {
  project: { name: 'Portfolio reporting', about: ['Whether a weekly digest and a board-ready export replace manual reporting. Ask jo@example.com'] },
  topics: [
    { id: 'a', title: 'Reporting and digests', samples: ['I rebuilt the monthly portfolio report by hand again.', 'Call me on 415 555 0100'] },
    { id: 'b', title: 'Handoffs and lost context', samples: ['When support hands a case to success I get no history.'] },
  ],
}
const usage = { inputTokens: 100, outputTokens: 40, costUsd: 0.0001, model: 'claude-haiku-5-5' }

test('the prompt carries the project and each topic with a few signals, contact details masked', () => {
  const p = buildLinkPrompt(input)
  assert.match(p.user, /Project: "Portfolio reporting"/)
  assert.match(p.user, /T1: "Reporting and digests"/)
  assert.match(p.user, /T2: "Handoffs and lost context"/)
  assert.ok(!p.user.includes('jo@example.com') && p.user.includes('[email]'))
  assert.ok(!p.user.includes('555 0100'))
})

test('a reply is read topic by topic; a topic left out is "different"; a topic not in the prompt is a problem', () => {
  const ok = parseLinks(JSON.stringify({ topics: [{ topic: 'T1', decision: 'same', confidence: 0.92, reason: 'Both are about rebuilding the report by hand' }] }), input)
  assert.ok(ok.ok)
  assert.deepEqual(ok.judgements.map((j) => [j.topicId, j.decision]), [['a', 'same'], ['b', 'different']])
  assert.equal(ok.judgements[0].reason, 'Both are about rebuilding the report by hand')
  const bad = parseLinks(JSON.stringify({ topics: [{ topic: 'T7', decision: 'same', confidence: 0.9 }] }), input)
  assert.ok(!bad.ok && /T7/.test(bad.problems[0]))
  assert.ok(!parseLinks('not json', input).ok)
})

test('what a judgement becomes: same and sure counts, same but unsure or related is asked about, the rest is not suggested', () => {
  assert.equal(linkStrength({ decision: 'same', confidence: 0.9 }), 0.9)
  assert.equal(linkStrength({ decision: 'same', confidence: 0.8 }), 0.8)
  assert.equal(linkStrength({ decision: 'same', confidence: 0.7 }), 0.5)
  assert.equal(linkStrength({ decision: 'related', confidence: 0.95 }), 0.5, 'related never counts on its own')
  assert.equal(linkStrength({ decision: 'related', confidence: 0.4 }), null)
  assert.equal(linkStrength({ decision: 'different', confidence: 0.99 }), null)
})

test('one retry that says what was wrong, then an error that keeps what was spent', async () => {
  const asked: string[] = []
  const flaky: ModelCall = async (r) => {
    asked.push(r.user)
    return { text: asked.length === 1 ? '{"topics":[{"topic":"T9","decision":"same"}]}' : '{"topics":[{"topic":"T2","decision":"related","confidence":0.6,"reason":"Both mention cases"}]}', usage }
  }
  const r = await linkWithModel(flaky, input)
  assert.equal(r.attempts, 2)
  assert.match(asked[1], /could not be used/)
  assert.equal(r.usage.inputTokens, 200)
  assert.equal(r.judgements.find((j) => j.topicId === 'b')!.decision, 'related')

  const broken: ModelCall = async () => ({ text: 'nope', usage })
  await assert.rejects(linkWithModel(broken, input), (err: unknown) => err instanceof ModelOutputError && err.usage!.inputTokens === 200)
})

test('at most MAX_CANDIDATES topics in one call, and none means no call', async () => {
  let sent = 0
  const counting: ModelCall = async (r) => {
    sent = (r.user.match(/^T\d+:/gm) ?? []).length
    return { text: '{"topics":[]}', usage }
  }
  const many = { ...input, topics: Array.from({ length: MAX_CANDIDATES + 5 }, (_, i) => ({ id: `t${i}`, title: `Topic ${i}`, samples: [] })) }
  await linkWithModel(counting, many)
  assert.equal(sent, MAX_CANDIDATES)
  const none = await linkWithModel(async () => assert.fail('no call expected'), { ...input, topics: [] })
  assert.deepEqual(none.judgements, [])
})

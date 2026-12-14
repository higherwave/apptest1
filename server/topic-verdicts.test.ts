import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, type SignalRow } from './closed-loop.js'
import { isSolved, readTopic, rollUp, themeStatusFromTopics, type Direction, type VerdictConfidence, type WatchLike } from './topic-verdicts.js'
import { changedFrom, provenByTopics, worthTelling } from './closed-loop-verdict.js'

// A launch on GO addressed topics a and b. Before it, each was raised 12 times in the 60 days by three accounts (one every five days).
const GO = '2026-06-01'
const ACCOUNTS = ['northwind', 'contoso', 'fabrikam']
let n = 0
const said = (topicId: string, on: string, account: string | null = ACCOUNTS[n % 3]): SignalRow => ({ id: `s${n++}`, on, account, topicId, body: 'the score is wrong again' })
const before = (topicId: string) => Array.from({ length: 12 }, (_, i) => said(topicId, addDays(GO, -5 * (i + 1))))
// `count` signals spread evenly over the days from `from` to `to` after the go.
const after = (topicId: string, count: number, from = 1, to = 60) => Array.from({ length: count }, (_, i) => said(topicId, addDays(GO, from + Math.floor(((to - from) * i) / Math.max(1, count)))))
const watch: WatchLike = { startedOn: GO, topics: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], scope: 'topic', words: [], rollout: null }
const day = (d: number) => addDays(GO, d)

test('each topic of a launch is judged on its own: one that went quiet does not hide one customers still raise', () => {
  const rows = [...before('a'), ...before('b'), ...after('b', 12)]
  assert.equal(readTopic(rows, watch, 'a', day(60)).status, 'improving')
  assert.equal(readTopic(rows, watch, 'b', day(60)).status, 'still_raised')
})

test('right after the go a topic is watching, keeping its place', () => {
  const r = readTopic([...before('a')], watch, 'a', day(5))
  assert.deepEqual([r.verdict, r.status], ['too_early', 'watching'])
})

test('raised more than before is worse', () => {
  assert.equal(readTopic([...before('a'), ...after('a', 24)], watch, 'a', day(60)).status, 'worse')
})

test('still quiet at the 90-day review is resolved; raised again after it, it comes back', () => {
  const quiet = [...before('a')]
  assert.equal(readTopic(quiet, watch, 'a', day(89)).status, 'improving', 'not resolved before the review')
  assert.equal(readTopic(quiet, watch, 'a', day(120)).status, 'resolved')
  const back = [...quiet, ...after('a', 30, 91, 120)]
  assert.equal(readTopic(back, watch, 'a', day(120)).status, 'still_raised', 'customers raise it again, so it is not resolved')
})

test('readings stop 180 days after the go: the topic keeps the state it had then', () => {
  const rows = [...before('a'), ...after('a', 40, 200, 260)]
  assert.equal(readTopic(rows, watch, 'a', day(400)).status, 'resolved', 'what was said after the watch ended does not count')
})

test('only the accounts that raised the topic before, and that have the release, are the ones read', () => {
  const rows = [...before('a'), ...after('a', 12).map((r) => ({ ...r, account: 'adventure works' }))]
  assert.equal(readTopic(rows, watch, 'a', day(60)).status, 'improving', 'a new account raising it is not the cohort')
  const partial = { ...watch, rollout: ['northwind'] }
  assert.equal(readTopic([...before('a')], partial, 'a', day(60)).verdict, 'not_enough_signal', 'one account alone is too little to compare with')
})

test('each channel is its own source: a topic heard in two channels that disagree says so', () => {
  const on = (channel: string) => (r: SignalRow) => ({ ...r, channel })
  const rows = [...before('a').map(on('call_notes')), ...before('a').map(on('slack')), ...after('a', 24).map(on('slack'))]
  const r = readTopic(rows, watch, 'a', day(60))
  assert.deepEqual(r.sources.map((s) => [s.channel, s.direction]), [['call_notes', 'better'], ['slack', 'worse']])
  assert.equal(r.disagree, true)
  assert.equal(r.direction, 'unchanged', 'over both sources it is raised as much as before')
  const agree = readTopic([...before('a').map(on('call_notes')), ...before('a').map(on('slack'))], watch, 'a', day(60))
  assert.deepEqual([agree.direction, agree.disagree], ['better', false])
})

test('confidence: too early right after the go, an early signal until 180 days (time to value takes a couple of releases), confirmed from then', () => {
  const quiet = [...before('a')]
  assert.equal(readTopic(quiet, watch, 'a', day(5)).confidence, 'too_early')
  assert.equal(readTopic(quiet, watch, 'a', day(60)).confidence, 'early')
  assert.equal(readTopic(quiet, watch, 'a', day(120)).confidence, 'early', 'better at 90 days is still an early signal')
  assert.equal(readTopic(quiet, watch, 'a', day(120)).status, 'resolved')
  assert.equal(readTopic(quiet, watch, 'a', day(180)).confidence, 'confirmed')
})

test('launch roll-up: worked when every topic is better; needs attention when any is worse, or still raised once confirmed; otherwise watching', () => {
  const t = (direction: Direction, confidence: VerdictConfidence = 'early') => ({ direction, confidence })
  assert.equal(rollUp([t('better'), t('better')]), 'worked')
  assert.equal(rollUp([t('better'), t('worse')]), 'needs_attention', 'one better and one worse needs attention')
  assert.equal(rollUp([t('better'), t('unchanged')]), 'watching', 'still raised at an early signal is still being watched')
  assert.equal(rollUp([t('better'), t('unchanged', 'confirmed')]), 'needs_attention', 'still raised once confirmed needs attention')
  assert.equal(rollUp([t('better'), t('unclear')]), 'watching', 'a topic with too little said keeps it watching')
  assert.equal(rollUp([]), 'watching')
})

test('a launch check counts a change only when its result moves, never on the first reading with a result', () => {
  assert.equal(changedFrom(undefined, 'watching'), true, 'the first reading')
  assert.equal(changedFrom({ result: null }, 'worked'), false, 'the roll-up arriving is not news')
  assert.equal(changedFrom({ result: 'watching' }, 'worked'), true)
  assert.equal(changedFrom({ result: 'worked' }, 'worked'), false)
  assert.equal(worthTelling({ result: 'worked', previousResult: null }), false)
  assert.equal(worthTelling({ result: 'needs_attention', previousResult: 'watching' }), true)
})

test('a case study needs every topic better and confirmed; a launch without a roll-up is left to its measures', () => {
  assert.equal(provenByTopics(null), true)
  assert.equal(provenByTopics({ result: null, topics: [] }), true)
  assert.equal(provenByTopics({ result: 'worked', topics: [{ direction: 'better', confidence: 'early' }] }), false, 'an early signal is not yet a case study')
  assert.equal(provenByTopics({ result: 'worked', topics: [{ direction: 'better', confidence: 'confirmed' }] }), true)
  assert.equal(provenByTopics({ result: 'watching', topics: [{ direction: 'better', confidence: 'confirmed' }] }), false)
})

test('a theme takes the verdict of the watched topics it covers; none watched leaves it to its measures', () => {
  assert.equal(themeStatusFromTopics([]), null)
  assert.equal(themeStatusFromTopics([{ direction: 'better', confidence: 'early' }]), 'worked')
  assert.equal(themeStatusFromTopics([{ direction: 'better', confidence: 'early' }, { direction: 'worse', confidence: 'early' }]), 'needs_attention')
  assert.equal(themeStatusFromTopics([{ direction: 'unclear', confidence: 'too_early' }]), 'too_early', 'still watching reads as too early')
})

test('solved: better at the 90-day review, agreed by two sources, one of them customers in their own words, and none worse', () => {
  const on = (channel: string) => (r: SignalRow) => ({ ...r, channel })
  // Quiet since the go in both call notes and HubSpot tickets: two sources, one direct.
  const two = [...before('a').map(on('call_notes')), ...before('a').map(on('support_tickets'))]
  assert.equal(readTopic(two, watch, 'a', day(180)).solved, true)
  assert.equal(readTopic(two, watch, 'a', day(120)).solved, false, 'better at 90 days, but not confirmed until 180')
  assert.equal(readTopic(two, watch, 'a', day(60)).solved, false, 'not before it is confirmed at the 90-day review')
  const ticketsOnly = [...before('a').map(on('support_tickets'))]
  assert.equal(readTopic(ticketsOnly, watch, 'a', day(180)).status, 'resolved')
  assert.equal(readTopic(ticketsOnly, watch, 'a', day(180)).solved, false, 'one source, and not a direct one')
  const s = (channel: string, direction: 'better' | 'worse' | 'unclear') => ({ channel, direction, reason: '' })
  const base = { status: 'resolved' as const, confidence: 'confirmed' as const }
  assert.equal(isSolved({ ...base, sources: [s('support_tickets', 'better'), s('other', 'better')] }), false, 'two sources, but neither direct')
  assert.equal(isSolved({ ...base, sources: [s('slack', 'better'), s('salesforce', 'better'), s('support_tickets', 'worse')] }), false, 'a source that says worse stops it')
  assert.equal(isSolved({ ...base, sources: [s('slack', 'better'), s('call_notes', 'unclear')] }), false, 'silence is not agreement')
  assert.equal(isSolved({ ...base, sources: [s('slack', 'better'), s('salesforce', 'better')] }), true)
  assert.equal(isSolved({ status: 'improving', confidence: 'confirmed', sources: [s('slack', 'better'), s('salesforce', 'better')] }), false)
})

test("people's own measure readings are one operational source: they can agree, disagree, or complete solved, never as the direct source", async () => {
  const { measureSource, withSource } = await import('./topic-verdicts.js')
  assert.equal(measureSource([]), null)
  assert.equal(measureSource([[{ on: '2026-09-01', verdict: 'worked', auto: true }]]), null, "the watch's own readings are not a person's")
  assert.equal(measureSource([[{ on: '2026-09-01', verdict: 'worked' }], [{ on: '2026-09-01', verdict: 'needs_attention' }]])?.direction, 'worse', 'any measure that needs attention')
  assert.equal(measureSource([[{ on: '2026-08-01', verdict: 'needs_attention' }, { on: '2026-09-01', verdict: 'worked' }]])?.direction, 'better', 'the newest reading of a measure counts')
  assert.equal(measureSource([[{ on: '2026-09-01', verdict: 'too_early' }]])?.direction, 'unclear')
  const on = (channel: string) => (r: SignalRow) => ({ ...r, channel })
  // Quiet in call notes alone at day 180: confirmed better, but one source.
  const r = readTopic([...before('a').map(on('call_notes'))], watch, 'a', day(180))
  assert.equal(r.solved, false)
  const agreed = withSource(r, { channel: 'launch_measures', direction: 'better', reason: '' })
  assert.deepEqual([agreed.solved, agreed.disagree, agreed.direction], [true, false, 'better'], 'the team agrees: two sources, one direct')
  const against = withSource(r, { channel: 'launch_measures', direction: 'worse', reason: '' })
  assert.deepEqual([against.solved, against.disagree, against.direction], [false, true, 'better'], 'disagreement is shown, never averaged: the direction stays what customers say')
  const ticketsOnly = readTopic([...before('a').map(on('support_tickets'))], watch, 'a', day(180))
  assert.equal(withSource(ticketsOnly, { channel: 'launch_measures', direction: 'better', reason: '' }).solved, false, 'two operational sources: no direct one')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, type SignalRow } from './closed-loop.js'
import { readTopic, type WatchLike } from './topic-verdicts.js'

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

test('confidence: too early right after the go, an early signal until 90 days, confirmed from then', () => {
  const quiet = [...before('a')]
  assert.equal(readTopic(quiet, watch, 'a', day(5)).confidence, 'too_early')
  assert.equal(readTopic(quiet, watch, 'a', day(60)).confidence, 'early')
  assert.equal(readTopic(quiet, watch, 'a', day(120)).confidence, 'confirmed')
})

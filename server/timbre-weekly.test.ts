// Harmonic drift monitoring, slice 4: the weekly run is off until an owner switches it on, checks each page once a week, keeps one report, and tells people only when something changed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { CaptureError } from './capture.js'
import { createDemoDatabase } from './test-utils.js'
import { describe } from './inbox.js'
import type { Snapshot } from './timbre-rules.js'
import { runWeeklyChecks, weekOf } from './timbre-weekly.js'
import type { CheckService } from './timbre.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const snapshot = (missingAlt: string[]): Snapshot => ({
  page: { lang: true, title: true, main: true, h1: 1 }, texts: [], colors: [{ value: '#0f172a', uses: 5 }], fonts: [{ family: 'inter', uses: 6 }], inlineStyles: 0,
  images: { total: 1, missingAlt }, controls: [], headings: [1, 2], fakeControls: [], truncated: false,
})

test('a run is for the Monday that follows the weekend it happens in', () => {
  const at = (iso: string) => weekOf(new Date(iso))
  assert.deepEqual(
    [at('2026-12-18T23:00:00Z'), at('2026-12-19T00:30:00Z'), at('2026-12-20T12:00:00Z'), at('2026-12-21T09:00:00Z'), at('2026-12-25T23:59:00Z')],
    ['2026-12-14', '2026-12-21', '2026-12-21', '2026-12-21', '2026-12-21'],
  )
})

test('weekly: off until switched on; each page once a week; a week with no change sends nothing; a slip is reported and told', async () => {
  let missing: string[] = []
  let gone = false
  const service: CheckService = async (url) => {
    if (gone && url.endsWith('b')) throw new CaptureError('That page answered with an error (404), so there is nothing to capture.')
    return { snapshot: snapshot(url.endsWith('a') ? missing : []), image: { type: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) } }
  }
  const { db } = await createDemoDatabase()
  const app = createApp({ env: { DEV_TOKEN: 's3cret', CRON_SECRET: 'cron' }, getDb: () => db, timbreCheck: service })
  const as = (who: string) => createApp({ env: { DEV_TOKEN: 's3cret', DEV_USER_EMAIL: `${who}@demo.signalflow.example` }, getDb: () => db, timbreCheck: service })
  const call = (method: string, path: string, body?: unknown, on = app) => on.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  await call('PUT', '/timbre/preview', { enabled: true })
  for (const n of ['a', 'b']) await call('POST', '/timbre/monitor/pages', { name: `Page ${n.toUpperCase()}`, url: `https://example.com/${n}` })
  const list = async () => (await call('GET', '/timbre/monitor/pages')).json()
  const run = (iso: string, budgetMs?: number) => runWeeklyChecks(db, service, { now: new Date(iso), budgetMs })
  const told = async () => (await db.query(`select recipient_id, payload, status from core.notifications where kind = 'timbre.monitor_report' order by created_at`)).rows

  assert.equal((await run('2026-12-19T01:00:00Z')).checked, 0, 'off: nothing runs')
  assert.equal((await call('PUT', '/timbre/monitor/weekly', { enabled: true }, as('alex'))).status, 403, 'owners only')
  assert.equal((await call('PUT', '/timbre/monitor/weekly', { enabled: true })).status, 200)
  assert.equal((await list()).weekly.enabled, true)

  // A call with no time left still takes one page, and says one is waiting.
  const first = await run('2026-12-19T01:00:00Z', 0)
  assert.deepEqual([first.checked, first.remaining, first.reports], [1, 1, 0])
  const second = await run('2026-12-19T02:00:00Z', 0)
  assert.deepEqual([second.checked, second.remaining, second.reports], [1, 0, 1])
  assert.deepEqual([(await run('2026-12-20T02:00:00Z')).checked, (await list()).weekly.lastRun.total], [0, 2], 'once a week')
  assert.deepEqual(await told(), [], 'a first run with nothing to compare says nothing')

  // The next week, nothing has changed.
  await run('2026-12-26T01:00:00Z')
  const quiet = (await list()).weekly.lastRun
  assert.deepEqual([quiet.week, quiet.slipped, quiet.improved, quiet.unreachable, quiet.findings], ['2026-12-28', [], [], [], 0])
  assert.deepEqual(await told(), [])

  // Then one page slips and the other can no longer be opened.
  missing = ['img.hero']
  gone = true
  await run('2027-01-02T01:00:00Z')
  const bad = (await list()).weekly.lastRun
  assert.deepEqual([bad.slipped.map((p: any) => p.name), bad.unreachable.map((p: any) => p.name), bad.findings, bad.failed], [['Page A'], ['Page B'], 1, 1])
  const sent = await told()
  const people = (await db.query(`select count(*)::int as n from core.memberships where role in ('owner', 'editor')`)).rows[0].n
  assert.equal(sent.length, people, 'owners and editors, once each')
  assert.equal(sent[0].status, 'digest', 'it waits for Monday')
  assert.deepEqual(describe('timbre.monitor_report', sent[0].payload, null), { title: 'Weekly page check: 2 pages', detail: '1 slipped, 1 could not be opened, 1 finding open', path: '/timbre/monitoring' })

  // Still broken the week after: not a change, so no second alarm.
  await run('2027-01-09T01:00:00Z')
  assert.equal((await told()).length, people)

  // The scheduler's route needs its secret.
  assert.equal((await app.request('/api/v1/cron/monitor')).status, 401)
  assert.equal((await app.request('/api/v1/cron/monitor', { headers: { authorization: 'Bearer cron' } })).status, 200)
  // One weekly run is one point on the trend.
  assert.equal((await list()).trend.length, 1, 'these runs were seconds apart')
})

// The demo's daily feed (PULSE_DEMO_FEED): one dated sample signal a day, only for a workspace that shows Conversational Intelligence in the read-only demo.
// Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { dayNumber, FEED_POOL, runDemoFeed } from './pulse-demo-feed.js'
import { fillDemoSignals } from '../scripts/demo-pulse-signals.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  const owner = createApp({ env: { DEV_TOKEN: 's3cret' }, getDb: () => db })
  const call = (method: string, path: string, body?: unknown) => owner.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const slug = ((await pg.query<any>('select slug from core.workspaces limit 1')).rows[0] as { slug: string }).slug
  return { pg, db, call, slug }
}

const DAY1 = new Date('2026-12-01T07:00:00Z')
const DAY2 = new Date('2026-12-02T07:00:00Z')
const feedSignals = (pg: any) => pg.query(`select body, occurred_on::text as d, source, external_id from core.pulse_signals where external_id like 'demo-feed-%' order by external_id`).then((r: any) => r.rows)

test('the feed adds nothing until the workspace shows Conversational Intelligence in the read-only demo', async () => {
  const { pg, db, call } = await fixture()
  assert.deepEqual(await runDemoFeed(db, DAY1), { workspaces: 0, added: 0 }, 'everything off')
  await call('PUT', '/pulse/preview', { enabled: true })
  assert.deepEqual(await runDemoFeed(db, DAY1), { workspaces: 0, added: 0 }, 'Conversational Intelligence on, but not shown in the demo: this is a real workspace, left alone')
  assert.equal((await feedSignals(pg)).length, 0)
  await call('PUT', '/pulse/preview', { enabled: false })
  await call('PUT', '/pulse/demo', { enabled: true })
  assert.deepEqual(await runDemoFeed(db, DAY1), { workspaces: 0, added: 0 }, 'shown in the demo but switched off for the workspace')
})

test('one signal a day, dated that day, added once however often the job runs, and sorted into topics without a model', async () => {
  const { pg, db, call, slug } = await fixture()
  await call('PUT', '/pulse/preview', { enabled: true })
  await call('PUT', '/pulse/demo', { enabled: true })
  await fillDemoSignals(db, slug, true)
  await call('POST', '/pulse/topics/update', {})
  const before = (await (await call('GET', '/pulse/topics')).json()).topics as any[]
  const inTopics = (list: any[]) => list.reduce((a, t) => a + t.signals, 0)

  assert.deepEqual(await runDemoFeed(db, DAY1), { workspaces: 1, added: 1 })
  assert.deepEqual(await runDemoFeed(db, DAY1), { workspaces: 1, added: 0 }, 'the hourly job runs again the same day: nothing more')
  const rows = await feedSignals(pg)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].d, '2026-12-01', 'dated that day')
  assert.equal(rows[0].body, FEED_POOL[dayNumber(DAY1) % FEED_POOL.length].body)
  const after = (await (await call('GET', '/pulse/topics')).json()).topics as any[]
  assert.ok(inTopics(after) > inTopics(before), 'topics grew without anyone pressing Update topics')
  assert.equal((await pg.query<any>(`select count(*)::int as n from core.pulse_topic_signals ts join core.pulse_signals s on s.id = ts.signal_id where s.external_id like 'demo-feed-%'`)).rows[0].n, 1, 'the new signal is in a topic')
  assert.equal((await pg.query<any>(`select count(*)::int as n from core.ai_usage`)).rows[0].n, 0, 'no model call was made or priced')

  assert.deepEqual(await runDemoFeed(db, DAY2), { workspaces: 1, added: 1 }, 'the next day adds the next one')
  const two = await feedSignals(pg)
  assert.equal(two.length, 2)
  assert.notEqual(two[0].body, two[1].body)
})

test('the pool is varied: both channels, praise and questions as well as problems, no repeats', () => {
  assert.equal(new Set(FEED_POOL.map((f) => f.body)).size, FEED_POOL.length, 'no two signals say the same thing')
  assert.ok(FEED_POOL.length >= 28, 'about a month before one repeats')
  assert.ok(FEED_POOL.some((f) => f.source === 'slack') && FEED_POOL.some((f) => f.source === 'notes'))
  assert.ok(FEED_POOL.some((f) => f.kind === 'praise') && FEED_POOL.some((f) => f.kind === 'request') && FEED_POOL.some((f) => f.kind === 'complaint'))
})

test('the hourly route runs the feed only when PULSE_DEMO_FEED is "true"', async () => {
  const { pg, db, call } = await fixture()
  await call('PUT', '/pulse/preview', { enabled: true })
  await call('PUT', '/pulse/demo', { enabled: true })
  const app = (feed?: string) => createApp({ env: { DEV_TOKEN: 's3cret', CRON_SECRET: 'cron-s3cret', ...(feed ? { PULSE_DEMO_FEED: feed } : {}) }, getDb: () => db })
  const run = async (a: ReturnType<typeof app>) => (await a.request('/api/v1/cron/digest', { headers: { authorization: 'Bearer cron-s3cret' } })).json()
  assert.equal((await run(app())).demoFeed, undefined, 'off by default')
  assert.equal((await feedSignals(pg)).length, 0)
  const body = await run(app('true'))
  assert.equal(body.demoFeed.workspaces, 1)
  assert.equal((await feedSignals(pg)).length, 1, 'on: today\'s signal was added')
})

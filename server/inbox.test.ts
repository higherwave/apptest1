// The in-app bell: what is shown, in whose bell, and what reading does. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase } from './test-utils.js'
import { fillDemoSignals } from '../scripts/demo-pulse-signals.js'
import { describe, demoInbox, INBOX_KINDS } from './inbox.js'
import { runPulseAlerts } from './pulse-alerts.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

test('every kind the bell shows has words and a place to go, and says titles and counts only', () => {
  for (const kind of INBOX_KINDS) {
    const d = describe(kind, { launchId: '11111111-1111-1111-1111-111111111111', steps: ['legal'], away: 'Ravi', items: [{ topicId: 't1', line: 'Trust: now number 1 in Top Priorities (4 signals from 2 accounts)' }], added: 3, topics: 6 }, 'Spring release')
    assert.ok(d.title.length > 0, kind)
    assert.match(d.path, /^\//, kind)
  }
  assert.deepEqual(describe('launch.requested', { launchId: 'L', steps: ['legal'] }, 'Spring release'), { title: 'Spring release: your answer is needed', detail: 'Waiting on you: Legal', path: '/launches/L?step=legal' })
  assert.equal(describe('launch.storyboard', { launchId: 'L' }, 'Spring release').path, '/launches/L?tab=brief')
  const one = describe('pulse.alert', { items: [{ topicId: 't1', line: 'Trust: rising fast (5 signals from 3 accounts)' }] }, null)
  assert.equal(one.title, 'Trust: rising fast (5 signals from 3 accounts)')
  assert.equal(one.path, '/pulse/topics/t1')
  const many = describe('pulse.alert', { items: [{ topicId: 'a', line: 'A' }, { topicId: 'b', line: 'B' }] }, null)
  assert.equal(many.title, '2 alerts in Conversational Intelligence')
  assert.equal(many.path, '/pulse')
  assert.equal(describe('launch.requested', {}, null).title, 'A launch: your answer is needed')
})

async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  await pg.query(`update core.users set email = replace(email, 'demo.signalflow.example', 'acme-research.com') where email like '%@demo.signalflow.example'`)
  const mailer = recordingMailer()
  const env = { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', BETTER_AUTH_SECRET: 'z'.repeat(40) }
  const as = (who: string) => createApp({ env: { ...env, DEV_USER_EMAIL: `${who}@acme-research.com` }, getDb: () => db, mailer })
  const call = (app: ReturnType<typeof as>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const david = as('david')
  const slug = ((await pg.query<any>('select slug from core.workspaces limit 1')).rows[0] as { slug: string }).slug
  await call(david, 'PUT', '/pulse/preview', { enabled: true })
  await fillDemoSignals(db, slug, true)
  await call(david, 'POST', '/pulse/topics/update', {})
  const id = async (who: string) => ((await pg.query<any>(`select id from core.users where email = $1`, [`${who}@acme-research.com`])).rows[0] as { id: string }).id
  return { pg, db, mailer, env, as, call, david, id }
}
const trigger = async (f: Awaited<ReturnType<typeof fixture>>) => {
  await runPulseAlerts({ db: f.db, env: f.env, mailer: f.mailer })
  const state = (await f.pg.query<any>(`select alert_state from core.pulse_state`)).rows[0].alert_state as Record<string, string[]>
  const topic = Object.keys(state).find((k) => state[k].includes('top'))!
  await f.pg.query(`update core.pulse_state set alert_state = $1`, [JSON.stringify({ ...state, [topic]: [] })])
  await runPulseAlerts({ db: f.db, env: f.env, mailer: f.mailer })
  return topic
}

test('an alert shows in the bell of the owner it was sent to, unread, leading to the topic; opening it marks it read', async () => {
  const f = await fixture()
  const topic = await trigger(f)
  const bell = await (await f.call(f.david, 'GET', '/notifications')).json()
  assert.equal(bell.unread, 1)
  assert.equal(bell.items[0].kind, 'pulse.alert')
  assert.equal(bell.items[0].path, `/pulse/topics/${topic}`)
  assert.match(`${bell.items[0].title} ${bell.items[0].detail}`, /Top Priorities/)
  assert.equal(bell.items[0].read, false)
  assert.equal((await f.call(f.david, 'POST', '/notifications/read', { ids: [bell.items[0].id] })).status, 204)
  const after = await (await f.call(f.david, 'GET', '/notifications')).json()
  assert.equal(after.unread, 0)
  assert.equal(after.items[0].read, true)
})

test('one person never sees or clears another person\'s messages', async () => {
  const f = await fixture()
  await trigger(f)
  const mine = (await (await f.call(f.david, 'GET', '/notifications')).json()).items[0].id
  const sam = f.as('sam')
  assert.deepEqual((await (await f.call(sam, 'GET', '/notifications')).json()).items, [])
  await f.call(sam, 'POST', '/notifications/read', { ids: [mine] })
  await f.call(sam, 'POST', '/notifications/read', { all: true })
  assert.equal((await (await f.call(f.david, 'GET', '/notifications')).json()).unread, 1, 'still unread for the person it was for')
})

test('someone who turned the emails off still gets the news in the bell, and no email', async () => {
  const f = await fixture()
  await f.call(f.david, 'PUT', '/notifications/preferences', { alertsEnabled: false })
  await trigger(f)
  assert.equal(f.mailer.sent.length, 0)
  const bell = await (await f.call(f.david, 'GET', '/notifications')).json()
  assert.equal(bell.unread, 1)
  assert.equal((await f.pg.query<any>(`select status from core.notifications where kind = 'pulse.alert'`)).rows[0].status, 'skipped')
})

test('a launch message is in the bell of the person it was sent to, with the launch\'s name and its page', async () => {
  const f = await fixture()
  const launch = (await f.pg.query<any>(`select id, name, workspace_id from delivery.launches limit 1`)).rows[0]
  const ws = launch?.workspace_id ?? ((await f.pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  await f.pg.query(`insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, payload, status) values ($1, $2, 'launch.requested', 'k1', $3, 'sent')`, [ws, await f.id('david'), JSON.stringify({ launchId: launch?.id ?? '00000000-0000-0000-0000-000000000000', steps: ['legal', 'marketing'] })])
  await f.pg.query(`insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, payload, status) values ($1, $2, 'digest.incomplete_work', 'k2', '{}', 'sent')`, [ws, await f.id('david')])
  const bell = await (await f.call(f.david, 'GET', '/notifications')).json()
  assert.equal(bell.items.length, 1, 'the daily reminder is not in the bell')
  assert.match(bell.items[0].title, launch ? new RegExp(`^${launch.name}: your answer is needed`) : /A launch: your answer is needed/)
  assert.equal(bell.items[0].detail, 'Waiting on you: Legal, Marketing')
  assert.match(bell.items[0].path, /^\/launches\//)
})

test('the read-only demo visitor sees sample lines and nothing is stored; messages older than 60 days drop out', async () => {
  const f = await fixture()
  assert.equal(demoInbox().items.length, 4)
  const visitor = createApp({ env: { BETTER_AUTH_URL: 'https://app.example.test' }, getDb: () => f.db, mailer: f.mailer })
  const res = await visitor.request('/api/v1/notifications')
  if (res.status === 200) {
    const body = await res.json()
    assert.ok(body.items.every((i: any) => i.id.startsWith('demo-')))
    assert.equal((await visitor.request('/api/v1/notifications/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ all: true }) })).status, 204)
  }
  const ws = ((await f.pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  await f.pg.query(`insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, payload, status, created_at) values ($1, $2, 'pulse.digest', 'old', '{}', 'sent', now() - interval '61 days')`, [ws, await f.id('david')])
  assert.equal((await (await f.call(f.david, 'GET', '/notifications')).json()).items.length, 0)
})

test('Unread and History each keep their own newest messages, and the unread count covers every unread one', async () => {
  const f = await fixture()
  const ws = ((await f.pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  const me = await f.id('david')
  for (let i = 0; i < 35; i++) await f.pg.query(`insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, payload, status, created_at, read_at) values ($1, $2, 'pulse.digest', $3, '{}', 'sent', now() - ($4 || ' hours')::interval, $5)`, [ws, me, `d${i}`, String(i + 1), i < 3 ? new Date() : null])
  const bell = await (await f.call(f.david, 'GET', '/notifications')).json()
  assert.equal(bell.unread, 32, 'all 32 unread are counted')
  assert.equal(bell.items.filter((i: any) => !i.read).length, 30, 'the Unread list is capped at 30')
  assert.equal(bell.items.filter((i: any) => i.read).length, 3, 'the read ones are in History')
})

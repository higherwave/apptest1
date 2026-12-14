// My notifications: a person's week in sections, and the week a link in an older email opens. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase } from './test-utils.js'
import { fillDemoSignals } from '../scripts/demo-pulse-signals.js'
import { demoMyNotifications, periodOf, SECTION_OF } from './my-notifications.js'
import { describe, INBOX_KINDS } from './inbox.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

test('a week is the seven days before its Monday (what that Monday\'s email summarised); no week, or a bad one, is the last seven days', () => {
  const now = new Date('2026-12-16T12:00:00Z')
  const w = periodOf('2026-12-14', now)
  assert.equal(w.week, '2026-12-14')
  assert.equal(w.from.toISOString(), '2026-12-07T00:00:00.000Z')
  assert.equal(w.to.toISOString(), '2026-12-14T00:00:00.000Z')
  for (const bad of [null, 'monday', '2026-13-40']) {
    const p = periodOf(bad, now)
    assert.equal(p.week, null)
    assert.equal(p.to.toISOString(), now.toISOString())
    assert.equal(p.from.toISOString(), '2026-12-09T12:00:00.000Z')
  }
})

test('every kind a section gathers is one the bell shows, so the page and the bell use the same words', () => {
  for (const kind of Object.keys(SECTION_OF)) assert.ok(INBOX_KINDS.includes(kind), kind)
  assert.equal(describe('pulse.digest', { week: '2026-12-14', added: 3, topics: 5 }, null).path, '/my-notifications?week=2026-12-14')
  assert.equal(describe('pulse.digest', {}, null).path, '/my-notifications')
})

test('the demo week is Anchor CX, with links that stay inside the app', () => {
  const d = demoMyNotifications()
  assert.ok(d.sections.length >= 4)
  assert.equal(d.sections[0].key, 'waiting')
  for (const s of d.sections) for (const i of s.items) assert.match(i.path, /^\//)
})

async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  await pg.query(`update core.users set email = replace(email, 'demo.signalflow.example', 'acme-research.com') where email like '%@demo.signalflow.example'`)
  const mailer = recordingMailer()
  const env = { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', BETTER_AUTH_SECRET: 'z'.repeat(40) }
  const as = (who: string) => createApp({ env: { ...env, DEV_USER_EMAIL: `${who}@acme-research.com` }, getDb: () => db, mailer })
  const call = (app: ReturnType<typeof as>, path: string) => app.request(`/api/v1${path}`, { method: 'GET', headers })
  const david = as('david')
  const ws = ((await pg.query<any>(`select id, slug from core.workspaces limit 1`)).rows[0] as { id: string; slug: string })
  await david.request('/api/v1/pulse/preview', { method: 'PUT', headers, body: JSON.stringify({ enabled: true }) })
  await fillDemoSignals(db, ws.slug, true)
  await david.request('/api/v1/pulse/topics/update', { method: 'POST', headers, body: '{}' })
  const id = async (who: string) => ((await pg.query<any>(`select id from core.users where email = $1`, [`${who}@acme-research.com`])).rows[0] as { id: string }).id
  const project = ((await pg.query<any>(`select id from core.projects where workspace_id = $1 limit 1`, [ws.id])).rows[0] as { id: string }).id
  const launch = ((await pg.query<any>(`select id from delivery.launches where project_id = $1`, [project])).rows[0] ?? (await pg.query<any>(`insert into delivery.launches (workspace_id, project_id, name) values ($1, $2, 'Spring release') returning id`, [ws.id, project])).rows[0]) as { id: string }
  const tell = (who: string, kind: string, key: string, payload: Record<string, unknown>, at: string) =>
    id(who).then((u) => pg.query(`insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, payload, status, created_at) values ($1, $2, $3, $4, $5, 'sent', $6)`, [ws.id, u, kind, key, JSON.stringify(payload), at]))
  return { pg, db, as, call, david, ws, launch, tell }
}

test('the page puts each of the week\'s messages in its section, with the launch as it stands now; an older week opens with its own messages', async () => {
  const f = await fixture()
  const recent = new Date(Date.now() - 2 * 86_400_000).toISOString()
  await f.tell('david', 'launch.answered', 'a1', { launchId: f.launch.id, steps: ['legal'] }, recent)
  await f.tell('david', 'launch.readings_due', 'a2', { launchId: f.launch.id }, recent)
  await f.tell('david', 'launch.requested', 'a3', { launchId: f.launch.id, steps: ['legal'] }, recent) // an ask: shown through Waiting on you, not as a message
  await f.tell('david', 'launch.storyboard', 'old', { launchId: f.launch.id }, '2026-11-25T10:00:00Z')

  const now = await (await f.call(f.david, '/notifications/weekly')).json()
  assert.equal(now.week, null)
  const keys = now.sections.map((s: any) => s.key)
  const launches = now.sections.find((s: any) => s.key === 'launches')
  assert.equal(launches.items.length, 1)
  assert.match(launches.items[0].title, /a step was answered/)
  assert.equal(launches.items[0].state, 'In review', 'not signed off yet')
  assert.ok(keys.includes('todo'))
  assert.ok(!keys.includes('releases'), 'the storyboard message is from an older week')
  assert.ok(keys.includes('topics'), 'the owner is given Pulse')
  assert.ok(now.sections.find((s: any) => s.key === 'topics').items.every((i: any) => i.path.startsWith('/pulse')))
  assert.ok(keys.indexOf('launches') < keys.indexOf('topics'), 'sections keep their order')
  for (const s of now.sections) assert.ok(s.items.length > 0 && s.summary.length > 0, `${s.key} is shown only with something in it`)

  const old = await (await f.call(f.david, '/notifications/weekly?week=2026-11-30')).json()
  assert.equal(old.week, '2026-11-30')
  assert.deepEqual(old.sections.find((s: any) => s.key === 'releases')?.items.map((i: any) => i.title.includes('storyboard')), [true])
  assert.ok(!old.sections.some((s: any) => s.key === 'launches'), 'this week\'s answer is not in that week')
})

test('a person sees only their own messages, and Customer topics only when Pulse is given to them', async () => {
  const f = await fixture()
  await f.tell('david', 'launch.answered', 'b1', { launchId: f.launch.id, steps: ['legal'] }, new Date().toISOString())
  const editor = ((await f.pg.query<any>(`select u.email from core.memberships m join core.users u on u.id = m.user_id where m.role = 'editor' limit 1`)).rows[0] as { email: string }).email.split('@')[0]
  const theirs = await (await f.call(f.as(editor), '/notifications/weekly')).json()
  assert.ok(!theirs.sections.some((s: any) => s.key === 'launches'), 'not david\'s messages')
  assert.ok(!theirs.sections.some((s: any) => s.key === 'topics'), 'an editor without Pulse')
})

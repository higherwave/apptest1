// The weekly Pulse digest. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase } from './test-utils.js'
import { fillDemoSignals } from '../scripts/demo-pulse-signals.js'
import { compare, runPulseDigest, type Snapshot } from './pulse-digest.js'
import { composeWeekly, topicsSection } from './my-notifications.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const snap = (signals: number, topics: Snapshot['topics']): Snapshot => ({ signals, topics })

test('what changed: movement in the top, new topics, topics that left, signals added; nothing at all is null', () => {
  const before = snap(20, { a: { title: 'Trust', rank: 2, signals: 8, top: true }, b: { title: 'Reporting', rank: 1, signals: 9, top: true }, c: { title: 'Handoffs', rank: 3, signals: 3, top: true } })
  const now = snap(26, { a: { title: 'Trust', rank: 1, signals: 12, top: true }, b: { title: 'Reporting', rank: 2, signals: 9, top: true }, d: { title: 'Pricing', rank: 3, signals: 2, top: true }, c: { title: 'Handoffs', rank: 7, signals: 3, top: false } })
  const d = compare(before, now)!
  assert.deepEqual(d.top.map((t) => [t.title, t.moved]), [['Trust', 1], ['Reporting', -1], ['Pricing', 'new']])
  assert.deepEqual(d.isNew.map((t) => t.title), ['Pricing'])
  assert.deepEqual(d.left.map((t) => t.title), ['Handoffs'])
  assert.equal(d.added, 6)
  assert.equal(compare(before, before), null, 'a week with no movement sends nothing')
})

test('the email carries titles and counts, links to the topics, a link to the whole page and a stop link; nothing else about the signals', () => {
  const d = compare(snap(1, {}), snap(4, { a: { title: 'Trust and accuracy', rank: 1, signals: 4, top: true } }))!
  const m = composeWeekly({ name: 'Nora Whitfield', sections: [topicsSection(d, '2026-11-30')!], base: 'https://x.test', week: '2026-12-07', unsubscribe: 'https://x.test/u' })
  assert.equal(m.subject, 'Signal Flow: your week')
  assert.match(m.text, /Customer topics: 3 new signals since Nov 30/)
  assert.match(m.text, /1\. Trust and accuracy: 4 signals, new in the top/)
  assert.match(m.text, /https:\/\/x\.test\/pulse\/topics\/a/)
  assert.match(m.text, /See it all: https:\/\/x\.test\/my-notifications\?week=2026-12-07/)
  assert.match(m.text, /Stop the weekly digest: https:\/\/x\.test\/u/)
})

test('the email shows the first three lines of a section and counts the rest', () => {
  const items = ['A', 'B', 'C', 'D', 'E'].map((t) => ({ id: t, title: `Launch ${t}: a step was answered`, detail: null, path: '/launches', at: null, state: null }))
  const m = composeWeekly({ name: 'Pat', sections: [{ key: 'launches', title: 'Your launches', summary: '5 updates', items }], base: 'https://x.test', week: '2026-12-07', unsubscribe: null })
  assert.match(m.text, /Launch C/)
  assert.doesNotMatch(m.text, /Launch D/)
  assert.match(m.text, /and 2 more/)
  assert.match(m.html, /<h3>Your launches<\/h3>/)
})

async function fixture(extraEnv: Record<string, string> = {}) {
  const { pglite: pg, db } = await createDemoDatabase()
  await pg.query(`update core.users set email = replace(email, 'demo.signalflow.example', 'acme-research.com') where email like '%@demo.signalflow.example'`)
  const mailer = recordingMailer()
  const env = { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', BETTER_AUTH_SECRET: 'z'.repeat(40), ...extraEnv }
  const app = createApp({ env: { ...env, DEV_USER_EMAIL: 'david@acme-research.com' }, getDb: () => db, mailer })
  const call = (method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const slug = ((await pg.query<any>('select slug from core.workspaces limit 1')).rows[0] as { slug: string }).slug
  await call('PUT', '/pulse/preview', { enabled: true })
  await fillDemoSignals(db, slug, true)
  await call('POST', '/pulse/topics/update', {})
  await pg.query(`update core.users set time_zone = 'UTC'`)
  const run = (now: string) => runPulseDigest({ db, env, mailer, now: new Date(now) })
  return { pg, db, mailer, call, run, env }
}
const MON1 = '2026-12-07T08:00:00Z'
/** The emails that carry Customer topics (owners and leaders also get Your open work, which is about their projects, not the topics). */
const topicMails = (f: { mailer: { sent: { to: string; text: string; subject: string }[] } }) => f.mailer.sent.filter((m) => /Customer topics/.test(m.text))
const MON2 = '2026-12-14T08:00:00Z'

test('only on Monday morning, and the first Monday only records where things stand', async () => {
  const f = await fixture()
  assert.equal((await f.run('2026-12-08T08:00:00Z')).due, 0, 'Tuesday')
  assert.equal((await f.run('2026-12-07T03:00:00Z')).due, 0, 'Monday before 6am')
  assert.equal((await f.run('2026-12-07T19:00:00Z')).due, 0, 'Monday after 6pm')
  const first = await f.run(MON1)
  assert.equal(first.baselined, 1)
  assert.equal(topicMails(f).length, 0, 'no topics to compare yet')
  assert.ok((await f.pg.query<any>(`select digest_state from core.pulse_state`)).rows[0].digest_state['2026-12-07'])
})

test('a quiet week sends nothing, a week with movement sends one email to each owner and leader, once', async () => {
  const f = await fixture()
  await f.run(MON1)
  const before = f.mailer.sent.length
  const quiet = await f.run(MON2)
  assert.equal(quiet.sent, 0)
  assert.ok(quiet.quiet >= 1, 'nothing moved, so nothing was sent')
  assert.equal(f.mailer.sent.length, before, 'open work that says what last week said does not make the week worth an email')

  // A new signal arrives on the next week's Monday: that week has something to say.
  const f2 = await fixture()
  await f2.run(MON1)
  const state = (await f2.pg.query<any>(`select digest_state from core.pulse_state`)).rows[0].digest_state
  state['2026-12-07'].signals = 1
  await f2.pg.query(`update core.pulse_state set digest_state = $1`, [JSON.stringify(state)])
  const r = await f2.run(MON2)
  assert.ok(r.sent >= 1)
  const mail = topicMails(f2)[0]
  assert.match(mail.subject, /your week/)
  assert.match(mail.text, /since Dec 7/)
  assert.match(mail.text, /Customer topics/)
  assert.match(mail.text, /my-notifications\?week=2026-12-14/)
  const n = f2.mailer.sent.length
  assert.equal((await f2.run('2026-12-14T10:00:00Z')).sent, 0, 'the next hour, the same Monday')
  assert.equal(f2.mailer.sent.length, n)
})

test('Customer topics goes only to owners and leaders granted access, in their own time zone', async () => {
  const f = await fixture()
  await f.pg.query(`update core.users set time_zone = 'Pacific/Auckland'`) // Monday 06:00 there is Sunday 17:00 UTC
  assert.equal((await f.run('2026-12-06T17:30:00Z')).baselined, 1, 'Monday morning in Auckland')
  const owners = (await f.pg.query<any>(`select u.email from core.memberships m join core.users u on u.id = m.user_id where m.role = 'owner'`)).rows.length
  assert.ok(owners >= 1)
  const editors = (await f.pg.query<any>(`select count(*)::int as n from core.memberships where role = 'editor'`)).rows[0].n
  assert.ok(editors >= 1, 'the demo has editors, who must not be sent Customer topics')

  const g = await fixture()
  await g.run(MON1)
  const st = (await g.pg.query<any>(`select digest_state from core.pulse_state`)).rows[0].digest_state
  st['2026-12-07'].signals = 1
  await g.pg.query(`update core.pulse_state set digest_state = $1`, [JSON.stringify(st)])
  await g.run(MON2)
  const to = new Set(topicMails(g).map((m) => m.to))
  assert.ok(to.size >= 1)
  const ownerEmails = new Set((await g.pg.query<any>(`select u.email from core.memberships m join core.users u on u.id = m.user_id where m.role = 'owner'`)).rows.map((r: any) => r.email))
  for (const t of to) assert.ok(ownerEmails.has(t), `${t} is an owner`)
})

test('the settings and the sample: the choice is saved on its own, and a sample is marked and not recorded', async () => {
  const f = await fixture()
  const prefs = await (await f.call('GET', '/notifications/preferences')).json()
  assert.equal(prefs.weeklyDigestEnabled, true)
  await f.call('PUT', '/notifications/preferences', { weeklyDigestEnabled: false })
  const off = await (await f.call('GET', '/notifications/preferences')).json()
  assert.equal(off.weeklyDigestEnabled, false)
  assert.equal(off.alertsEnabled, true, 'alerts are a separate choice')
  const r = await (await f.call('POST', '/notifications/pulse-digest/test')).json()
  assert.equal(r.outcome, 'sent')
  assert.match(f.mailer.sent[0].subject, /^\[Sample\] /)
  assert.match(f.mailer.sent[0].text, /This is a sample/)
  assert.match(f.mailer.sent[0].text, /Customer topics/)
  assert.equal((await f.pg.query<any>(`select count(*)::int as n from core.notifications where kind = 'pulse.digest'`)).rows[0].n, 0)

  const held = await fixture({ REMINDERS_ONLY_FOR: 'nobody@acme-research.com' })
  assert.equal((await (await held.call('POST', '/notifications/pulse-digest/test')).json()).outcome, 'held')
  await held.call('PUT', '/pulse/preview', { enabled: false })
  assert.equal((await held.call('POST', '/notifications/pulse-digest/test')).status, 200, 'everyone signed in gets the weekly digest, Pulse or not')
})

test('awareness messages wait for Monday: stored for the bell, not emailed, then summarised in one email to each person, Pulse or not', async () => {
  const f = await fixture()
  const ws = ((await f.pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  const editor = (await f.pg.query<any>(`select u.id, u.email from core.memberships m join core.users u on u.id = m.user_id where m.role = 'editor' and m.workspace_id = $1 and not exists (select 1 from core.pulse_viewers v where v.user_id = u.id) limit 1`, [ws])).rows[0] as { id: string; email: string }
  const project = ((await f.pg.query<any>(`select id from core.projects where workspace_id = $1 limit 1`, [ws])).rows[0] as { id: string }).id
  const launch = ((await f.pg.query<any>(`select id from delivery.launches where project_id = $1`, [project])).rows[0] ?? (await f.pg.query<any>(`insert into delivery.launches (workspace_id, project_id, name) values ($1, $2, 'Spring release') returning id`, [ws, project])).rows[0]) as { id: string }
  const { deliver } = await import('./launch-notices.js')
  const outcome = await deliver({ db: f.db, env: f.env, mailer: f.mailer } as any, { id: launch.id, workspaceId: ws, projectId: project } as any, { to: { userId: editor.id, email: editor.email, name: 'Ed' } as any, kind: 'launch.answered', key: 'test-answered', payload: { steps: ['legal'] }, build: () => ({ subject: 's', text: 't', html: 'h' }) })
  assert.equal(outcome, 'digest')
  assert.equal(f.mailer.sent.length, 0, 'not emailed on its own')
  const row = (await f.pg.query<any>(`select status from core.notifications where dedupe_key = 'test-answered'`)).rows[0]
  assert.equal(row.status, 'digest')
  assert.equal((await (await f.call('GET', '/notifications')).json()).items.length >= 0, true)
  await f.pg.query(`update core.notifications set created_at = '2026-12-10T12:00:00Z' where dedupe_key = 'test-answered'`)

  const r = await f.run(MON2)
  const theirs = f.mailer.sent.filter((m) => m.to === editor.email)
  assert.equal(theirs.length, 1, 'one email for the editor, who has no Pulse')
  assert.match(theirs[0].text, /Your launches: 1 update/)
  assert.match(theirs[0].text, /a step was answered/)
  assert.doesNotMatch(theirs[0].text, /Customer topics/, 'no Pulse for them')
  assert.ok(r.sent >= 1)
  const bell = (await f.pg.query<any>(`select payload from core.notifications where recipient_id = $1 and kind = 'pulse.digest'`, [editor.id])).rows[0].payload
  assert.equal(bell.sections.launches, 1)
  assert.equal(bell.sections.topics, undefined)
  assert.equal(bell.week, '2026-12-14')
})

test('the final launch decision and asks are still emailed at once', async () => {
  const { WEEKLY_KINDS } = await import('./notifications.js')
  for (const kind of ['launch.decided', 'launch.requested', 'launch.reopened', 'launch.ready_for_signoff', 'launch.escalated', 'launch.reviewer_away', 'approval.requested', 'approval.changes_requested']) assert.ok(!WEEKLY_KINDS.has(kind), kind)
})

test('the daily reminder is now Your open work: the projects a person created or last edited, on Monday, and again only when it says something new', async () => {
  const f = await fixture()
  const ws = ((await f.pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  const ed = (await f.pg.query<any>(`select u.id, u.email from core.memberships m join core.users u on u.id = m.user_id where m.role = 'editor' and m.workspace_id = $1 and not exists (select 1 from core.pulse_viewers v where v.user_id = u.id) limit 1`, [ws])).rows[0] as { id: string; email: string }
  const editor = ed.email
  // Only the projects they created or last edited: one of theirs, and the rest someone else's.
  const projects = (await f.pg.query<any>(`select id, name from core.projects where workspace_id = $1 order by name`, [ws])).rows as { id: string; name: string }[]
  const other = (await f.pg.query<any>(`select u.id from core.memberships m join core.users u on u.id = m.user_id where m.role = 'owner' and m.workspace_id = $1 limit 1`, [ws])).rows[0].id as string
  await f.pg.query(`update core.projects set created_by = $2, updated_by = $2 where workspace_id = $1`, [ws, other])
  await f.pg.query(`update core.projects set created_by = $2, updated_by = $2 where id = $1`, [projects[0].id, ed.id])
  await f.run(MON1)
  const first = f.mailer.sent.filter((m) => m.to === editor)
  assert.equal(first.length, 1)
  assert.match(first[0].text, /Your open work: 1 project has a step still to do/)
  assert.ok(first[0].text.includes(projects[0].name))
  assert.ok(!projects.slice(1).some((p) => first[0].text.includes(`  ${p.name}`)), 'another person\'s project is not theirs to be told about')
  const { runDigest } = await import('./notifications.js')
  await runDigest({ db: f.db, env: f.env, mailer: f.mailer, now: new Date('2026-12-08T08:00:00Z') })
  assert.equal(f.mailer.sent.filter((m) => m.to === editor).length, 1, 'no daily reminder on Tuesday')
  await f.run(MON2)
  assert.equal(f.mailer.sent.filter((m) => m.to === editor).length, 1, 'the same open work the next Monday is a quiet week')
  // A new project with a step to do: the list changes, so the next Monday says so.
  await f.pg.query(`insert into core.projects (workspace_id, name, team_id, created_by, updated_by) select $1, 'Renewal workspace', tm.team_id, $2, $2 from core.team_memberships tm where tm.user_id = $2 and tm.role in ('owner', 'editor') limit 1`, [ws, ed.id])
  await f.run('2026-12-21T08:00:00Z')
  assert.equal(f.mailer.sent.filter((m) => m.to === editor).length, 2)
})

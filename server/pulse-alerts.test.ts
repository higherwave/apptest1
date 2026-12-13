// Pulse alerts: event-driven email, titles and counts only. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase } from './test-utils.js'
import { fillDemoSignals } from '../scripts/demo-pulse-signals.js'
import { alertLine, arrThreshold, composeAlerts, conditionsNow, runPulseAlerts, type Alert } from './pulse-alerts.js'
import { unsubscribeValid } from './notifications.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const topic = (o: Record<string, unknown>) => ({ id: 't', title: 'T', quiet: false, trend: 'steady', signals: 5, arr: null, projects: [], researched: [], rank: 1, reach: 2, standing: 'active', addressed: null, ...o }) as any

test('the states a topic is in: top priorities, rising fast, large ARR, high-ranked with no research', () => {
  const topics = [
    topic({ id: 'a', trend: 'rising', arr: 900_000 }),
    topic({ id: 'b', projects: [{ id: 'p', name: 'P' }] }),
    ...['d', 'e', 'f', 'g'].map((id) => topic({ id })),
    topic({ id: 'h', trend: 'rising', signals: 2 }),
    topic({ id: 'c', quiet: true, standing: 'quiet' }), // the server lists quiet topics after the active ones
    topic({ id: 'w', addressed: { status: 'watching' } }),
    topic({ id: 'x', addressed: { status: 'still_raised' }, arr: 900_000 }),
  ]
  const now = conditionsNow(topics, 250_000)
  assert.deepEqual(now.get('a'), ['top', 'rising', 'arr', 'unresearched'])
  assert.deepEqual(now.get('b'), ['top'], 'a topic with a project is researched')
  assert.deepEqual(now.get('c'), [], 'a quiet topic is not in Top Priorities')
  assert.deepEqual(now.get('g'), ['top', 'unresearched'], 'the sixth topic that is not quiet is still in')
  assert.deepEqual(now.get('h'), [], 'the seventh is outside the top six, and two signals are not rising fast')
  assert.deepEqual(now.get('w'), [], 'a launched topic raises nothing while it is watched')
  assert.deepEqual(now.get('x'), ['arr'], 'one customers still raise after its launch alerts like any other')
})

test('an alert line and the email carry titles and counts only, with a link to the topic and a way to stop', () => {
  const alerts: Alert[] = [{ key: 'k', topicId: 'abc', title: 'Trust and accuracy', condition: 'top', rank: 2, signals: 14, accounts: 6, arr: null }, { key: 'k2', topicId: 'def', title: 'Reporting', condition: 'arr', rank: 4, signals: 1, accounts: 1, arr: 1_200_000 }]
  assert.equal(alertLine(alerts[0]), 'Trust and accuracy: now number 2 in Top Priorities (14 signals from 6 accounts)')
  assert.equal(alertLine(alerts[1]), 'Reporting: $1,200,000 ARR at stake (1 signal from 1 account)')
  const m = composeAlerts({ name: 'Nora Whitfield', alerts, base: 'https://x.test', unsubscribe: 'https://x.test/u' })
  assert.equal(m.subject, 'Signal Flow: 2 alerts in Pulse')
  assert.match(m.text, /https:\/\/x\.test\/pulse\/topics\/abc/)
  assert.match(m.text, /Stop these alerts: https:\/\/x\.test\/u/)
  assert.match(m.html, /<a href="https:\/\/x\.test\/pulse\/topics\/def">/)
})

test('the ARR threshold is settable and falls back to a default', () => {
  assert.equal(arrThreshold({}), 250_000)
  assert.equal(arrThreshold({ PULSE_ALERT_ARR: '1000000' }), 1_000_000)
  assert.equal(arrThreshold({ PULSE_ALERT_ARR: 'x' }), 250_000)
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
  const run = (now = new Date('2026-12-03T12:00:00Z')) => runPulseAlerts({ db, env, mailer, now })
  const state = async () => (await pg.query<any>(`select alert_state from core.pulse_state`)).rows[0].alert_state as Record<string, string[]>
  return { pg, db, mailer, call, run, state, env }
}

test('the first check only records where things stand and sends nothing', async () => {
  const f = await fixture()
  const r = await f.run()
  assert.equal(r.baselined, 1)
  assert.equal(r.alerts, 0)
  assert.equal(f.mailer.sent.length, 0)
  assert.ok(Object.keys(await f.state()).length > 0)
  const again = await f.run()
  assert.equal(again.alerts, 0, 'nothing changed, nothing sent')
})

test('a topic entering a state sends one email to the owners, once, and staying in it sends nothing', async () => {
  const f = await fixture()
  await f.run()
  const state = await f.state()
  const id = Object.keys(state).find((k) => state[k].includes('top'))!
  await f.pg.query(`update core.pulse_state set alert_state = $1`, [JSON.stringify({ ...state, [id]: state[id].filter((c) => c !== 'top') })])
  const r = await f.run()
  assert.equal(r.alerts, 1)
  assert.ok(r.sent >= 1)
  const mail = f.mailer.sent[0]
  assert.match(mail.subject, /1 alert in Pulse/)
  assert.match(mail.text, /Top Priorities/)
  assert.match(mail.text, new RegExp(`/pulse/topics/${id}`))
  assert.deepEqual(Object.keys(await f.state()).sort(), Object.keys(state).sort())
  const sentBefore = f.mailer.sent.length
  assert.equal((await f.run()).alerts, 0)
  assert.equal(f.mailer.sent.length, sentBefore, 'the next hour sends nothing')
  // It left and came back within the cooldown: said already.
  await f.pg.query(`update core.pulse_state set alert_state = $1`, [JSON.stringify({ ...state, [id]: state[id].filter((c) => c !== 'top') })])
  assert.equal((await f.run(new Date('2026-12-03T18:00:00Z'))).alerts, 0)
  assert.equal(f.mailer.sent.length, sentBefore)
})

test('the recipient limit holds the message, an unsubscribe link switches it off, and the signed link is valid only for this kind', async () => {
  const f = await fixture({ REMINDERS_ONLY_FOR: 'nobody@acme-research.com' })
  await f.run()
  const state = await f.state()
  const id = Object.keys(state).find((k) => state[k].includes('top'))!
  await f.pg.query(`update core.pulse_state set alert_state = $1`, [JSON.stringify({ ...state, [id]: [] })])
  const held = await f.run()
  assert.equal(f.mailer.sent.length, 0)
  assert.ok(held.held >= 1)
  assert.ok((await f.pg.query<any>(`select 1 from core.notifications where kind = 'pulse.alert' and status = 'held'`)).rows.length >= 1)

  const g = await fixture()
  await g.run()
  const s = await g.state()
  const tid = Object.keys(s).find((k) => s[k].includes('top'))!
  await g.pg.query(`update core.pulse_state set alert_state = $1`, [JSON.stringify({ ...s, [tid]: [] })])
  await g.run()
  const link = /Stop these alerts: (\S+)/.exec(g.mailer.sent[0].text)![1]
  const u = new URL(link)
  const user = u.searchParams.get('u')!
  assert.equal(u.searchParams.get('k'), 'pulse.alert')
  assert.ok(unsubscribeValid(g.env, user, u.searchParams.get('t')!, 'pulse.alert'))
  assert.ok(!unsubscribeValid(g.env, user, u.searchParams.get('t')!), 'a link for alerts cannot switch off the daily reminder')
  const app = createApp({ env: g.env, getDb: () => g.db, mailer: g.mailer })
  assert.equal((await app.request(`/api/v1/notifications/unsubscribe${u.search}`)).status, 200)
  const pref = (await g.pg.query<any>(`select enabled from core.notification_preferences where user_id = $1 and kind = 'pulse.alert'`, [user])).rows[0]
  assert.equal(pref.enabled, false)
  const count = g.mailer.sent.length
  await g.pg.query(`update core.pulse_state set alert_state = $1`, [JSON.stringify({ ...s, [tid]: [] })])
  await g.pg.query(`delete from core.notifications where kind = 'pulse.alert'`)
  await g.run()
  assert.ok(!g.mailer.sent.slice(count).some((m) => m.to === g.mailer.sent[0].to), 'the person who stopped them gets no more')
})

test('the settings: alerts are on for an owner, the choice is saved, and the person who stopped them by link sees it off', async () => {
  const f = await fixture()
  const prefs = await (await f.call('GET', '/notifications/preferences')).json()
  assert.equal(prefs.receivesAlerts, true)
  assert.equal(prefs.alertsEnabled, true)
  assert.equal((await f.call('PUT', '/notifications/preferences', { alertsEnabled: false })).status, 204)
  const off = await (await f.call('GET', '/notifications/preferences')).json()
  assert.equal(off.alertsEnabled, false)
  assert.equal(off.digestEnabled, true, 'the daily reminder is a separate choice')
  await f.call('PUT', '/notifications/preferences', { alertsEnabled: true })
  assert.equal((await (await f.call('GET', '/notifications/preferences')).json()).alertsEnabled, true)
})

test('"Send me a test alert" sends one marked sample, even when alerts are off, and records nothing as an alert', async () => {
  const f = await fixture()
  await f.call('PUT', '/notifications/preferences', { alertsEnabled: false })
  const r = await (await f.call('POST', '/notifications/alerts/test')).json()
  assert.equal(r.outcome, 'sent')
  const mail = f.mailer.sent[0]
  assert.match(mail.subject, /^\[Test\] Signal Flow: 1 alert/)
  assert.match(mail.text, /This is a test alert\. Nothing has changed\./)
  assert.match(mail.text, /\/pulse\/topics\//)
  assert.equal((await f.pg.query<any>(`select count(*)::int as n from core.notifications where kind = 'pulse.alert'`)).rows[0].n, 0)
})

test('the test alert is for those the alerts go to, and says so when a recipient limit holds it or Pulse is off', async () => {
  const held = await fixture({ REMINDERS_ONLY_FOR: 'nobody@acme-research.com' })
  assert.equal((await (await held.call('POST', '/notifications/alerts/test')).json()).outcome, 'held')
  assert.equal(held.mailer.sent.length, 0)

  const off = await fixture()
  await off.call('PUT', '/pulse/preview', { enabled: false })
  assert.equal((await off.call('POST', '/notifications/alerts/test')).status, 403)
  assert.equal((await (await off.call('GET', '/notifications/preferences')).json()).receivesAlerts, false)
})

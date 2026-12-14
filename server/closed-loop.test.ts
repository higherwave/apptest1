// The closed loop, slice 1: the watch frozen at a launch's go. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase, setApprovers } from './test-utils.js'
import { getWatch, startMissingWatches, startWatch, runClosedLoop, type Counts } from './closed-loop.js'
import { checkWatches, due, getChecks, judge } from './closed-loop-verdict.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  await pg.query(`update core.users set email = replace(email, 'demo.signalflow.example', 'acme-research.com') where email like '%@demo.signalflow.example'`)
  const as = (who: string) => createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: `${who}@acme-research.com` }, getDb: () => db, mailer: recordingMailer() })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const project = ((await pg.query<any>(`select id from core.projects where name = 'Clinic booking, usability round 1'`)).rows[0] as { id: string }).id
  const ws = ((await pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  const owner = as('david')
  const launch = await (await call(as('alex'), 'POST', `/projects/${project}/launch`, { name: 'Health score release' })).json()
  const wdb = db.inWorkspace(ws)
  const topic = async (title: string, status = 'active', mergedInto: string | null = null) =>
    ((await pg.query<any>(`insert into core.pulse_topics (workspace_id, title, status, merged_into) values ($1, $2, $3, $4) returning id`, [ws, title, status, mergedInto])).rows[0] as { id: string }).id
  // A signal said `ago` days before today, in a topic, from an account.
  const signal = async (topicId: string | null, ago: number, account: string | null, kind = 'complaint', body?: string) => {
    const s = (await pg.query<any>(`insert into core.pulse_signals (workspace_id, body, kind, source, channel, account, occurred_on, status, kept_at) values ($1, $2, $3, 'manual', 'other', $4, current_date - $5::int, 'kept', now()) returning id`, [ws, body ?? `said ${Math.random()}`, kind, account, ago])).rows[0]
    if (topicId) await pg.query(`insert into core.pulse_topic_signals (signal_id, topic_id, workspace_id) values ($1, $2, $3)`, [s.id, topicId, ws])
  }
  const link = (topicId: string | null, title = 'Trust in the health score') => pg.query(`insert into core.pulse_project_links (workspace_id, project_id, topic_id, topic_title, signal_count) values ($1, $2, $3, $4, 5)`, [ws, project, topicId, title])
  const approve = async () => {
    await setApprovers((m, p, b) => call(owner, m, p, b), 'david', ['final_decision'])
    return call(owner, 'PUT', `/launches/${launch.id}/steps/final_decision`, { answer: 'go' })
  }
  return { pg, db, wdb, ws, call, owner, project, launch, topic, signal, link, approve }
}

test('a go on a launch from a Pulse topic freezes the watch: the topic, the cohort of accounts, and the counts before the go', async () => {
  const f = await fixture()
  const trust = await f.topic('Trust in the health score')
  const other = await f.topic('Manual reporting')
  await f.link(trust)
  await f.signal(trust, 5, 'Northwind Logistics')
  await f.signal(trust, 9, 'northwind logistics, Inc.') // the same account written another way
  await f.signal(trust, 20, 'Contoso Health')
  await f.signal(trust, 30, null) // heard from nobody in particular: counts for the topic, not the cohort
  await f.signal(trust, 12, 'Fabrikam Retail', 'praise') // praise is not a problem
  await f.signal(trust, 100, 'Tailspin Travel') // before the baseline window, but the account still raised it
  await f.signal(other, 3, 'Adventure Works')
  await f.signal(other, 4, 'Northwind Logistics')
  assert.equal(await getWatch(f.wdb, f.ws, f.launch.id), null, 'nothing is watched before the go')
  assert.equal((await f.approve()).status, 200)

  const w = (await getWatch(f.wdb, f.ws, f.launch.id))!
  assert.ok(w, 'the answer started the watch')
  assert.deepEqual(w.topics, [{ id: trust, title: 'Trust in the health score' }])
  assert.deepEqual(w.cohort, ['contoso health', 'northwind logistics', 'tailspin travel'])
  assert.deepEqual([w.baseline.days, w.baseline.cohort, w.baseline.topic, w.baseline.all, w.baseline.cohortAccounts], [60, 3, 4, 6, 2], 'cohort 3 (Northwind twice, Contoso), topic 4 (plus the unnamed one), all topics 6')
  assert.equal(w.startedOn, new Date().toISOString().slice(0, 10))
})

test('signals from the go onward are not in the baseline, and a second start leaves the watch as it was', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  await f.signal(t, 3, 'Northwind Logistics')
  await f.approve()
  const before = (await getWatch(f.wdb, f.ws, f.launch.id))!
  await f.signal(t, 0, 'Northwind Logistics') // said the day of the go
  await f.signal(t, 0, 'Brand New Account')
  assert.equal(await startWatch(f.wdb, f.ws, f.launch.id), 'exists')
  assert.deepEqual((await getWatch(f.wdb, f.ws, f.launch.id))!.baseline, before.baseline)
  assert.deepEqual((await getWatch(f.wdb, f.ws, f.launch.id))!.cohort, ['northwind logistics'])
})

test('a launch that did not come from a Pulse topic, or has no go, is not watched', async () => {
  const f = await fixture()
  assert.equal(await startWatch(f.wdb, f.ws, f.launch.id), 'not_launched', 'no final decision yet')
  await f.approve()
  assert.equal(await startWatch(f.wdb, f.ws, f.launch.id), 'not_from_pulse')
  assert.equal(await getWatch(f.wdb, f.ws, f.launch.id), null)
  // A link whose topic was deleted leaves nothing to watch.
  await f.link(null)
  assert.equal(await startWatch(f.wdb, f.ws, f.launch.id), 'not_from_pulse')
})

test('a no-go does not start a watch', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  await setApprovers((m, p, b) => f.call(f.owner, m, p, b), 'david', ['final_decision'])
  assert.equal((await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/steps/final_decision`, { answer: 'no_go', rationale: 'Not yet' })).status, 200)
  assert.equal(await getWatch(f.wdb, f.ws, f.launch.id), null)
})

test('a topic that was merged is followed to the topic it became', async () => {
  const f = await fixture()
  const keep = await f.topic('Trust and accuracy')
  const gone = await f.topic('Trust in the health score', 'merged', keep)
  await f.link(gone)
  await f.signal(keep, 4, 'Contoso Health')
  await f.approve()
  assert.deepEqual((await getWatch(f.wdb, f.ws, f.launch.id))!.topics, [{ id: keep, title: 'Trust and accuracy' }])
})

test('the hourly run starts the watch of a launch approved before watches existed, from the signals before its go', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  await f.approve()
  await f.pg.query(`delete from delivery.launch_watches`)
  // The go was ten days ago; one signal was said before it, one after.
  await f.pg.query(`update core.approval_decisions set created_at = now() - interval '10 days' where stage_key = 'final_decision' and request_id = (select id from core.approval_requests where subject_type = 'launch' and subject_id = $1)`, [f.launch.id])
  await f.signal(t, 15, 'Northwind Logistics')
  await f.signal(t, 2, 'Contoso Health')
  assert.equal(await startMissingWatches(f.wdb, f.ws), 1)
  assert.equal(await startMissingWatches(f.wdb, f.ws), 0, 'only once')
  const w = (await getWatch(f.wdb, f.ws, f.launch.id))!
  assert.deepEqual(w.cohort, ['northwind logistics'])
  assert.equal(w.baseline.topic, 1)
})

// ---- Slice 2: the verdicts ----
const base = (cohort: number, accounts: number, topic = cohort, all = 40): Counts => ({ days: 60, from: '2026-01-01', to: '2026-03-01', cohort, topic, all, cohortAccounts: accounts })
const since = (days: number, cohort: number, topic = cohort, all = 40, accounts = 2): Counts => ({ days, from: '', to: '', cohort, topic, all, cohortAccounts: accounts })

test('judge: a young launch is too early; thin history before launch cannot be compared', () => {
  assert.equal(judge(base(12, 4), since(10, 0)).verdict, 'too_early')
  const thin = judge(base(4, 4), since(40, 0))
  assert.equal(thin.verdict, 'not_enough_signal')
  assert.match(thin.reason, /too little to compare/)
  assert.equal(judge(base(12, 2), since(40, 0)).verdict, 'not_enough_signal', 'two accounts is too few')
})

test('judge: improving needs a volume behind it; silence from a topic that was seldom raised is not success', () => {
  const j = judge(base(12, 4), since(40, 2, 2, 40))
  assert.equal(j.verdict, 'improving')
  assert.equal(j.counts.expected, 8)
  assert.ok(['high', 'medium'].includes(j.confidence))
  // Five signals in 60 days: 40 days of silence is only about 3.3 expected, too few to call it improving.
  assert.equal(judge(base(5, 3), since(40, 0)).verdict, 'too_early')
  assert.equal(judge(base(5, 3), since(46, 0)).verdict, 'not_enough_signal', 'old enough, still too few expected')
  assert.equal(judge(base(5, 3), since(60, 0)).verdict, 'improving', '5 per 60 days expects 5 in 60 days: now the quiet means something')
})

test('judge: more than before is worse, about the same is no change', () => {
  assert.equal(judge(base(12, 4), since(40, 14, 14, 40)).verdict, 'worse')
  assert.equal(judge(base(12, 4), since(40, 9)).verdict, 'no_change')
  assert.equal(judge(base(12, 4), since(40, 6)).verdict, 'no_change', 'a 25% drop is not enough to call improving')
  assert.equal(judge(base(12, 4), since(40, 4)).verdict, 'improving')
})

test('judge: the confidence goes down when the topic’s share of everything said does not agree', () => {
  const agree = judge(base(12, 4, 12, 40), since(40, 2, 2, 40)) // share 30% -> 5%
  const disagree = judge(base(12, 4, 12, 40), since(40, 2, 14, 40)) // cohort quiet, topic share up
  assert.equal(agree.verdict, 'improving')
  assert.equal(disagree.verdict, 'improving')
  const rank = { low: 0, medium: 1, high: 2 }
  assert.ok(rank[disagree.confidence] < rank[agree.confidence])
})

test('a watch is read weekly and at the 30, 60 and 90 day points, then stops', () => {
  const w = { startedOn: '2026-01-01' }
  assert.equal(due(w, null, '2026-01-01'), true, 'the first reading is at once')
  assert.equal(due(w, '2026-01-01', '2026-01-07'), false)
  assert.equal(due(w, '2026-01-01', '2026-01-08'), true, 'a week later')
  assert.equal(due(w, '2026-01-27', '2026-01-31'), true, 'the 30 day point (Jan 31) has passed since the last reading')
  assert.equal(due(w, '2026-01-31', '2026-02-02'), false)
  // The 180-day reading, when readings are confirmed, is always taken, even a day after a weekly one (go Jan 1: day 180 is Jun 30).
  assert.equal(due(w, '2026-06-29', '2026-06-30'), true, 'the 180 day point')
  assert.equal(due(w, '2026-06-30', '2026-07-01'), false, 'and nothing after the watch ends')
  assert.equal(due(w, '2026-06-20', '2026-07-30'), false, 'after 180 days nothing more is read')
})

test('the hourly run reads a due watch, keeps the reading once a day, and marks a change of verdict', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  // Before the go: 12 problem signals from four accounts in the 60 days before. The go was 40 days ago.
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 12; i++) await f.signal(t, 45 + i * 4, accounts[i % 4])
  await f.approve()
  await f.pg.query(`update core.approval_decisions set created_at = now() - interval '40 days' where stage_key = 'final_decision' and request_id = (select id from core.approval_requests where subject_type = 'launch' and subject_id = $1)`, [f.launch.id])
  await f.pg.query(`delete from delivery.launch_watches`)
  // Since the go: two signals (an expected 8).
  await f.signal(t, 20, 'Northwind Logistics')
  await f.signal(t, 5, 'Contoso Health')
  await f.pg.query(`insert into core.workspace_features (workspace_id, feature, enabled) values ($1, 'pulse', true)`, [f.ws])
  const first = await runClosedLoop({ db: f.db, env: {} as any, mailer: recordingMailer() })
  assert.equal(first.started, 1)
  assert.equal(first.checked, 1)
  const watch = (await getWatch(f.wdb, f.ws, f.launch.id))!
  let checks = await getChecks(f.wdb, f.ws, watch.id)
  assert.equal(checks.length, 1)
  assert.deepEqual([checks[0].verdict, checks[0].changed, checks[0].counts.cohort, checks[0].counts.expected], ['improving', true, 2, 8])
  // The launch's result is rolled up from its topics, each kept beside it (the shared verdict); the launch-level verdict above stays as history.
  assert.equal(checks[0].result, 'worked')
  assert.deepEqual(checks[0].topics.map((x) => [x.id, x.direction, x.confidence]), [[t, 'better', 'early']])
  // The topic's own reading is recorded for the day, by source; a second run the same day rewrites that day's row, never adds one.
  const day = async () => (await f.pg.query<any>(`select topic_id, direction, confidence, sources from core.topic_verdict_days`)).rows
  assert.equal(first.recorded, 1)
  const [rec] = await day()
  assert.deepEqual([rec.topic_id, rec.direction, rec.confidence, rec.sources.map((s: any) => s.channel)], [t, 'better', 'early', ['other']])
  assert.equal((await runClosedLoop({ db: f.db, env: {} as any, mailer: recordingMailer() })).checked, 0, 'the same day reads nothing more')
  assert.equal((await day()).length, 1, 'one row a day')
  // A week on, the same: read again, not a change.
  const week = new Date(Date.now() + 8 * 86_400_000)
  assert.equal((await checkWatches(f.wdb, f.ws, week)).length, 1)
  checks = await getChecks(f.wdb, f.ws, watch.id)
  assert.equal(checks.length, 2)
  assert.equal(checks[1].changed, false)
  // Then the old complaint comes back strongly: a change to worse.
  for (let i = 0; i < 20; i++) await f.pg.query(`insert into core.pulse_signals (workspace_id, body, kind, source, channel, account, occurred_on, status, kept_at) values ($1, $2, 'complaint', 'manual', 'other', $3, current_date + 8 - 1, 'kept', now())`, [f.ws, `again ${i}`, accounts[i % 4]])
  const ids = (await f.pg.query<any>(`select id from core.pulse_signals where body like 'again %'`)).rows
  for (const r of ids) await f.pg.query(`insert into core.pulse_topic_signals (signal_id, topic_id, workspace_id) values ($1, $2, $3)`, [r.id, t, f.ws])
  const later = new Date(Date.now() + 16 * 86_400_000)
  const [{ check }] = await checkWatches(f.wdb, f.ws, later)
  assert.deepEqual([check.verdict, check.changed], ['worse', true])
})

test('the verdict sets the status of the launch’s feedback measure itself; a person’s reading holds until the verdict changes; the success view carries the watch', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 12; i++) await f.signal(t, 45 + i * 4, accounts[i % 4])
  const alex = createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: 'alex@acme-research.com' }, getDb: () => f.db, mailer: recordingMailer() })
  const saved = await alex.request(`/api/v1/launches/${f.launch.id}/measures`, { method: 'PUT', headers: { ...headers, 'if-match': '0' }, body: JSON.stringify({ measures: [{ metricKind: 'feedback', comparison: 'change', detail: 'complaints about the score' }, { metricKind: 'adoption', comparison: 'reach', valueA: '40' }] }) })
  assert.equal(saved.status, 200, 'measures set before the go')
  await f.approve()
  await f.pg.query(`update core.approval_decisions set created_at = now() - interval '40 days' where stage_key = 'final_decision' and request_id = (select id from core.approval_requests where subject_type = 'launch' and subject_id = $1)`, [f.launch.id])
  await f.pg.query(`delete from delivery.launch_watches`)
  await f.signal(t, 20, 'Northwind Logistics')
  await f.signal(t, 5, 'Contoso Health')
  await startMissingWatches(f.wdb, f.ws)
  await checkWatches(f.wdb, f.ws, new Date())

  const view = async () => (await (await f.call(f.owner, 'GET', `/launches/${f.launch.id}/success`)).json()) as any
  let d = await view()
  assert.equal(d.watch.latest.verdict, 'improving')
  assert.equal(d.watch.cohortAccounts, 4)
  assert.deepEqual(d.watch.topics.map((x: any) => x.title), ['Trust'])
  const feedback = () => d.measures.find((m: any) => m.metricKind === 'feedback')
  assert.deepEqual([feedback().result, feedback().checkins[0].auto], ['worked', true])
  assert.equal(d.measures.find((m: any) => m.metricKind === 'adoption').checkins.length, 0, 'only customer-signal measures are set by the watch')

  // A person reads it differently: their reading holds while the verdict stays the same...
  const mid = new Date(Date.now() + 8 * 86_400_000)
  const day = (x: Date) => x.toISOString().slice(0, 10)
  await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/measures/${feedback().id}/reading`, { on: day(mid), value: 'checked by hand', verdict: 'needs_attention', note: 'The release missed one segment.' })
  await checkWatches(f.wdb, f.ws, new Date(mid.getTime() + 86_400_000 * 0))
  d = await view()
  assert.equal(feedback().result, 'needs_attention', 'unchanged verdict: the person’s reading stays the result')
  // ...until the verdict changes: then the automatic reading takes over again.
  for (let i = 0; i < 20; i++) {
    const s = (await f.pg.query<any>(`insert into core.pulse_signals (workspace_id, body, kind, source, channel, account, occurred_on, status, kept_at) values ($1, $2, 'complaint', 'manual', 'other', $3, current_date + 15, 'kept', now()) returning id`, [f.ws, `back ${i}`, accounts[i % 4]])).rows[0]
    await f.pg.query(`insert into core.pulse_topic_signals (signal_id, topic_id, workspace_id) values ($1, $2, $3)`, [s.id, t, f.ws])
  }
  await checkWatches(f.wdb, f.ws, new Date(Date.now() + 16 * 86_400_000))
  d = await view()
  assert.equal(d.watch.latest.verdict, 'worse')
  assert.deepEqual([feedback().result, feedback().checkins.at(-1).auto], ['needs_attention', true])
  assert.equal(d.watch.history.length, 3)
})

test('a verdict that moves is told to the owner, the people who sign off and whoever started the project from the topic, once; the first reading is not', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 12; i++) await f.signal(t, 45 + i * 4, accounts[i % 4])
  await f.approve()
  await f.pg.query(`update core.approval_decisions set created_at = now() - interval '40 days' where stage_key = 'final_decision' and request_id = (select id from core.approval_requests where subject_type = 'launch' and subject_id = $1)`, [f.launch.id])
  await f.pg.query(`delete from delivery.launch_watches`)
  await f.pg.query(`insert into core.workspace_features (workspace_id, feature, enabled) values ($1, 'pulse', true)`, [f.ws])
  await f.signal(t, 20, 'Northwind Logistics')
  await f.signal(t, 5, 'Contoso Health')
  const mailer = recordingMailer()
  const env = { BETTER_AUTH_URL: 'https://app.example.test', BETTER_AUTH_SECRET: 'x'.repeat(32) } as any
  const first = await runClosedLoop({ db: f.db, env, mailer })
  assert.deepEqual([first.checked, first.told, mailer.sent.length], [1, 0, 0], 'the first reading tells nobody')

  for (let i = 0; i < 20; i++) {
    const s = (await f.pg.query<any>(`insert into core.pulse_signals (workspace_id, body, kind, source, channel, account, occurred_on, status, kept_at) values ($1, $2, 'complaint', 'manual', 'other', $3, current_date + 15, 'kept', now()) returning id`, [f.ws, `back ${i}`, accounts[i % 4]])).rows[0]
    await f.pg.query(`insert into core.pulse_topic_signals (signal_id, topic_id, workspace_id) values ($1, $2, $3)`, [s.id, t, f.ws])
  }
  const later = new Date(Date.now() + 16 * 86_400_000)
  const second = await runClosedLoop({ db: f.db, env, mailer, now: later })
  assert.equal(second.changed, 1)
  assert.ok(second.told >= 1)
  const mail = mailer.sent.find((m) => /needs attention, from what customers say/.test(m.subject))!
  assert.ok(mail, 'an email about the move to needs attention (the topic got worse)')
  assert.match(mail.text, /By topic: Trust worse/)
  assert.match(mail.text, /tab=success/)
  assert.match(mail.text, /Stop these emails: https:\/\/app\.example\.test\/api\/v1\/notifications\/unsubscribe\?.*k=launch\.verdict/, 'every verdict email carries a one-click stop link')
  const rows = (await f.pg.query<any>(`select recipient_id, payload from core.notifications where kind = 'launch.verdict'`)).rows
  assert.equal(rows.length, second.told)
  assert.equal(rows[0].payload.verdict, 'worse')
  assert.equal(rows[0].payload.previous, 'improving')
  assert.deepEqual([rows[0].payload.result, rows[0].payload.previousResult], ['needs_attention', 'worked'])
  // The same day again tells nobody twice.
  const again = await runClosedLoop({ db: f.db, env, mailer, now: later })
  assert.equal(again.told, 0)
  // And the bell shows it.
  const bell = await (await f.call(f.owner, 'GET', '/notifications')).json()
  assert.ok(bell.items.some((i: any) => i.kind === 'launch.verdict' && /needs attention/.test(i.title)))
})

test('a person who switched launch results off gets no email about a verdict, but the bell still lists it; the stop link in the email does the same', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 12; i++) await f.signal(t, 45 + i * 4, accounts[i % 4])
  await f.approve()
  await f.pg.query(`update core.approval_decisions set created_at = now() - interval '40 days' where stage_key = 'final_decision' and request_id = (select id from core.approval_requests where subject_type = 'launch' and subject_id = $1)`, [f.launch.id])
  await f.pg.query(`delete from delivery.launch_watches`)
  await f.pg.query(`insert into core.workspace_features (workspace_id, feature, enabled) values ($1, 'pulse', true)`, [f.ws])
  await f.signal(t, 20, 'Northwind Logistics')
  await f.signal(t, 5, 'Contoso Health')
  const mailer = recordingMailer()
  const env = { BETTER_AUTH_URL: 'https://app.example.test', BETTER_AUTH_SECRET: 'x'.repeat(32) } as any
  await runClosedLoop({ db: f.db, env, mailer })
  // Everyone switches it off (the saved choice is the same one the Settings page writes).
  const put = await f.call(f.owner, 'PUT', '/notifications/preferences', { launchResultsEnabled: false })
  assert.equal(put.status, 204)
  assert.equal((await (await f.call(f.owner, 'GET', '/notifications/preferences')).json()).launchResultsEnabled, false)
  await f.pg.query(`insert into core.notification_preferences (user_id, kind, enabled) select id, 'launch.verdict', false from core.users on conflict (user_id, kind, channel) do update set enabled = false`)
  for (let i = 0; i < 20; i++) {
    const s = (await f.pg.query<any>(`insert into core.pulse_signals (workspace_id, body, kind, source, channel, account, occurred_on, status, kept_at) values ($1, $2, 'complaint', 'manual', 'other', $3, current_date + 15, 'kept', now()) returning id`, [f.ws, `back ${i}`, accounts[i % 4]])).rows[0]
    await f.pg.query(`insert into core.pulse_topic_signals (signal_id, topic_id, workspace_id) values ($1, $2, $3)`, [s.id, t, f.ws])
  }
  const later = new Date(Date.now() + 16 * 86_400_000)
  const second = await runClosedLoop({ db: f.db, env, mailer, now: later })
  assert.equal(second.changed, 1)
  assert.ok(second.told >= 1, 'they are still told, in the bell')
  assert.equal(mailer.sent.filter((m) => /customers say/.test(m.subject)).length, 0, 'but no email goes out')
  const rows = (await f.pg.query<any>(`select status from core.notifications where kind = 'launch.verdict'`)).rows
  assert.ok(rows.length >= 1 && rows.every((r) => r.status === 'skipped'))
  const bell = await (await f.call(f.owner, 'GET', '/notifications')).json()
  assert.ok(bell.items.some((i: any) => i.kind === 'launch.verdict'))
  // The stop link: switches it off for the person it names, only with a valid token.
  const { unsubscribeLink } = await import('./notifications.js')
  const user = (await f.pg.query<any>(`select id from core.users limit 1`)).rows[0].id
  await f.pg.query(`delete from core.notification_preferences where kind = 'launch.verdict'`)
  const link = unsubscribeLink({ BETTER_AUTH_SECRET: 'x'.repeat(32) } as any, 'https://app.example.test', user, 'launch.verdict')!
  assert.ok(link.includes('k=launch.verdict'))
})

test('a topic a launch has addressed stays in Top Priorities, watching, with no alert; other topics are untouched', async () => {
  const f = await fixture()
  await f.call(f.owner, 'PUT', '/pulse/preview', { enabled: true })
  const t = await f.topic('Trust in the health score')
  const other = await f.topic('Manual reporting')
  await f.link(t)
  for (let i = 0; i < 6; i++) await f.signal(t, 3 + i, ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail'][i % 3])
  for (let i = 0; i < 4; i++) await f.signal(other, 2 + i, ['Tailspin Travel', 'Adventure Works'][i % 2])
  const listed = async () => (await (await f.call(f.owner, 'GET', '/pulse/topics')).json()) as any
  const topics = async () => (await listed()).topics as any[]
  assert.equal((await topics()).find((x) => x.id === t).addressed, null, 'not addressed before the launch')
  const rankBefore = (await topics()).find((x) => x.id === t).rank
  await f.approve()
  const list = await topics()
  const mine = list.find((x) => x.id === t)
  const a = mine.addressed
  assert.deepEqual([a.launchName, a.startedOn, a.verdict, a.status], ['Health score release', new Date().toISOString().slice(0, 10), 'too_early', 'watching'], 'its own verdict, at once')
  assert.match(a.reason, /days old/)
  assert.deepEqual([mine.rank, mine.standing, mine.priority], [rankBefore, 'active', mine.score], 'it keeps its place: watching counts in full')
  assert.equal(list.find((x) => x.id === other).addressed, null)
  const { conditionsNow } = await import('./pulse-alerts.js')
  const { topPriorities } = await import('./pulse.js')
  assert.ok(topPriorities(list).some((x: any) => x.id === t), 'still among Top Priorities')
  const now = conditionsNow(list, 1)
  assert.deepEqual(now.get(t), [], 'no alert while it is watched')
  assert.ok(now.get(other)!.includes('top'), 'the other topic still ranks')
})

test('the demo script makes a launch with a go read as improving, and a dry run changes nothing', async () => {
  const { fillDemoLoop } = await import('../scripts/demo-closed-loop.js')
  const f = await fixture()
  await f.topic('Trust in the health score')
  await f.approve()
  const slug = ((await f.pg.query<any>('select slug from core.workspaces limit 1')).rows[0] as { slug: string }).slug
  const dry = await fillDemoLoop(f.db, slug, 'Clinic booking, usability round 1', 'score', false)
  assert.ok(dry.some((l) => /verdict: improving/.test(l)), dry.join('\n'))
  assert.equal((await f.pg.query<any>(`select count(*)::int as n from delivery.launch_watches`)).rows[0].n, 0, 'a dry run is rolled back')
  assert.equal((await f.pg.query<any>(`select count(*)::int as n from core.pulse_signals where external_id like 'demo-closed-loop-%'`)).rows[0].n, 0)
  await fillDemoLoop(f.db, slug, 'Clinic booking, usability round 1', 'score', true)
  assert.equal((await f.pg.query<any>(`select count(*)::int as n from delivery.launch_watches`)).rows[0].n, 1)
  const again = await fillDemoLoop(f.db, slug, 'Clinic booking, usability round 1', 'score', true)
  assert.ok(again.some((l) => /0 invented signals added/.test(l)), 'safe to run again')
})

test('Measure lists a launch that has a watch reading even when none of its measures has been read, with what customers say', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 12; i++) await f.signal(t, 45 + i * 4, accounts[i % 4])
  const results = async () => (await (await f.call(f.owner, 'GET', '/measure/results')).json()) as any
  await f.approve()
  await f.pg.query(`update core.approval_decisions set created_at = now() - interval '40 days' where stage_key = 'final_decision' and request_id = (select id from core.approval_requests where subject_type = 'launch' and subject_id = $1)`, [f.launch.id])
  await f.pg.query(`delete from delivery.launch_watches`)
  await f.signal(t, 20, 'Northwind Logistics')
  await f.signal(t, 5, 'Contoso Health')
  assert.deepEqual((await results()).themes, [], 'nothing to show before the first reading')
  await startMissingWatches(f.wdb, f.ws)
  await checkWatches(f.wdb, f.ws, new Date())
  const d = await results()
  const projects = d.themes.flatMap((x: any) => x.projects).filter((p: any) => p.launchId === f.launch.id)
  assert.ok(projects.length >= 1)
  assert.equal(projects[0].watch.verdict, 'improving')
  assert.deepEqual(projects[0].measures, [])
})

test('a watch whose latest reading was made before the roll-up is read again at once, and nobody is told', async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 12; i++) await f.signal(t, 45 + i * 4, accounts[i % 4])
  await f.approve()
  await f.pg.query(`insert into core.workspace_features (workspace_id, feature, enabled) values ($1, 'pulse', true)`, [f.ws])
  const mailer = recordingMailer()
  await runClosedLoop({ db: f.db, env: {} as any, mailer })
  // As if read by the code before the roll-up: no result, no topics.
  await f.pg.query(`update delivery.launch_watch_checks set result = null, topics = '[]'::jsonb`)
  const next = await runClosedLoop({ db: f.db, env: {} as any, mailer, now: new Date(Date.now() + 86_400_000) })
  assert.equal(next.checked, 1, 'read again the next day, not a week on')
  assert.equal(next.told, 0, 'the roll-up arriving is not news')
  const rows = (await f.pg.query<any>(`select result from delivery.launch_watch_checks order by checked_on`)).rows
  assert.deepEqual(rows.map((r) => r.result !== null), [false, true])
  assert.equal((await runClosedLoop({ db: f.db, env: {} as any, mailer, now: new Date(Date.now() + 2 * 86_400_000) })).checked, 0, 'and then weekly again')
})

test('a solved topic never fills a gap in Top Priorities; it is solved since the first day of its latest unbroken run', async () => {
  const { topPriorities } = await import('./pulse.js')
  const list = [{ id: 'a', standing: 'active' as const }, { id: 'r', standing: 'resolved' as const }, { id: 's', standing: 'solved' as const }]
  assert.deepEqual(topPriorities(list).map((x) => x.id), ['a', 'r'], 'a topic better at 90 days still fills a gap; a solved one does not')
  const f = await fixture()
  const { solvedSince } = await import('./topic-verdicts.js')
  const day = (topic: string, on: string, solved: boolean) =>
    f.pg.query(`insert into core.topic_verdict_days (workspace_id, topic_id, launch_id, on_day, direction, confidence, status, solved) values ($1, $2, 'l', $3::date, 'better', 'confirmed', 'resolved', $4)`, [f.ws, topic, on, solved])
  await day('t1', '2027-03-01', true)
  await day('t1', '2027-03-02', false)
  await day('t1', '2027-03-03', true)
  await day('t1', '2027-03-04', true)
  await day('t2', '2027-03-04', true)
  const since = await solvedSince(f.wdb, f.ws, ['t1', 't2', 't3'], '2027-03-05')
  assert.deepEqual(Object.fromEntries(since), { t1: '2027-03-03', t2: '2027-03-04', t3: '2027-03-05' }, 'a break starts the run again; not yet recorded is solved since today')
})

test("a measure a person read is one more source on the launch's topics, in Pulse and in the launch's own check; the watch's automatic readings are not", async () => {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 12; i++) await f.signal(t, 45 + i * 4, accounts[i % 4])
  await f.approve()
  await f.pg.query(`update core.approval_decisions set created_at = now() - interval '40 days' where stage_key = 'final_decision' and request_id = (select id from core.approval_requests where subject_type = 'launch' and subject_id = $1)`, [f.launch.id])
  await f.pg.query(`delete from delivery.launch_watches`)
  await f.signal(t, 20, 'Northwind Logistics')
  await f.pg.query(`insert into core.workspace_features (workspace_id, feature, enabled) values ($1, 'pulse', true)`, [f.ws])
  const today = new Date().toISOString().slice(0, 10)
  const measure = (checkins: unknown[]) =>
    f.pg.query(`insert into delivery.launch_measures (workspace_id, launch_id, position, metric_kind, checkins) values ($1, $2, $3, 'adoption', $4::jsonb)`, [f.ws, f.launch.id, Math.floor(Math.random() * 1e6), JSON.stringify(checkins)])
  await measure([{ on: today, value: 'x', verdict: 'needs_attention', note: null, auto: true }])
  await runClosedLoop({ db: f.db, env: {} as any, mailer: recordingMailer() })
  const { currentTopicVerdicts } = await import('./topic-verdicts.js')
  const sources = async () => (await currentTopicVerdicts(f.wdb, f.ws, today)).get(t)!.sources.map((s) => [s.channel, s.direction])
  assert.deepEqual(await sources(), [['other', 'better']], "an automatic reading is the watch's own, not a source")
  await measure([{ on: today, value: 'Only 12% use it', verdict: 'needs_attention', note: null }])
  assert.deepEqual(await sources(), [['other', 'better'], ['launch_measures', 'worse']])
  const pulse = (await (await f.call(f.owner, 'GET', '/pulse/topics')).json()).topics.find((x: any) => x.id === t)
  assert.deepEqual([pulse.addressed.direction, pulse.addressed.disagree], ['better', true], 'Pulse shows the disagreement; the direction stays what customers say')
  const watch = (await getWatch(f.wdb, f.ws, f.launch.id))!
  const { checkWatch } = await import('./closed-loop-verdict.js')
  const check = await checkWatch(f.wdb, f.ws, watch, today)
  assert.deepEqual([check.topics[0].direction, check.topics[0].disagree], ['better', true], "the launch's own check reads the same")
})

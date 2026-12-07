// The closed loop, Slice C: a watch that follows only the signals about what the release changes. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase, setApprovers } from './test-utils.js'
import { getWatch, releaseWords, aboutWords } from './closed-loop.js'
import { checkWatches } from './closed-loop-verdict.js'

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


const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel', 'Adventure Works']

test('release words come from the published requirements; a signal is about the release when it uses at least two of them', async () => {
  const f = await fixture()
  const words = await releaseWords(f.wdb, f.ws, f.project)
  assert.ok(words.length >= 4, `${words.length} words`)
  assert.ok(aboutWords(`${words[0]} and ${words[1]} again`, words))
  assert.ok(!aboutWords(`only ${words[0]} here`, words), 'one word is not enough')
  assert.ok(!aboutWords('the monthly portfolio digest takes hours', words))
})

test('a broad topic is watched by the release’s own words: only matching signals make the baseline and the cohort', async () => {
  const f = await fixture()
  const words = await releaseWords(f.wdb, f.ws, f.project)
  const about = `${words[0]} ${words[1]} ${words[2]}`
  const topic = await f.topic('A broad topic')
  await f.link(topic)
  for (let i = 0; i < 10; i++) await f.signal(topic, 5 + i * 4, accounts[i % 3], 'complaint', `${about} problem ${i}`)
  for (let i = 0; i < 8; i++) await f.signal(topic, 6 + i * 5, 'Wide World Importers', 'complaint', `the monthly portfolio digest takes hours ${i}`)
  await f.approve()
  const w = (await getWatch(f.wdb, f.ws, f.launch.id))!
  assert.equal(w.scope, 'words')
  assert.deepEqual(w.cohort, ['contoso health', 'fabrikam retail', 'northwind logistics'], 'the account that only raised the other thing is not in the cohort')
  assert.deepEqual([w.baseline.cohort, w.baseline.topic], [10, 10])
  assert.ok(w.words.length >= 4)
  const d = (await (await f.call(f.owner, 'GET', `/launches/${f.launch.id}/success`)).json()) as any
  assert.equal(d.watch.scope, 'words')
  assert.ok(d.watch.words.length > 0 && d.watch.words.length <= 12)
})

test('with too few matching signals the whole topic is watched, and after the go only matching signals are counted when the scope is words', async () => {
  const f = await fixture()
  const words = await releaseWords(f.wdb, f.ws, f.project)
  const about = `${words[0]} ${words[1]} ${words[2]}`
  const sparse = await f.topic('Sparse')
  await f.link(sparse)
  for (let i = 0; i < 3; i++) await f.signal(sparse, 5 + i * 4, accounts[i], 'complaint', `${about} ${i}`)
  for (let i = 0; i < 9; i++) await f.signal(sparse, 6 + i * 5, accounts[i % 5], 'complaint', `other matters entirely ${i}`)
  await f.approve()
  assert.equal((await getWatch(f.wdb, f.ws, f.launch.id))!.scope, 'topic', 'only 3 matched: not enough to compare with')

  const g = await fixture()
  const gw = await releaseWords(g.wdb, g.ws, g.project)
  const gAbout = `${gw[0]} ${gw[1]} ${gw[2]}`
  const topic = await g.topic('Broad')
  await g.link(topic)
  for (let i = 0; i < 10; i++) await g.signal(topic, 45 + i * 4, accounts[i % 3], 'complaint', `${gAbout} ${i}`)
  await g.approve()
  await g.pg.query(`update delivery.launch_answers set answered_at = now() - interval '40 days' where launch_id = $1 and step = 'final_decision'`, [g.launch.id])
  await g.pg.query(`select delivery.mirror_launch_approvals(workspace_id) from delivery.launches where id = $1`, [g.launch.id]) // the copy Launch reads follows
  await g.pg.query(`delete from delivery.launch_watches`)
  await g.signal(topic, 10, 'Northwind Logistics', 'complaint', `${gAbout} still`)
  for (let i = 0; i < 6; i++) await g.signal(topic, 3 + i, 'Northwind Logistics', 'complaint', `a different matter altogether ${i}`)
  const { startMissingWatches } = await import('./closed-loop.js')
  await startMissingWatches(g.wdb, g.ws)
  const w = (await getWatch(g.wdb, g.ws, g.launch.id))!
  assert.equal(w.scope, 'words')
  const [{ check }] = await checkWatches(g.wdb, g.ws, new Date())
  assert.equal(check.counts.cohort, 1, 'only the signal about the release counts after the go')
})

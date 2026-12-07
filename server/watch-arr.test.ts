// The closed loop, slice 1: the watch frozen at a launch's go. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase, setApprovers } from './test-utils.js'
import { runClosedLoop } from './closed-loop.js'
import { stateOf } from './watch-arr.js'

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

const env = { BETTER_AUTH_URL: 'https://app.example.test', BETTER_AUTH_SECRET: 'x'.repeat(32) } as any
const ACCOUNTS = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel', 'Adventure Works', 'Wingtip Toys']

// Eighteen problem signals before the go (three from each of six accounts), the go 40 days ago, then what the accounts said since.
async function watched(after: (f: Awaited<ReturnType<typeof fixture>>, t: string) => Promise<void>) {
  const f = await fixture()
  const t = await f.topic('Trust')
  await f.link(t)
  for (let i = 0; i < 18; i++) await f.signal(t, 45 + i * 3, ACCOUNTS[i % 6])
  await f.approve()
  await f.pg.query(`update delivery.launch_answers set answered_at = now() - interval '40 days' where launch_id = $1 and step = 'final_decision'`, [f.launch.id])
  await f.pg.query(`select delivery.mirror_launch_approvals(workspace_id) from delivery.launches where id = $1`, [f.launch.id]) // the copy Launch reads follows
  await f.pg.query(`delete from delivery.launch_watches`)
  await f.pg.query(`insert into core.workspace_features (workspace_id, feature, enabled) values ($1, 'pulse', true)`, [f.ws])
  await after(f, t)
  await runClosedLoop({ db: f.db, env, mailer: recordingMailer() })
  return f
}


const ARR: [string, number][] = [['Northwind Logistics', 300000], ['Contoso Health', 400000], ['Fabrikam Retail', 100000], ['Tailspin Travel', 90000], ['Adventure Works', 50000]]
const withArr = (f: Awaited<ReturnType<typeof fixture>>) =>
  Promise.all(ARR.map(([name, arr], i) => f.pg.query(`insert into core.pulse_accounts (workspace_id, sf_id, name, name_key, arr) values ($1, $2, $3, $4, $5)`, [f.ws, `001${i}`, name, name.toLowerCase(), arr])))

test('stateOf: still raising beats everything; quiet needs enough time and enough expected; otherwise silence is unclear, never success', () => {
  assert.equal(stateOf(3, 1, 40, 14), 'still')
  assert.equal(stateOf(3, 0, 40, 14), 'quiet', 'three in 60 days expects two in 40: silence means something')
  assert.equal(stateOf(3, 0, 10, 14), 'unclear', 'too young for a verdict')
  assert.equal(stateOf(1, 0, 30, 14), 'unclear', 'one in 60 days expects half a signal in 30: the quiet proves nothing')
})

test('the ARR behind a watch: quiet, still raising and not reached are added up apart, and an account with no ARR is counted but adds none', async () => {
  const f = await watched(async (g, t) => {
    await withArr(g)
    for (let i = 0; i < 2; i++) await g.signal(t, 2 + i, 'Tailspin Travel')
    await g.signal(t, 9, 'Adventure Works')
  })
  const view = await (await f.call(f.owner, 'GET', `/launches/${f.launch.id}/success`)).json()
  const arr = view.watch.arr
  assert.ok(arr, 'an owner sees the ARR')
  assert.deepEqual(arr.quiet, { accounts: 4, arr: 800000 }, 'Northwind, Contoso and Fabrikam have ARR; Wingtip has none')
  assert.deepEqual(arr.still, { accounts: 2, arr: 140000 })
  assert.deepEqual(arr.unclear, { accounts: 0, arr: 0 })
  assert.deepEqual(arr.notReached, { accounts: 0, arr: 0 })
  assert.equal(arr.withoutArr, 1)

  // Only three accounts have the release: the quiet of the others is set apart, not counted as won.
  const ids = view.watch.cohort.filter((c: any) => /Tailspin|Adventure|Wingtip/.test(c.name)).map((c: any) => c.id)
  const after = await (await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/watch/rollout`, { accounts: ids })).json()
  assert.deepEqual(after.watch.arr.notReached, { accounts: 3, arr: 800000 })
  assert.deepEqual(after.watch.arr.quiet, { accounts: 1, arr: 0 }, 'only Wingtip is left quiet, and it has no ARR')
  assert.deepEqual(after.watch.arr.still, { accounts: 2, arr: 140000 })
})

test('no ARR copied from Salesforce, or someone who may not see it: nothing is said about money', async () => {
  const none = await watched(async () => {})
  assert.equal((await (await none.call(none.owner, 'GET', `/launches/${none.launch.id}/success`)).json()).watch.arr, null, 'nothing copied')
  const f = await watched(async (g) => { await withArr(g) })
  const email = (await f.pg.query<any>(`select u.email from core.memberships m join core.users u on u.id = m.user_id where m.role = 'editor' limit 1`)).rows[0].email as string
  const editor = createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: email }, getDb: () => f.db, mailer: recordingMailer() })
  const seen = await (await f.call(editor, 'GET', `/launches/${f.launch.id}/success`)).json()
  assert.equal(seen.watch.arr, null, 'an editor who was not given Conversational Intelligence does not see ARR')
  assert.equal((await (await f.call(f.owner, 'GET', `/launches/${f.launch.id}/success`)).json()).watch.arr.quiet.accounts > 0, true)
})

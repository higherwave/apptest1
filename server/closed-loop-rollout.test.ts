// The closed loop, slice 1: the watch frozen at a launch's go. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase, setApprovers } from './test-utils.js'
import { getWatch, runClosedLoop } from './closed-loop.js'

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

test('a release that reached only some accounts is judged on those accounts: the quiet of the others is not success', async () => {
  // The three accounts that have the release keep complaining, twice as much as before; the other three are quiet because they never got it.
  const f = await watched(async (g, t) => {
    for (let i = 0; i < 4; i++) { await g.signal(t, 1 + i, 'Tailspin Travel'); await g.signal(t, 6 + i, 'Adventure Works'); await g.signal(t, 11 + i, 'Wingtip Toys') }
  })
  const all = await (await f.call(f.owner, 'GET', `/launches/${f.launch.id}/success`)).json()
  assert.equal(all.watch.latest.verdict, 'no_change', 'counted over everyone, the quiet accounts hide the problem')
  assert.equal(all.watch.reached, null)
  assert.equal(all.watch.cohortAccounts, 6)
  assert.deepEqual(all.watch.cohort.map((c: any) => c.name), ['Adventure Works', 'Contoso Health', 'Fabrikam Retail', 'Northwind Logistics', 'Tailspin Travel', 'Wingtip Toys'], 'accounts are shown as people wrote them')

  const ids = all.watch.cohort.filter((c: any) => /Tailspin|Adventure|Wingtip/.test(c.name)).map((c: any) => c.id)
  const put = await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/watch/rollout`, { accounts: ids })
  assert.equal(put.status, 200)
  const now = await put.json()
  assert.equal(now.watch.latest.verdict, 'worse', 'judged on the three that have it, it is worse, and the reading follows at once')
  assert.equal(now.watch.cohortAccounts, 3)
  assert.deepEqual([...now.watch.reached].sort(), [...ids].sort())
  assert.equal(now.watch.baseline.cohortAccounts, 3, 'the baseline is what those three said before')
  assert.equal(now.watch.baseline.cohort, 9)

  const audit = (await f.pg.query<any>(`select after from core.audit_log where entity = 'delivery.launch_watches' and verb = 'rollout'`)).rows
  assert.deepEqual(audit.map((r) => r.after), [{ accounts: 3, of: 6 }])

  // Back to everyone: naming all six is the same as saying so, and the verdict returns.
  const everyone = await (await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/watch/rollout`, { accounts: null })).json()
  assert.equal(everyone.watch.reached, null)
  assert.equal(everyone.watch.latest.verdict, 'no_change')
  const allNamed = await (await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/watch/rollout`, { accounts: all.watch.cohort.map((c: any) => c.id) })).json()
  assert.equal(allNamed.watch.reached, null)
  assert.equal((await getWatch(f.wdb, f.ws, f.launch.id))!.rollout, null)
})

test('an account that did not raise the problem, or no account at all, is refused; a launch with no watch has nothing to set', async () => {
  const f = await watched(async () => {})
  const bad = await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/watch/rollout`, { accounts: ['someone else'] })
  assert.equal(bad.status, 422)
  const none = await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/watch/rollout`, { accounts: [] })
  assert.equal(none.status, 422)
  assert.equal((await getWatch(f.wdb, f.ws, f.launch.id))!.rollout, null, 'nothing was saved')
  await f.pg.query(`delete from delivery.launch_watches`)
  const missing = await f.call(f.owner, 'PUT', `/launches/${f.launch.id}/watch/rollout`, { accounts: null })
  assert.equal(missing.status, 404)
})

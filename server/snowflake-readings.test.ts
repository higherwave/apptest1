// Readings from Snowflake, against the stand-in: an owner connects, an editor reads after the go. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase, setApprovers } from './test-utils.js'
import { DEMO_SNOWFLAKE, makeDemoSnowflakeFetch } from './snowflake-demo.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}

const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)

test('an owner connects Snowflake; an editor checks what it holds, saves only what was shown, and can point a measure at another name', async () => {
  const { pglite: pg, db } = await createDemoDatabase()
  await pg.query(`update core.users set email = replace(email, 'demo.signalflow.example', 'acme-research.com') where email like '%@demo.signalflow.example'`)
  let view: { name: string; date: string; value: string }[] = []
  const snowflakeFetch = makeDemoSnowflakeFetch({ publicKey, rows: () => view })
  const env = { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', SETTINGS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') }
  const as = (who: string) => createApp({ env: { ...env, DEV_USER_EMAIL: `${who}@acme-research.com` }, getDb: () => db, mailer: recordingMailer(), snowflakeFetch })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const owner = as('david')
  let alex = as('alex')
  const project = ((await pg.query<any>(`select id from core.projects where name = 'Clinic booking, usability round 1'`)).rows[0] as { id: string }).id
  const launch = await (await call(alex, 'POST', `/projects/${project}/launch`, { name: 'Spring release' })).json()
  const saved = await (await owner.request(`/api/v1/launches/${launch.id}/measures`, { method: 'PUT', headers: { ...headers, 'if-match': '0' }, body: JSON.stringify({ measures: [{ metricKind: 'adoption', comparison: 'reach', valueA: '60', unit: '%' }, { metricKind: 'tickets', comparison: 'below', valueA: '10' }] }) })).json()
  const [adoption, tickets] = saved.measures
  await setApprovers((m, p, b) => call(owner, m, p, b), 'david', ['final_decision'])
  assert.equal((await call(owner, 'PUT', `/launches/${launch.id}/steps/final_decision`, { answer: 'go' })).status, 200)
  await pg.query(`update core.approval_decisions d set created_at = now() - interval '40 days' from core.approval_requests r where r.id = d.request_id and r.subject_id::text = $1 and d.stage_key = 'final_decision'`, [launch.id])
  const url = `/launches/${launch.id}/snowflake`

  assert.equal((await (await call(alex, 'GET', url)).json()).connected, false)
  assert.equal((await call(alex, 'POST', `${url}/preview`)).status, 409)

  // Connecting: owners only, tried first, the key never comes back.
  const form = { ...DEMO_SNOWFLAKE, privateKey: pem.replaceAll('\n', '') }
  assert.equal((await call(alex, 'PUT', '/connections/snowflake', form)).status, 403)
  const wrong = await call(owner, 'PUT', '/connections/snowflake', { ...form, user: 'SOMEONE_ELSE' })
  assert.equal(wrong.status, 422)
  assert.equal((await pg.query<any>(`select count(*)::int n from core.workspace_integrations where kind = 'snowflake'`)).rows[0].n, 0, 'a refused key is not stored')
  view = [{ name: adoption.code, date: ago(8), value: '58' }]
  const connected = await call(owner, 'PUT', '/connections/snowflake', form)
  assert.equal(connected.status, 200)
  const text = await connected.text()
  assert.ok(!text.includes('PRIVATE KEY') && text.includes('"connected":true'))
  const stored = (await pg.query<any>(`select secret_enc from core.workspace_integrations where kind = 'snowflake'`)).rows[0].secret_enc as string
  assert.ok(stored.startsWith('v1.') && !stored.includes('PRIVATE'))
  assert.deepEqual(await (await call(owner, 'POST', '/connections/snowflake/check')).json(), { ok: true, names: 1, latest: ago(8), error: null })

  // The name starts as the code; another can be set after the go. (A running app keeps a connection for a minute, so a new one sees it at once.)
  alex = as('alex')
  view = [{ name: adoption.code, date: ago(8), value: '58' }, { name: 'HEALTH_SCORE_TICKETS', date: ago(1), value: '9' }]
  let names = (await (await call(alex, 'GET', url)).json()).names
  assert.deepEqual(names.map((n: any) => [n.name, n.found]), [[adoption.code, true], [tickets.code, false]])
  const renamed = await (await call(alex, 'PUT', `/launches/${launch.id}/measures/${tickets.id}/source-name`, { name: 'health_score_tickets' })).json()
  assert.equal(renamed.measures[1].sourceName, 'health_score_tickets')
  names = (await (await call(alex, 'GET', url)).json()).names
  assert.deepEqual(names[1], { measureId: tickets.id, name: 'health_score_tickets', found: true, latest: ago(1) })

  // A preview saves nothing; a save is refused when the view has changed since.
  const first = await (await call(alex, 'POST', `${url}/preview`)).json()
  assert.deepEqual(first.rows.map((r: any) => [r.code, r.value, r.outcome]), [[adoption.code, '58', 'new'], [tickets.code, '9', 'new']])
  view = [{ name: adoption.code, date: ago(8), value: '59' }, view[1]]
  assert.equal((await call(alex, 'POST', `${url}/import`, { stamp: first.stamp })).status, 409)
  const second = await (await call(alex, 'POST', `${url}/preview`)).json()
  const after = await (await call(alex, 'POST', `${url}/import`, { stamp: second.stamp })).json()
  assert.deepEqual(after.measures.map((m: any) => [m.checkins.at(-1).value, m.result, m.checkins.at(-1).source]), [['59', 'too_early', 'snowflake'], ['9', 'on_target', 'snowflake']])

  // Read again: what is already here stays as it is.
  const third = await (await call(alex, 'POST', `${url}/preview`)).json()
  assert.deepEqual(third.rows.map((r: any) => r.outcome), ['same', 'same'])
  assert.equal((await call(alex, 'POST', `${url}/import`, { stamp: third.stamp })).status, 422)

  assert.equal((await call(owner, 'DELETE', '/connections/snowflake')).status, 200)
  alex = as('alex')
  assert.equal((await (await call(alex, 'GET', url)).json()).connected, false)
  const verbs = (await pg.query<any>(`select verb from core.audit_log where verb in ('readings read from Snowflake', 'measure name changed')`)).rows.map((r: any) => r.verb).sort()
  assert.deepEqual(verbs, ['measure name changed', 'readings read from Snowflake'])
})

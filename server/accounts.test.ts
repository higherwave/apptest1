// Participant accounts: optional on a participant, suggested from the names the workspace already knows. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase } from './test-utils.js'
import { knownAccounts } from './accounts.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

test('a participant account is optional, trimmed, and feeds the account suggestions', async () => {
  const { pglite: pg, db } = await createDemoDatabase()
  await pg.query(`update core.users set email = replace(email, 'demo.signalflow.example', 'acme-research.com') where email like '%@demo.signalflow.example'`)
  const app = createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: 'alex@acme-research.com' }, getDb: () => db, mailer: recordingMailer() })
  const call = (method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const make = (participants: unknown[]) => call('POST', '/projects', { name: 'Prospect study', template: 'Usability test', participants })
  const res = await make([{ name: 'Pat', email: 'pat@example.com', account: '  Zenith Labs ' }, { name: 'Quinn', email: 'q@example.com' }, { name: 'Rae', email: 'r@example.com', account: '' }])
  assert.equal(res.status, 201)
  const created = await res.json()
  const detail = await (await call('GET', `/projects/${created.id}`)).json()
  const byName = Object.fromEntries(detail.participants.map((p: any) => [p.name, p.account]))
  assert.deepEqual(byName, { Pat: 'Zenith Labs', Quinn: null, Rae: null })

  const list = await (await call('GET', '/accounts')).json()
  assert.ok(list.data.includes('Zenith Labs'))
  const ws = ((await pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  assert.deepEqual((await knownAccounts(db.inWorkspace(ws), ws)).filter((n) => n === 'Zenith Labs'), ['Zenith Labs'])
})

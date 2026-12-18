// One flag per rule (timbre-rule-modes.ts, 2026-12-18): Harmonic sets Warn or Block; an owner may only tighten a rule, at once, with no approval,
// and may return it to Harmonic's flag; a rule Harmonic already blocks cannot be changed; the pack's profile names every rule.
// Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SOURCE_RULE_IDS, RULE_SET } from '@higherwave/design-rules'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { recordingMailer } from './mailer.js'
import { profileModes } from './timbre-rule-modes.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}

const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

async function fixture() {
  const { db: root } = await createDemoDatabase()
  const ws = (await root.query(`select id from core.workspaces order by created_at limit 1`)).rows[0].id as string
  const person = async (key: string, role = 'editor') => {
    const id = (await root.query(`insert into core.users (email, display_name) values ($1, $2) returning id`, [`${key}@acme.co`, `${key[0].toUpperCase()}${key.slice(1)} Lee`])).rows[0].id as string
    await root.query(`insert into core.memberships (workspace_id, user_id, role) values ($1, $2, $3)`, [ws, id, role])
    return id
  }
  const ids = { ben: await person('ben'), ed: await person('ed') }
  const as = (email?: string) => createApp({ env: { DEV_TOKEN: 's3cret', APP_URL: 'https://sf.test', ...(email ? { DEV_USER_EMAIL: email } : {}) }, getDb: () => root, mailer: recordingMailer() })
  const apps = { owner: as(), ben: as('ben@acme.co'), ed: as('ed@acme.co') }
  const call = async (who: keyof typeof apps, method: string, path: string, body?: unknown) => {
    const res = await apps[who].request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: res.status === 204 ? null : await res.json() }
  }
  await call('owner', 'PUT', '/timbre/preview', { enabled: true })
  return { ws, ids, root, call }
}
const row = (body: any, id: string) => body.ruleSet.find((r: any) => r.id === id)

test('the rules answer carries the one rule set, grouped, with no Off', async () => {
  const f = await fixture()
  const r = await f.call('ed', 'GET', '/timbre/rules')
  assert.equal(r.status, 200, 'anyone who can open Harmonic reads them')
  assert.equal(r.body.ruleSet.length, RULE_SET.length)
  assert.equal(r.body.groups.length, 5)
  assert.ok(r.body.ruleSet.every((x: any) => ['warn', 'block'].includes(x.flag) && x.flag === x.defaultFlag && x.tightenedBy === null))
  assert.equal(row(r.body, 'text-contrast').flag, 'block', 'accessibility blocks by default')
})

test('an owner makes a rule block at once, and can return it; nobody else may', async () => {
  const f = await fixture()
  const path = '/timbre/rules/flags/no-raw-px'
  assert.equal(row((await f.call('owner', 'GET', '/timbre/rules')).body, 'no-raw-px').flag, 'warn')
  assert.equal((await f.call('ben', 'PUT', path, { flag: 'block' })).status, 403)
  const set = await f.call('owner', 'PUT', path, { flag: 'block' })
  assert.equal(set.status, 200)
  assert.equal(set.body.result, 'set')
  assert.equal(row(set.body, 'no-raw-px').flag, 'block')
  assert.equal(row(set.body, 'no-raw-px').defaultFlag, 'warn')
  assert.equal((await f.call('owner', 'PUT', path, { flag: 'block' })).body.result, 'unchanged')
  const modes = await profileModes(f.root as any, f.ws)
  assert.equal(modes['no-raw-px'], 'enforce')
  const back = await f.call('owner', 'PUT', path, { flag: 'warn' })
  assert.equal(row(back.body, 'no-raw-px').flag, 'warn')
  assert.equal((await profileModes(f.root as any, f.ws))['no-raw-px'], 'warn')
})

test('a rule Harmonic blocks cannot be changed, and an unknown rule is a 404', async () => {
  const f = await fixture()
  assert.equal((await f.call('owner', 'PUT', '/timbre/rules/flags/text-contrast', { flag: 'warn' })).status, 422)
  assert.equal((await f.call('owner', 'PUT', '/timbre/rules/flags/not-a-rule', { flag: 'block' })).status, 404)
  assert.equal((await f.call('owner', 'PUT', '/timbre/rules/flags/no-raw-px', { flag: 'off' })).status, 422)
})

test('the profile names every code rule, as enforce or warn', async () => {
  const f = await fixture()
  const modes = await profileModes(f.root as any, f.ws)
  assert.deepEqual(Object.keys(modes).sort(), [...SOURCE_RULE_IDS].sort())
  assert.ok(Object.values(modes).every((m) => m === 'enforce' || m === 'warn'))
})

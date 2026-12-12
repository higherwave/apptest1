// The code rules' modes (timbre-rule-modes.ts, Harmonic step 3 task 4): every rule starts in warn; an owner relaxes a rule at once with a reason, which is
// logged; moving a rule to enforce needs one Engineering approver; relaxing while it is asked for withdraws the request; the pack's profile names every rule.
// Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SOURCE_RULE_IDS } from '@higherwave/design-rules'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { recordingMailer } from './mailer.js'
import { CODE_RULES, profileModes } from './timbre-rule-modes.js'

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
const rule = (body: any, id: string) => body.rules.find((r: any) => r.id === id)

test('every code rule has words for the Rules screen, and every rule starts in warn', async () => {
  assert.deepEqual(Object.keys(CODE_RULES).sort(), [...SOURCE_RULE_IDS].sort())
  const f = await fixture()
  const r = await f.call('owner', 'GET', '/timbre/rules/code')
  assert.equal(r.status, 200)
  assert.equal(r.body.rules.length, SOURCE_RULE_IDS.length)
  assert.ok(r.body.rules.every((x: any) => x.mode === 'warn' && x.setBy === null && x.asking === null))
  assert.equal(r.body.engineeringCovered, false)
  assert.equal((await f.call('ed', 'GET', '/timbre/rules/code')).status, 200, 'anyone who can open Harmonic reads them')
})

test('relaxing is at once, needs a reason and is logged; only an owner may', async () => {
  const f = await fixture()
  const path = '/timbre/rules/code/no-raw-px'
  assert.equal((await f.call('ed', 'PUT', path, { mode: 'off', reason: 'Legacy pages' })).status, 403)
  const noReason = await f.call('owner', 'PUT', path, { mode: 'off', reason: '  ' })
  assert.equal(noReason.status, 422)
  assert.equal(noReason.body.error.field, 'reason')
  const r = await f.call('owner', 'PUT', path, { mode: 'off', reason: 'Legacy pages use px until the spacing work' })
  assert.equal(r.status, 200)
  assert.equal(r.body.result, 'set')
  assert.deepEqual([rule(r.body, 'no-raw-px').mode, rule(r.body, 'no-raw-px').why], ['off', 'Legacy pages use px until the spacing work'])
  const logged = (await f.root.query(`select verb, after from core.audit_log where entity = 'core.timbre_rule_modes' order by created_at desc limit 1`)).rows[0]
  assert.equal(logged.verb, 'relaxed')
  assert.deepEqual([logged.after.from, logged.after.to, logged.after.reason], ['warn', 'off', 'Legacy pages use px until the spacing work'])
  assert.equal((await f.call('owner', 'PUT', path, { mode: 'off', reason: 'again' })).body.result, 'unchanged')
  assert.equal((await f.call('owner', 'PUT', '/timbre/rules/code/not-a-rule', { mode: 'off', reason: 'x' })).status, 404)
})

test('enforcing asks Engineering; the approval sets the mode; the pack profile names every rule', async () => {
  const f = await fixture()
  const path = '/timbre/rules/code/no-inline-hex-colors'
  const refused = await f.call('owner', 'PUT', path, { mode: 'enforce', reason: 'Brand refresh is done' })
  assert.equal(refused.status, 409)
  assert.equal(refused.body.error.code, 'reviewers_missing')

  assert.equal((await f.call('owner', 'PUT', '/approval-workflows/design_rule_mode/stages/engineering/reviewers', { teamId: null, approvers: [f.ids.ben], backups: [] })).status, 200)
  const asked = await f.call('owner', 'PUT', path, { mode: 'enforce', reason: 'Brand refresh is done' })
  assert.equal(asked.status, 200)
  assert.equal(asked.body.result, 'asked')
  const r = rule(asked.body, 'no-inline-hex-colors')
  assert.equal(r.mode, 'warn', 'still warn until approved')
  assert.deepEqual([r.asking.why, r.asking.approvers, r.asking.canAnswer], ['Brand refresh is done', ['Ben Lee'], false])
  assert.equal((await f.call('owner', 'PUT', path, { mode: 'enforce' })).body.error.code, 'already_asked')
  assert.equal(rule((await f.call('ben', 'GET', '/timbre/rules/code')).body, 'no-inline-hex-colors').asking.canAnswer, true)

  // Someone who is not the approver cannot answer; a reject needs a reason.
  assert.equal((await f.call('ed', 'POST', `${path}/answers`, { outcome: 'approve' })).status, 403)
  assert.equal((await f.call('ben', 'POST', `${path}/answers`, { outcome: 'reject', reason: '' })).status, 422)
  const done = await f.call('ben', 'POST', `${path}/answers`, { outcome: 'approve' })
  assert.equal(done.status, 200)
  const after = rule(done.body, 'no-inline-hex-colors')
  assert.deepEqual([after.mode, after.asking, after.why], ['enforce', null, 'Brand refresh is done'])
  const modes = await profileModes(f.root, f.ws)
  assert.equal(Object.keys(modes).length, SOURCE_RULE_IDS.length)
  assert.equal(modes['no-inline-hex-colors'], 'enforce')
  assert.equal(modes['no-raw-px'], 'warn')
  assert.equal((await f.call('ben', 'POST', `${path}/answers`, { outcome: 'approve' })).status, 409, 'nothing waiting any more')
})

test('relaxing a rule while enforcing it is asked for withdraws the request; the asker can withdraw too', async () => {
  const f = await fixture()
  await f.call('owner', 'PUT', '/approval-workflows/design_rule_mode/stages/engineering/reviewers', { teamId: null, approvers: [f.ids.ben], backups: [] })
  const path = '/timbre/rules/code/a11y-missing-alt'
  await f.call('owner', 'PUT', path, { mode: 'enforce', reason: 'Audit' })
  const relaxed = await f.call('owner', 'PUT', path, { mode: 'warn', reason: 'Not yet: the image service lacks alt text' })
  assert.equal(relaxed.status, 200)
  assert.equal(rule(relaxed.body, 'a11y-missing-alt').asking, null)
  assert.equal(rule(relaxed.body, 'a11y-missing-alt').mode, 'warn')

  await f.call('owner', 'PUT', path, { mode: 'enforce', reason: 'Audit' })
  assert.equal((await f.call('ed', 'POST', `${path}/withdraw`)).status, 403)
  const w = await f.call('owner', 'POST', `${path}/withdraw`)
  assert.equal(w.status, 200)
  assert.equal(rule(w.body, 'a11y-missing-alt').asking, null)
  assert.equal((await f.call('owner', 'POST', `${path}/withdraw`)).status, 409)
})

test('the person who asked approves only when nobody else can', async () => {
  const f = await fixture()
  const me = (await f.call('owner', 'GET', '/me')).body.userId as string
  const path = '/timbre/rules/code/a11y-missing-alt'
  await f.call('owner', 'PUT', '/approval-workflows/design_rule_mode/stages/engineering/reviewers', { teamId: null, approvers: [me], backups: [f.ids.ben] })
  const asked = await f.call('owner', 'PUT', path, { mode: 'enforce', reason: 'Alt text is done' })
  assert.equal(rule(asked.body, 'a11y-missing-alt').asking.canAnswer, false, 'someone else can answer')
  assert.deepEqual(rule(asked.body, 'a11y-missing-alt').asking.approvers, ['Ben Lee'], 'the asker is not shown as who it waits on')
  const own = await f.call('owner', 'POST', `${path}/answers`, { outcome: 'approve' })
  assert.equal(own.status, 403)
  assert.equal(own.body.error.code, 'own_request')
  assert.equal(rule((await f.call('ben', 'GET', '/timbre/rules/code')).body, 'a11y-missing-alt').asking.canAnswer, true)
  assert.equal(rule((await f.call('ben', 'POST', `${path}/answers`, { outcome: 'approve' })).body, 'a11y-missing-alt').mode, 'enforce')

  // The only approver, with no backup: they may answer their own request.
  await f.call('owner', 'PUT', '/approval-workflows/design_rule_mode/stages/engineering/reviewers', { teamId: null, approvers: [me], backups: [] })
  const solo = await f.call('owner', 'PUT', '/timbre/rules/code/no-inline-style', { mode: 'enforce' })
  assert.equal(rule(solo.body, 'no-inline-style').asking.canAnswer, true)
  assert.equal(rule((await f.call('owner', 'POST', '/timbre/rules/code/no-inline-style/answers', { outcome: 'approve' })).body, 'no-inline-style').mode, 'enforce')
})

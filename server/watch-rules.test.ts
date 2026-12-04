import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase } from './test-utils.js'
import { judge, RULES, type Rules } from './closed-loop-verdict.js'
import { LIMITS, rulesFor } from './watch-rules.js'
import type { Counts } from './closed-loop.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const base = (cohort: number, accounts: number): Counts => ({ days: 60, from: '2026-01-01', to: '2026-03-01', cohort, topic: cohort, all: 40, cohortAccounts: accounts })
const since = (days: number, cohort: number): Counts => ({ days, from: '', to: '', cohort, topic: cohort, all: 40, cohortAccounts: 2 })

async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  await pg.query(`update core.users set email = replace(email, 'demo.signalflow.example', 'acme-research.com') where email like '%@demo.signalflow.example'`)
  const as = (who: string) => createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: `${who}@acme-research.com` }, getDb: () => db, mailer: recordingMailer() })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const ws = ((await pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  return { pg, db, ws, owner: as('david'), call }
}

test('judge: the thresholds are the ones passed in; the defaults are unchanged when none are', () => {
  // 12 signals in 60 days, 40 days in, 2 heard: about 8 expected, a ratio of 0.25: improving by the defaults.
  assert.equal(judge(base(12, 4), since(40, 2)).verdict, 'improving')
  // A stricter workspace wants a ratio of 0.2 or less, and 3 weeks of age before saying anything.
  const strict: Rules = { ...RULES, IMPROVING_RATIO: 0.2, MIN_DAYS: 21 }
  assert.equal(judge(base(12, 4), since(40, 2), strict).verdict, 'no_change')
  assert.equal(judge(base(24, 4), since(18, 0), strict).verdict, 'too_early')
  assert.equal(judge(base(24, 4), since(18, 0)).verdict, 'improving', 'by the defaults 18 days is old enough')
  // More history needed before launch.
  assert.equal(judge(base(8, 4), since(40, 0), { ...RULES, MIN_BASELINE_SIGNALS: 10 }).verdict, 'not_enough_signal')
})

test('a workspace with nothing saved uses the defaults; an owner changes them, the change is audited, and reset puts them back', async () => {
  const f = await fixture()
  const first = await (await f.call(f.owner, 'GET', '/launch-watch-rules')).json()
  assert.deepEqual(first.values, first.defaults)
  assert.deepEqual(first.changed, [])
  assert.equal(first.defaults.MIN_DAYS, RULES.MIN_DAYS)

  const put = await f.call(f.owner, 'PUT', '/launch-watch-rules', { MIN_DAYS: 21, IMPROVING_RATIO: 0.5 })
  assert.equal(put.status, 200)
  const now = await put.json()
  assert.equal(now.values.MIN_DAYS, 21)
  assert.equal(now.values.IMPROVING_RATIO, 0.5)
  assert.equal(now.values.WORSE_RATIO, RULES.WORSE_RATIO, 'what was not sent is unchanged')
  assert.deepEqual([...now.changed].sort(), ['IMPROVING_RATIO', 'MIN_DAYS'])
  assert.equal((await rulesFor(f.db.inWorkspace(f.ws), f.ws)).MIN_DAYS, 21, 'the verdict code reads the same numbers')

  // Setting one back to its default stores nothing for it.
  const back = await (await f.call(f.owner, 'PUT', '/launch-watch-rules', { MIN_DAYS: RULES.MIN_DAYS })).json()
  assert.deepEqual(back.changed, ['IMPROVING_RATIO'])

  const reset = await (await f.call(f.owner, 'PUT', '/launch-watch-rules', { reset: true })).json()
  assert.deepEqual(reset.changed, [])
  const audit = (await f.pg.query<any>(`select verb from core.audit_log where entity = 'core.workspace_watch_rules' order by created_at`)).rows.map((r) => r.verb)
  assert.deepEqual(audit, ['changed', 'changed', 'reset'])
})

test('a number outside its limits, or a pair that no longer makes sense, is refused and nothing is saved', async () => {
  const f = await fixture()
  for (const bad of [{ MIN_DAYS: LIMITS.MIN_DAYS.min - 1 }, { MIN_DAYS: 14.5 }, { MIN_BASELINE_ACCOUNTS: 1 }, { MIN_BASELINE_SIGNALS: 0 }, { IMPROVING_RATIO: 0.9 }, { WORSE_RATIO: 1.1 }]) {
    const r = await f.call(f.owner, 'PUT', '/launch-watch-rules', bad)
    assert.equal(r.status, 422, JSON.stringify(bad))
  }
  const after = await (await f.call(f.owner, 'GET', '/launch-watch-rules')).json()
  assert.deepEqual(after.changed, [])
})

test('only an owner may change them; an editor may read them but not change them', async () => {
  const f = await fixture()
  const email = (await f.pg.query<any>(`select u.email from core.memberships m join core.users u on u.id = m.user_id where m.role = 'editor' limit 1`)).rows[0].email as string
  const editor = createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: email }, getDb: () => f.db, mailer: recordingMailer() })
  assert.equal((await f.call(editor, 'GET', '/launch-watch-rules')).status, 200)
  assert.equal((await f.call(editor, 'PUT', '/launch-watch-rules', { MIN_DAYS: 20 })).status, 403)
})

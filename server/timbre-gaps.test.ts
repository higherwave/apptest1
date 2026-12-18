// Gaps (slice C): one list of what the newest checks found, each with the flag its rule has now; a gap leaves when the next check no longer finds it.
// Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { recordingMailer } from './mailer.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

async function fixture() {
  const { db: root } = await createDemoDatabase()
  const ws = (await root.query(`select id from core.workspaces order by created_at limit 1`)).rows[0].id as string
  const app = createApp({ env: { DEV_TOKEN: 's3cret', APP_URL: 'https://sf.test' }, getDb: () => root, mailer: recordingMailer() })
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  await call('PUT', '/timbre/preview', { enabled: true })
  const proto = (await call('POST', '/timbre/prototypes', { title: 'Checkout', url: 'https://example.com/checkout', status: 'exploring', tags: [] })).body.id as string
  const check = (findings: unknown[], at: string) =>
    root.query(`insert into core.timbre_checks (workspace_id, prototype_id, rule_pack, score, errors, warnings, findings, checked_at) values ($1, $2, 'p', 50, 0, 0, $3::jsonb, $4)`, [ws, proto, JSON.stringify(findings), at])
  return { root, ws, call, proto, check }
}

test('nothing checked: no gaps, and the page can say so', async () => {
  const f = await fixture()
  const r = await f.call('GET', '/timbre/gaps')
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.gaps, [])
  assert.equal(r.body.checked.prototype, 0)
})

test('the newest check of a prototype is its gaps, with today’s flag, blocks first', async () => {
  const f = await fixture()
  await f.check([{ rule: 'image-alt', severity: 'warning', count: 9, examples: ['img.hero'] }], '2026-01-01T00:00:00Z')
  await f.check([
    { rule: 'inline-style', severity: 'warning', count: 5, examples: [] },
    { rule: 'image-alt', severity: 'warning', count: 2, examples: ['img.hero'] },
  ], '2026-02-01T00:00:00Z')
  const r = (await f.call('GET', '/timbre/gaps')).body
  assert.equal(r.checked.prototype, 1)
  assert.deepEqual(r.gaps.map((g: any) => [g.rule, g.flag, g.count, g.group, g.where]), [['image-alt', 'block', 2, 'accessibility', 'prototype'], ['inline-style', 'warn', 5, 'spacing-and-layout', 'prototype']], 'the older check is not counted, and accessibility blocks whatever the stored severity')
  assert.equal(r.gaps[0].href, `/timbre/gallery/${f.proto}`)
  // Tightening a rule changes the flag on its gaps at once; a clean newer check removes them.
  await f.call('PUT', '/timbre/rules/flags/inline-style', { flag: 'block' })
  assert.equal((await f.call('GET', '/timbre/gaps')).body.gaps.find((g: any) => g.rule === 'inline-style').flag, 'block')
  await f.check([], '2026-03-01T00:00:00Z')
  assert.deepEqual((await f.call('GET', '/timbre/gaps')).body.gaps, [])
})

test('a repo’s newest run is added up by rule, and its source rule ids read as the one rule', async () => {
  const f = await fixture()
  await f.root.query(
    `insert into core.timbre_ci_runs (workspace_id, repo, pass, files, enforced, warned, findings, received_at) values ($1, 'acme/shop', false, 3, 1, 2, $2::jsonb, now())`,
    [f.ws, JSON.stringify([
      { rule: 'no-raw-px', mode: 'warn', file: 'src/a.css', lines: [4], count: 2 },
      { rule: 'no-raw-px', mode: 'warn', file: 'src/b.css', lines: [9], count: 1 },
      { rule: 'a11y-missing-alt', mode: 'enforce', file: 'src/Hero.tsx', lines: [12], count: 1 },
    ])],
  )
  const gaps = (await f.call('GET', '/timbre/gaps')).body.gaps
  assert.deepEqual(gaps.map((g: any) => [g.rule, g.flag, g.count, g.where, g.itemName]), [['image-alt', 'block', 1, 'repo', 'acme/shop'], ['no-raw-px', 'warn', 3, 'repo', 'acme/shop']])
  assert.deepEqual(gaps[1].examples, ['src/a.css, line 4', 'src/b.css, line 9'])
})

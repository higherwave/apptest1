// Harmonic drift monitoring, slice 5 (server): signed-in pages are reported by a repo's own CI with its repo token. Harmonic stores what the page reader read, works the findings out with
// the workspace's own rules, and refuses anything that is not plain facts. A page that stops reporting is stale and the weekly run reports it as not checked, never as clean.
// Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { runWeeklyChecks } from './timbre-weekly.js'
import { recordingMailer } from './mailer.js'
import type { CheckService } from './timbre.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

// What a page reader takes off a signed-in page: here, one image with no description and one pale field.
const facts = (over: Record<string, unknown> = {}) => ({
  page: { lang: true, title: true, main: true, h1: 1 },
  texts: [{ sel: 'p', fg: '#0f172a', bg: '#ffffff', size: 16, bold: false, family: 'inter' }],
  colors: [{ value: '#0f172a', uses: 4 }, { value: '#ffffff', uses: 3 }],
  fonts: [{ family: 'inter', uses: 4 }],
  inlineStyles: 0,
  images: { total: 2, missingAlt: ['img.avatar'] },
  controls: [{ sel: 'button.save', tag: 'button', kind: 'button', named: true, w: 96, h: 40, inline: false }],
  headings: [1, 2],
  fakeControls: [],
  truncated: false,
  fields: [{ sel: 'input.pale', edge: '#e0e0e0', fill: null, around: '#ffffff' }],
  focus: [],
  ...over,
})
const report = (over: Record<string, unknown> = {}, name = 'Orders, signed in') => ({ run: { branch: 'main', commit: 'a1b2c3d4e5f6' }, pages: [{ name, width: 1280, snapshot: facts(over) }] })

async function fixture() {
  const { db: root } = await createDemoDatabase()
  const service: CheckService = async () => { throw new Error('Harmonic must never open a signed-in page') }
  const app = createApp({ env: { DEV_TOKEN: 's3cret', APP_URL: 'https://sf.test' }, getDb: () => root, mailer: recordingMailer(), timbreCheck: service })
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: res.status === 204 ? null : await res.json() }
  }
  const repo = async (token: string, body?: unknown) => {
    const res = await app.request('/api/v1/timbre/ci/monitor', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  await call('PUT', '/timbre/preview', { enabled: true })
  const token = (await call('POST', '/timbre/repos', { repo: 'acme/orders' })).body.token as string
  return { root, call, repo, token, service }
}

test('a repo reports a signed-in page: made on the first report, worked out with the workspace rules, kept with history, never opened by Harmonic', async () => {
  const f = await fixture()
  const first = await f.repo(f.token, report())
  assert.equal(first.status, 201)
  assert.equal(first.body.pages.length, 1)
  assert.deepEqual([first.body.pages[0].errors, first.body.pages[0].warnings], [1, 1], 'a missing description blocks; a pale field border warns')
  const list = (await f.call('GET', '/timbre/monitor/pages')).body.pages
  assert.equal(list.length, 1)
  const page = list[0]
  assert.deepEqual([page.kind, page.name, page.url, page.sourceRepo, page.stale, page.score], ['signed-in', 'Orders, signed in', '', 'acme/orders', false, first.body.pages[0].score])
  const detail = (await f.call('GET', `/timbre/monitor/pages/${page.id}`)).body
  assert.deepEqual(detail.findings.map((x: any) => x.rule).sort(), ['image-alt', 'non-text-contrast'])
  // A second report is the same page, one more row of history.
  const again = await f.repo(f.token, report({ images: { total: 2, missingAlt: [] } }))
  assert.equal(again.status, 201)
  const after = (await f.call('GET', `/timbre/monitor/pages/${page.id}`)).body
  assert.equal((await f.call('GET', '/timbre/monitor/pages')).body.pages.length, 1)
  assert.deepEqual([after.errors, after.history.length], [0, 2])
  assert.deepEqual(after.findings.map((x: any) => x.rule), ['non-text-contrast'])
  // The page's key is made up, never an address, and the audit log says a repo added it.
  assert.equal((await f.root.query(`select url from core.timbre_monitor_pages`)).rows[0].url, 'ci:acme/orders:Orders, signed in')
  const audit = (await f.root.query(`select verb, after from core.audit_log where entity = 'core.timbre_monitor_pages' order by created_at`)).rows
  assert.deepEqual(audit.map((a) => a.verb), ['added', 'checked', 'checked'])
  assert.equal(audit[0].after.repo, 'acme/orders')
})

test('Run check does not apply to a signed-in page, and removing it is allowed (a later report makes it again)', async () => {
  const f = await fixture()
  await f.repo(f.token, report())
  const id = (await f.call('GET', '/timbre/monitor/pages')).body.pages[0].id
  const check = await f.call('POST', `/timbre/monitor/pages/${id}/check`)
  assert.ok(check.status >= 400 && check.status < 500, 'refused')
  assert.match(JSON.stringify(check.body), /your own CI/i)
  assert.equal((await f.call('DELETE', `/timbre/monitor/pages/${id}`)).status, 204)
  assert.equal((await f.repo(f.token, report())).status, 201)
  assert.equal((await f.call('GET', '/timbre/monitor/pages')).body.pages.length, 1)
})

test('only plain facts are accepted: a bad token, an extra field, an address as a name or a label, a made-up colour or width are all refused', async () => {
  const f = await fixture()
  assert.equal((await f.repo('hrm_nope', report())).status, 401)
  const bad = async (body: unknown, why: string) => assert.equal((await f.repo(f.token, body)).status, 422, why)
  await bad({ ...report(), password: 'hunter2' }, 'an extra field at the top')
  const r = report() as any
  await bad({ ...r, pages: [{ ...r.pages[0], url: 'https://app.example.com/orders' }] }, 'an address next to the page')
  await bad(report({}, 'https://app.example.com/orders'), 'an address as the name')
  await bad(report({ images: { total: 1, missingAlt: ['img[src="https://cdn.example.com/a.png"]'] } }), 'an address inside a label')
  await bad(report({ texts: [{ sel: 'p', fg: '#0f172a', bg: '#ffffff', size: 16, bold: false, family: 'inter', words: 'Account 4417' }] }), 'the words of the page')
  await bad(report({ fields: [{ sel: 'input', edge: 'red', fill: null, around: null }] }), 'a colour that is not six hex digits')
  await bad({ pages: [{ name: 'X', width: 800, snapshot: facts() }] }, 'a width Harmonic does not use')
  await bad({ pages: [] }, 'no pages')
  assert.equal((await f.root.query(`select count(*)::int as n from core.timbre_monitor_pages`)).rows[0].n, 0, 'nothing was kept')
})

test('a signed-in page that stops reporting goes stale: the weekly run reports it as not checked, never opens it, and a new report clears it', async () => {
  const f = await fixture()
  await f.repo(f.token, report())
  await f.call('PUT', '/timbre/monitor/weekly', { enabled: true })
  const id = (await f.call('GET', '/timbre/monitor/pages')).body.pages[0].id
  const week1 = await runWeeklyChecks(f.root, f.service, { now: new Date() })
  assert.deepEqual([week1.checked, week1.failed, week1.remaining], [0, 0, 0], 'the weekly run leaves it to its repo')
  await f.root.query(`update core.timbre_monitor_pages set reported_at = now() - interval '9 days' where id = $1`, [id])
  const listed = (await f.call('GET', '/timbre/monitor/pages')).body.pages[0]
  assert.equal(listed.stale, true)
  assert.ok(listed.score !== null, 'it keeps its last findings, marked stale rather than hidden')
  const weekLater = await runWeeklyChecks(f.root, f.service, { now: new Date(Date.now() + 8 * 86_400_000) })
  assert.equal(weekLater.checked, 0)
  const last = (await f.call('GET', '/timbre/monitor/pages')).body.weekly.lastRun
  assert.deepEqual(last.unreachable.map((p: any) => p.name), ['Orders, signed in'], 'not checked, never clean')
  await f.repo(f.token, report())
  assert.equal((await f.call('GET', '/timbre/monitor/pages')).body.pages[0].stale, false)
})

test('a repo reports a page in the dark theme as a second page, held to the dark theme, beside the light one', async () => {
  const f = await fixture()
  const dark = facts({ colors: [{ value: '#60a5fa', uses: 4 }, { value: '#1e293b', uses: 3 }], images: { total: 0, missingAlt: [] }, fields: [] })
  const sent = { pages: [{ name: 'Orders, signed in', width: 1280, snapshot: dark }, { name: 'Orders, signed in', width: 1280, scheme: 'dark', snapshot: dark }] }
  const r = await f.repo(f.token, sent)
  assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.deepEqual(r.body.pages.map((p: any) => [p.name, p.scheme, p.warnings]), [['Orders, signed in', 'light', 1], ['Orders, signed in', 'dark', 0]], 'the dark colours are off-palette in the light page only')
  const list = (await f.call('GET', '/timbre/monitor/pages')).body.pages
  assert.deepEqual(list.map((p: any) => [p.name, p.scheme]).sort(), [['Orders, signed in (dark theme)', 'dark'], ['Orders, signed in', 'light']].sort())
  assert.equal((await f.repo(f.token, { pages: [{ name: 'X', width: 1280, scheme: 'blue', snapshot: dark }] })).status, 422)
})

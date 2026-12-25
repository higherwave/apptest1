// Harmonic drift monitoring, slice 1: who may watch and check pages; a check keeps the newest findings and adds a row of totals; a page that cannot be opened is never shown as clean.
// The browser is a stand-in (e2e/timbre.mjs runs the real one).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { CaptureError } from './capture.js'
import { createDemoDatabase } from './test-utils.js'
import type { Snapshot } from './timbre-rules.js'
import type { CheckService } from './timbre.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9])
const snapshot = (missingAlt: string[]): Snapshot => ({
  page: { lang: true, title: true, main: true, h1: 1 }, texts: [], colors: [{ value: '#0f172a', uses: 5 }], fonts: [{ family: 'inter', uses: 6 }], inlineStyles: 0,
  images: { total: 1, missingAlt }, controls: [], headings: [1, 2], fakeControls: [], truncated: false,
})

test('pages are watched, checked and removed; totals are kept for every check', async () => {
  let answer: () => Snapshot = () => snapshot(['img.hero'])
  const seen: { url: string; width?: number }[] = []
  const service: CheckService = async (url, view) => (seen.push({ url, width: view?.width }), { snapshot: answer(), image: { type: 'image/jpeg', data: JPEG } })
  const { db } = await createDemoDatabase()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db, timbreCheck: service })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const owner = as()
  const alex = as('alex') // editor
  const sam = as('sam') // viewer
  const list = async () => (await (await call(sam, 'GET', '/timbre/monitor/pages')).json()).pages

  assert.equal((await call(owner, 'GET', '/timbre/monitor/pages')).status, 404, 'off: not found')
  assert.equal((await call(owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)

  const body = { name: 'Account detail', url: 'https://example.com/account' }
  assert.equal((await call(sam, 'POST', '/timbre/monitor/pages', body)).status, 403, 'a viewer cannot add')
  assert.equal((await call(alex, 'POST', '/timbre/monitor/pages', { ...body, url: 'account' })).status, 422)
  assert.equal((await call(alex, 'POST', '/timbre/monitor/pages', { ...body, width: 500 })).status, 422)
  const page = await (await call(alex, 'POST', '/timbre/monitor/pages', body)).json()
  assert.deepEqual([page.width, page.score, page.checkedAt, page.lastError], [1280, null, null, null])
  assert.equal((await call(alex, 'POST', '/timbre/monitor/pages', body)).status, 409, 'the same page at the same width')
  const tablet = await (await call(alex, 'POST', '/timbre/monitor/pages', { ...body, name: 'Account detail, tablet', width: 1024 })).json()

  assert.equal((await call(sam, 'POST', `/timbre/monitor/pages/${page.id}/check`)).status, 403)
  const res = await call(alex, 'POST', `/timbre/monitor/pages/${page.id}/check`)
  assert.equal(res.status, 201)
  const checked = await res.json()
  assert.deepEqual([checked.score, checked.errors, checked.warnings], [85, 1, 0], 'one image without a text alternative is one error')
  assert.deepEqual(seen.at(-1), { url: body.url, width: 1280 })
  await call(alex, 'POST', `/timbre/monitor/pages/${tablet.id}/check`)
  assert.equal(seen.at(-1)!.width, 1024)

  // Fixed, then checked again: the newest result replaces the old one, and both checks' totals stay.
  answer = () => snapshot([])
  assert.equal((await (await call(alex, 'POST', `/timbre/monitor/pages/${page.id}/check`)).json()).score, 100)
  const history = async () => (await db.query('select score, counts from core.timbre_monitor_checks where page_id = $1 order by checked_at', [page.id])).rows
  assert.deepEqual((await history()).map((r) => [r.score, r.counts]), [[85, { 'image-alt': 1 }], [100, {}]])
  assert.deepEqual((await list()).map((p: any) => [p.name, p.score]), [['Account detail, tablet', 85], ['Account detail', 100]], 'worst first')

  // It cannot be opened: marked not checked, the earlier result stays, nothing is added to the history.
  answer = () => { throw new CaptureError('That page answered with an error (500), so there is nothing to capture.') }
  assert.equal((await call(alex, 'POST', `/timbre/monitor/pages/${page.id}/check`)).status, 422)
  const after = (await list()).find((p: any) => p.id === page.id)
  assert.deepEqual([after.score, after.lastError.includes('500'), (await history()).length], [100, true, 2])

  assert.equal((await call(sam, 'DELETE', `/timbre/monitor/pages/${page.id}`)).status, 403)
  assert.equal((await call(alex, 'DELETE', `/timbre/monitor/pages/${page.id}`)).status, 204)
  assert.equal((await history()).length, 0, 'its history goes with it')
  assert.equal((await call(alex, 'POST', `/timbre/monitor/pages/${page.id}/check`)).status, 404)
})

test('hundreds of findings stay a short answer, and a rule cannot be set aside for a page', async () => {
  const many = Array.from({ length: 500 }, (_, i) => `img.row-${i}`)
  const service: CheckService = async () => ({ snapshot: snapshot(many), image: { type: 'image/jpeg', data: JPEG } })
  const { db } = await createDemoDatabase()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db, timbreCheck: service })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const owner = as()
  const alex = as('alex') // editor
  const sam = as('sam') // viewer
  assert.equal((await call(owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)
  const page = await (await call(alex, 'POST', '/timbre/monitor/pages', { name: 'Big list', url: 'https://example.com/list' })).json()
  const path = `/timbre/monitor/pages/${page.id}`
  const detail = async (app = sam) => (await call(app, 'GET', path)).json()

  assert.deepEqual((await detail()).findings, [], 'never checked: nothing to show')
  await call(alex, 'POST', `${path}/check`)
  const found = await detail()
  assert.equal(found.findings[0].count, 500)
  assert.ok(found.findings[0].examples.length <= 20, 'a few examples, not every place')
  assert.ok(JSON.stringify(found).length < 5_000)

  // Rules are never set aside for one page (retired 2026-12-18): a Block is refused earlier, a Warn simply passes.
  assert.equal((await call(owner, 'POST', `${path}/exceptions`, { rule: 'image-alt', reason: 'Decorative row art', expiresOn: '2099-01-01' })).status, 404)
})

test('history: a planted change lowers the score and flags the page, fixing it shows on the trend, and a change of rules is told apart', async () => {
  let missing: string[] = []
  let oneOff = false
  let headings = 1
  let opened = 0
  const service: CheckService = async () => {
    opened++
    const bad = oneOff && opened % 2 === 1
    const read = snapshot(bad ? ['img.slow'] : missing)
    return { snapshot: { ...read, page: { ...read.page, h1: headings } }, image: { type: 'image/jpeg', data: JPEG } }
  }
  const { db } = await createDemoDatabase()
  const app = createApp({ env: { DEV_TOKEN: 's3cret' }, getDb: () => db, timbreCheck: service })
  const call = (method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  assert.equal((await call('PUT', '/timbre/preview', { enabled: true })).status, 200)
  const page = await (await call('POST', '/timbre/monitor/pages', { name: 'Account', url: 'https://example.com/account' })).json()
  const check = async () => (await call('POST', `/timbre/monitor/pages/${page.id}/check`)).json()
  const list = async () => (await call('GET', '/timbre/monitor/pages')).json()
  const history = async () => (await (await call('GET', `/timbre/monitor/pages/${page.id}`)).json()).history
  // Earlier rounds are more than an hour apart, so each is its own point on the trend.
  const later = () => db.query(`update core.timbre_monitor_checks set checked_at = checked_at - interval '2 hours'`)

  assert.deepEqual([(await check()).change, (await list()).trend.length], [null, 1])

  // A one-off: the first look finds something, the second does not, and the second is what counts.
  await later()
  oneOff = true
  opened = 0
  assert.equal((await check()).score, 100)
  assert.equal(opened, 2, 'a lower score is looked at twice')
  oneOff = false

  await later()
  missing = ['img.hero']
  const slipped = await check()
  assert.deepEqual([slipped.score, slipped.change, slipped.previousScore], [85, 'slipped', 100])

  await later()
  missing = []
  const fixed = await check()
  assert.deepEqual([fixed.score, fixed.change], [100, null])
  assert.deepEqual((await history()).map((h: any) => [h.score, h.rulesChanged]), [[100, false], [100, false], [85, false], [100, false]])
  assert.deepEqual((await list()).trend.map((t: any) => [t.pages, t.findings, t.cleanPages]), [[1, 0, 1], [1, 0, 1], [1, 1, 0], [1, 0, 1]])

  // An owner's new rule lowers a score: it says the rules changed instead of "slipped".
  // (The second heading alone breaks no core rule.)
  headings = 2
  assert.equal((await call('POST', '/timbre/rules/custom', { name: 'One main heading', template: 'one-h1', params: {}, severity: 'error', product: null })).status, 201)
  await later()
  const ruled = await check()
  assert.ok(ruled.score < 100, 'the new rule counts')
  assert.equal(ruled.change, 'rules')
  assert.equal((await history()).at(-1).rulesChanged, true)
})

test('dark checks: on, each public page gets a dark check held to the dark theme; a page added later too; removing the page, or turning it off, removes them', async () => {
  const seen: { url: string; scheme?: string }[] = []
  // A page that draws only in the dark theme's colours: light checks call them off-palette, dark checks do not.
  const darkOnly = (): Snapshot => ({ ...snapshot([]), colors: [{ value: '#60a5fa', uses: 5 }, { value: '#1e293b', uses: 5 }] })
  const service: CheckService = async (url, view) => (seen.push({ url, scheme: view?.scheme }), { snapshot: darkOnly(), image: { type: 'image/jpeg', data: JPEG } })
  const { db } = await createDemoDatabase()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db, timbreCheck: service })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const [owner, alex] = [as(), as('alex')]
  assert.equal((await call(owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)
  const state = async () => (await (await call(owner, 'GET', '/timbre/monitor/pages')).json())
  const first = await (await call(alex, 'POST', '/timbre/monitor/pages', { name: 'Account', url: 'https://example.com/account' })).json()
  assert.equal(first.scheme, 'light')
  assert.equal((await state()).darkChecks, false)
  assert.equal((await call(alex, 'PUT', '/timbre/monitor/dark-checks', { enabled: true })).status, 403, 'only an owner')

  { const r = await call(owner, 'PUT', '/timbre/monitor/dark-checks', { enabled: true }); assert.equal(r.status, 200, JSON.stringify(await r.clone().json())) }
  let s = await state()
  assert.equal(s.darkChecks, true)
  assert.deepEqual(s.pages.map((p: any) => [p.name, p.scheme]).sort(), [['Account (dark theme)', 'dark'], ['Account', 'light']])
  const added = await (await call(alex, 'POST', '/timbre/monitor/pages', { name: 'Billing', url: 'https://example.com/billing', width: 1024 })).json()
  s = await state()
  assert.equal(s.pages.filter((p: any) => p.scheme === 'dark').length, 2, 'a page added while it is on gets its dark check')

  const light = s.pages.find((p: any) => p.name === 'Account')
  const dark = s.pages.find((p: any) => p.name === 'Account (dark theme)')
  const lightResult = await (await call(alex, 'POST', `/timbre/monitor/pages/${light.id}/check`)).json()
  const darkResult = await (await call(alex, 'POST', `/timbre/monitor/pages/${dark.id}/check`)).json()
  assert.deepEqual(seen.slice(-2), [{ url: 'https://example.com/account', scheme: undefined }, { url: 'https://example.com/account', scheme: 'dark' }])
  assert.ok(lightResult.warnings > 0, 'the dark colours are off-palette in the light theme')
  assert.equal(darkResult.warnings, 0, 'and allowed in the dark one')

  assert.equal((await call(alex, 'DELETE', `/timbre/monitor/pages/${added.id}`)).status, 204)
  assert.deepEqual((await state()).pages.map((p: any) => p.name).sort(), ['Account', 'Account (dark theme)'], 'removing a page removes its dark check')
  assert.equal((await call(owner, 'PUT', '/timbre/monitor/dark-checks', { enabled: false })).status, 200)
  assert.deepEqual((await state()).pages.map((p: any) => p.name), ['Account'])
})

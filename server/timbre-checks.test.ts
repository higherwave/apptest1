// Harmonic, slice 2a: a rendered check keeps findings, a score and a picture; who may run one; the palette it is held to; history that is capped; and nothing of the page's words in what is kept.
// The browser is a stand-in here (the real one is exercised by e2e/timbre.mjs against pages whose findings are counted by hand).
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

const flawed = (): Snapshot => ({
  page: { lang: false, title: true, main: true, h1: 1 },
  texts: [{ sel: 'p.grey', fg: '#999999', bg: '#ffffff', size: 16, bold: false, family: 'inter' }],
  colors: [{ value: '#ff00aa', uses: 3 }, { value: '#0f172a', uses: 5 }],
  fonts: [{ family: 'inter', uses: 6 }],
  inlineStyles: 0,
  images: { total: 1, missingAlt: ['img.hero'] },
  controls: [],
  headings: [1, 2],
  fakeControls: [],
  truncated: false,
})

async function fixture(service: CheckService | null) {
  const { pglite: pg, db } = await createDemoDatabase()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db, timbreCheck: service })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const f = { pg, db, call, owner: as(), alex: as('alex'), sam: as('sam') }
  assert.equal((await call(f.owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)
  const proto = await (await call(f.alex, 'POST', '/timbre/prototypes', { title: 'Renewal workspace', url: 'https://example.com/renewal', product: null, pattern: null, usageNotes: null, status: 'exploring', tags: [], ownerId: null })).json()
  return { ...f, proto }
}

test('a check keeps the findings, a score and a picture; an editor can run one, a viewer cannot', async () => {
  const seen: string[] = []
  const f = await fixture(async (url) => (seen.push(url), { snapshot: flawed(), image: { type: 'image/jpeg', data: JPEG } }))
  assert.equal((await f.call(f.sam, 'POST', `/timbre/prototypes/${f.proto.id}/check`)).status, 403)
  assert.equal((await f.call(f.alex, 'POST', '/timbre/prototypes/00000000-0000-0000-0000-000000000000/check')).status, 404)
  const res = await f.call(f.alex, 'POST', `/timbre/prototypes/${f.proto.id}/check`)
  assert.equal(res.status, 201)
  assert.deepEqual(seen, ['https://example.com/renewal'])
  const check = await res.json()
  // Counted by hand: grey text fails contrast (error 15), the image has no alt (error 15), the page has no language (error 15), one off-palette color (warning 5).
  assert.deepEqual(check.findings.map((x: any) => [x.rule, x.count]), [['text-contrast', 1], ['image-alt', 1], ['page-language', 1], ['off-palette-color', 1]])
  assert.deepEqual([check.errors, check.warnings, check.score], [3, 1, 100 - 45 - 5])
  assert.equal(check.rulePack, '1.1')
  assert.equal(check.dsVersion, null, 'no version released yet: the core colors were used')
  assert.equal(check.hasImage, true)
  const listed = (await (await f.call(f.sam, 'GET', '/timbre/prototypes')).json()).prototypes.find((x: any) => x.id === f.proto.id)
  assert.deepEqual([listed.check.id, listed.check.hasImage], [check.id, true], 'the gallery knows the newest check has a picture, for its thumbnail')
  // The picture comes back as the same bytes, to anyone who can read Harmonic.
  const img = await f.call(f.sam, 'GET', `/timbre/prototypes/${f.proto.id}/checks/${check.id}/image`)
  assert.equal(img.headers.get('content-type'), 'image/jpeg')
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), JPEG)
  // The gallery list carries the newest check's summary, and a prototype never checked has none.
  const other = await (await f.call(f.alex, 'POST', '/timbre/prototypes', { title: 'Second', url: 'https://example.com/two', product: null, pattern: null, usageNotes: null, status: 'exploring', tags: [], ownerId: null })).json()
  const list = (await (await f.call(f.sam, 'GET', '/timbre/prototypes')).json()).prototypes
  assert.equal(list.find((p: any) => p.id === f.proto.id).check.score, 50)
  assert.equal(list.find((p: any) => p.id === other.id).check, null)
  // The check is in the audit log, with the score and no page content.
  const audit = (await f.pg.query<any>(`select after from core.audit_log where entity = 'core.timbre_checks'`)).rows
  assert.equal(audit.length, 1)
  assert.deepEqual(Object.keys(audit[0].after).sort(), ['errors', 'prototype', 'score', 'warnings'])
})

test('the page is held to the palette of the latest RELEASED version, not the draft', async () => {
  const f = await fixture(async () => ({ snapshot: flawed(), image: { type: 'image/jpeg', data: JPEG } }))
  const colors = async () => (await (await f.call(f.alex, 'POST', `/timbre/prototypes/${f.proto.id}/check`)).json()).findings.find((x: any) => x.rule === 'off-palette-color')?.examples
  assert.deepEqual(await colors(), ['#ff00aa (3 uses)'])
  // A draft change alone does not move the palette; releasing it does.
  assert.equal((await f.call(f.alex, 'PUT', '/timbre/design-system/items/accent', { value: '#ff00aa' })).status, 200)
  assert.deepEqual(await colors(), ['#ff00aa (3 uses)'], 'unreleased: the page still fails')
  // Releasing goes through approval (slice A5): David approves every stage himself here.
  const david = (await f.pg.query<any>(`select id from core.users where email = 'david@demo.signalflow.example'`)).rows[0].id
  for (const stage of ['design', 'engineering', 'accessibility']) {
    assert.equal((await f.call(f.owner, 'PUT', `/approval-workflows/design_system_version/stages/${stage}/reviewers`, { teamId: null, approvers: [david], backups: [] })).status, 200)
  }
  assert.equal((await f.call(f.owner, 'POST', '/timbre/design-system/release', {})).status, 202)
  for (const stage of ['design', 'engineering', 'accessibility']) assert.equal((await f.call(f.owner, 'POST', '/timbre/approval/answers', { stage, outcome: 'approve' })).status, 200)
  const after = await (await f.call(f.alex, 'POST', `/timbre/prototypes/${f.proto.id}/check`)).json()
  assert.equal(after.dsVersion, 1)
  assert.equal(after.findings.find((x: any) => x.rule === 'off-palette-color'), undefined, 'the color is now in the design system, so it is no longer a finding')
})

test('history keeps the newest ten checks, newest first, and a removed prototype takes its checks with it', async () => {
  const f = await fixture(async () => ({ snapshot: flawed(), image: { type: 'image/jpeg', data: JPEG } }))
  for (let i = 0; i < 12; i++) assert.equal((await f.call(i % 2 ? f.alex : f.owner, 'POST', `/timbre/prototypes/${f.proto.id}/check`)).status, 201)
  const { checks } = await (await f.call(f.sam, 'GET', `/timbre/prototypes/${f.proto.id}/checks`)).json()
  assert.equal(checks.length, 10)
  assert.ok(checks.every((c: any, i: number) => i === 0 || checks[i - 1].checkedAt >= c.checkedAt))
  assert.equal((await f.call(f.alex, 'DELETE', `/timbre/prototypes/${f.proto.id}`)).status, 204)
  assert.equal(Number((await f.pg.query<any>('select count(*)::int n from core.timbre_checks')).rows[0].n), 0)
})

test('a page that cannot be opened is a plain 422 with the reason, and nothing is kept; with no browser it is a 503', async () => {
  const f = await fixture(async () => {
    throw new CaptureError('That address is on a private network, so it cannot be captured.')
  })
  const res = await f.call(f.alex, 'POST', `/timbre/prototypes/${f.proto.id}/check`)
  assert.equal(res.status, 422)
  assert.equal((await res.json()).error.code, 'check_failed')
  assert.equal(Number((await f.pg.query<any>('select count(*)::int n from core.timbre_checks')).rows[0].n), 0)
  const none = await fixture(null)
  assert.equal((await none.call(none.alex, 'POST', `/timbre/prototypes/${none.proto.id}/check`)).status, 503)
})

test('the rules are readable by everyone, only while Harmonic is on, and are the same pack the checks use', async () => {
  const f = await fixture(null)
  const rules = await (await f.call(f.sam, 'GET', '/timbre/rules')).json()
  assert.equal(rules.pack, '1.1')
  assert.ok(rules.rules.length >= 10 && rules.rules.every((r: any) => r.reason && r.fix))
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/preview', { enabled: false })).status, 200)
  assert.equal((await f.call(f.sam, 'GET', '/timbre/rules')).status, 404)
})

// Harmonic, slice 2b: an owner's rules from templates and the dry run. Only owners write; a change re-works the newest check of every prototype from its kept snapshot
// with no browser; older checks stay as they were; a dry run counts what a rule WOULD flag, by hand-countable numbers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import type { Snapshot } from './timbre-rules.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9])
const base = (): Snapshot => ({
  page: { lang: true, title: true, main: true, h1: 1 },
  texts: [{ sel: 'p', fg: '#0f172a', bg: '#ffffff', size: 16, bold: false, family: 'inter' }],
  colors: [{ value: '#0f172a', uses: 4 }, { value: '#ffffff', uses: 3 }],
  fonts: [{ family: 'inter', uses: 4 }],
  inlineStyles: 0,
  images: { total: 0, missingAlt: [] },
  controls: [],
  headings: [1],
  fakeControls: [],
  truncated: false,
})
const inFuture = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  // What the stand-in browser reads for each address.
  const pages: Record<string, Snapshot> = {}
  let opened = 0
  const service = async (url: string) => (opened++, { snapshot: pages[url] ?? base(), image: { type: 'image/jpeg' as const, data: JPEG } })
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db, timbreCheck: service })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const f = { pg, db, call, owner: as(), alex: as('alex'), sam: as('sam'), pages, opened: () => opened }
  assert.equal((await call(f.owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)
  const proto = async (title: string, product: string | null) => (await (await call(f.alex, 'POST', '/timbre/prototypes', { title, url: `https://example.com/${title.replace(/\W/g, '')}`, product, pattern: null, usageNotes: null, status: 'exploring', tags: [] })).json())
  return { ...f, proto }
}
const rule = (over: Record<string, unknown> = {}) => ({ name: 'No inline styles', template: 'max-inline-styles', params: { n: 0 }, severity: 'warning', product: null, ...over })

test('only an owner writes rules; everyone reads them; bad parameters are refused with the reason', async () => {
  const f = await fixture()
  for (const who of [f.alex, f.sam]) {
    assert.equal((await f.call(who, 'POST', '/timbre/rules/custom', rule())).status, 403)
  }
  assert.equal((await f.call(f.sam, 'POST', '/timbre/rules/dry-run', rule())).status, 403, 'a viewer cannot dry run')
  assert.equal((await f.call(f.alex, 'POST', '/timbre/rules/dry-run', rule())).status, 200, 'an editor can')
  const bad = await f.call(f.owner, 'POST', '/timbre/rules/custom', rule({ template: 'min-text-size', params: { px: 2 } }))
  assert.equal(bad.status, 422)
  assert.match((await bad.json()).error.message, /from 8 to 48/)
  assert.equal((await f.call(f.owner, 'POST', '/timbre/rules/custom', rule({ template: 'nope' }))).status, 422)
  const made = await f.call(f.owner, 'POST', '/timbre/rules/custom', rule())
  assert.equal(made.status, 201)
  const lists = await (await f.call(f.sam, 'GET', '/timbre/rules')).json()
  assert.equal(lists.custom.length, 1)
  assert.ok(lists.templates.length >= 7 && lists.templates.every((t: any) => t.title && t.description))
  const audit = (await f.pg.query<any>(`select verb from core.audit_log where entity = 'core.timbre_rules'`)).rows
  assert.deepEqual(audit.map((a: any) => a.verb), ['added'])
})

test('a rule flags pages on the next check and, when it changes, the newest check is worked out again from its snapshot with no browser', async () => {
  const f = await fixture()
  const p = await f.proto('Renewal', 'Anchor')
  f.pages['https://example.com/Renewal'] = { ...base(), inlineStyles: 3 }
  const first = await (await f.call(f.alex, 'POST', `/timbre/prototypes/${p.id}/check`)).json()
  assert.equal(first.score, 100 - 7, 'the core inline-style rule already costs a warning: 5 plus 2 for the other two elements')
  const made = await (await f.call(f.owner, 'POST', '/timbre/rules/custom', rule({ severity: 'error' }))).json()
  assert.equal(f.opened(), 1, 'saving a rule opened no browser')
  const after = (await (await f.call(f.sam, 'GET', `/timbre/prototypes/${p.id}/checks`)).json()).checks
  const now = after[0]
  assert.equal(now.id, first.id, 'the same check, worked out again')
  assert.deepEqual(now.findings.map((x: any) => x.rule), ['inline-style', `custom:${made.id}`])
  assert.equal(now.findings[1].title, 'No inline styles')
  assert.deepEqual([now.errors, now.warnings, now.score], [1, 1, 100 - 7 - 15])
  // The gallery card shows the new standing.
  assert.equal((await (await f.call(f.sam, 'GET', '/timbre/prototypes')).json()).prototypes[0].check.score, 78)
  // A second check keeps its snapshot; the first one loses it (history is as it was).
  await f.call(f.alex, 'POST', `/timbre/prototypes/${p.id}/check`)
  const kept = (await f.pg.query<any>(`select snapshot is not null as has from core.timbre_checks order by checked_at, id`)).rows.map((r: any) => r.has)
  assert.deepEqual(kept, [false, true])
  // Switching the rule off or deleting it takes the finding away again; the older check is untouched.
  assert.equal((await f.call(f.owner, 'PUT', `/timbre/rules/custom/${made.id}`, rule({ severity: 'error', enabled: false }))).status, 200)
  let list = (await (await f.call(f.sam, 'GET', `/timbre/prototypes/${p.id}/checks`)).json()).checks
  assert.deepEqual(list[0].findings.map((x: any) => x.rule), ['inline-style'])
  assert.equal(list[1].score, 78, 'the older check is history: frozen as it stood when the second check was made')
  assert.equal((await f.call(f.owner, 'PUT', `/timbre/rules/custom/${made.id}`, rule({ severity: 'error', enabled: true }))).status, 200)
  assert.equal((await f.call(f.owner, 'DELETE', `/timbre/rules/custom/${made.id}`)).status, 204)
  list = (await (await f.call(f.sam, 'GET', `/timbre/prototypes/${p.id}/checks`)).json()).checks
  assert.equal(list[0].score, 93)
  assert.equal((await f.call(f.owner, 'DELETE', `/timbre/rules/custom/${made.id}`)).status, 404)
})

test('a rule for one product leaves the other products alone', async () => {
  const f = await fixture()
  const a = await f.proto('Anchor page', 'Anchor')
  const o = await f.proto('Other page', 'Other')
  for (const url of ['https://example.com/Anchorpage', 'https://example.com/Otherpage']) f.pages[url] = { ...base(), inlineStyles: 0, page: { ...base().page, h1: 3 } }
  await f.call(f.alex, 'POST', `/timbre/prototypes/${a.id}/check`)
  await f.call(f.alex, 'POST', `/timbre/prototypes/${o.id}/check`)
  await f.call(f.owner, 'POST', '/timbre/rules/custom', { name: 'One h1', template: 'one-h1', params: {}, severity: 'warning', product: 'Anchor' })
  const cards = (await (await f.call(f.sam, 'GET', '/timbre/prototypes')).json()).prototypes
  assert.equal(cards.find((c: any) => c.id === a.id).check.score, 95)
  assert.equal(cards.find((c: any) => c.id === o.id).check.score, 100)
})

test('the dry run counts what a rule would flag, by hand: three prototypes, one never checked, one not in scope', async () => {
  const f = await fixture()
  const a = await f.proto('Alpha', 'Anchor')
  const b = await f.proto('Beta', 'Anchor')
  await f.proto('Gamma', 'Anchor') // never checked
  const d = await f.proto('Delta', 'Other')
  f.pages['https://example.com/Alpha'] = { ...base(), inlineStyles: 4 }
  f.pages['https://example.com/Beta'] = { ...base(), inlineStyles: 0 }
  f.pages['https://example.com/Delta'] = { ...base(), inlineStyles: 9 }
  for (const p of [a, b, d]) await f.call(f.alex, 'POST', `/timbre/prototypes/${p.id}/check`)
  const run = async (product: string | null) => (await f.call(f.alex, 'POST', '/timbre/rules/dry-run', { template: 'max-inline-styles', params: { n: 2 }, severity: 'warning', product })).json()
  const all = await run(null)
  assert.deepEqual([all.inScope, all.checked, all.flagged], [4, 3, 2], 'Alpha (4) and Delta (9) are over 2')
  assert.deepEqual(all.prototypes.map((x: any) => x.title), ['Alpha', 'Delta'])
  assert.deepEqual(all.notChecked.map((x: any) => x.title), ['Gamma'])
  const anchor = await run('Anchor')
  assert.deepEqual([anchor.inScope, anchor.checked, anchor.flagged], [3, 2, 1])
  assert.equal(Number((await f.pg.query<any>('select count(*)::int n from core.timbre_rules')).rows[0].n), 0, 'a dry run saves nothing')
  const none = await (await f.call(f.alex, 'POST', '/timbre/rules/dry-run', { template: 'max-inline-styles', params: { n: 50 }, severity: 'warning', product: null })).json()
  assert.equal(none.flagged, 0)
  assert.equal((await f.call(f.alex, 'POST', '/timbre/rules/dry-run', { template: 'max-inline-styles', params: { n: -1 }, severity: 'warning', product: null })).status, 422)
})

test('rules cannot be set aside any more: the exception routes are gone, and the rules list carries no exceptions', async () => {
  const f = await fixture()
  const p = await f.proto('Renewal', null)
  assert.equal((await f.call(f.owner, 'POST', '/timbre/exceptions', { rule: 'page-language', prototypeId: p.id, reason: 'A prototype', expiresOn: inFuture(30) })).status, 404)
  assert.equal((await f.call(f.owner, 'DELETE', '/timbre/exceptions/00000000-0000-0000-0000-000000000000')).status, 404)
  assert.equal('exceptions' in (await (await f.call(f.sam, 'GET', '/timbre/rules')).json()), false)
  f.pages['https://example.com/Renewal'] = { ...base(), page: { ...base().page, lang: false } }
  const checked = await (await f.call(f.alex, 'POST', `/timbre/prototypes/${p.id}/check`)).json()
  assert.deepEqual([checked.errors, checked.score], [1, 85], 'a finding always counts')
})

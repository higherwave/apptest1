// Harmonic Current work, slice 1: uploading a static folder as a design and its versions, links (permanent and expiring, revocable), and the
// preview host that serves a version to whoever holds a link. The file store is the in-memory one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { BlobStore, MemoryStore, storeFor, type BlobClient } from './current-work-store.js'
import { createPreviewApp, servedPath } from './current-work-serve.js'
import { filePath, MAX_UPLOAD_BYTES } from './current-work.js'
import { scanForData } from './current-work-scan.js'
import type { Snapshot } from './timbre-rules.js'
import type { CheckService } from './timbre.js'
import { SlackError, type SlackClient } from './slack.js'
import { describe as describeNotice } from './inbox.js'
import { checkWords } from './current-work-slack.js'
import { runRetention } from './retention.js'
// @ts-expect-error plain ESM script
import { setWorkStorage } from '../db/set-work-storage.mjs'
import { purgeWorkFiles } from './current-work-manage.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const PREVIEW = 'previews.example.test'
const auth = { authorization: 'Bearer s3cret' }

function folder(files: Record<string, string | Uint8Array>, name?: string) {
  const form = new FormData()
  if (name !== undefined) form.append('name', name)
  for (const [path, body] of Object.entries(files)) form.append(`file:${path}`, new Blob([body as BlobPart]), path.split('/').pop())
  return form
}
const PAGE = { 'index.html': '<link rel="stylesheet" href="./css/app.css"><h1>Approval chain</h1>', 'css/app.css': 'h1{color:var(--at-ink)}', '.DS_Store': 'x' }

async function setup(env: Record<string, string> = { CURRENT_WORK_PREVIEW_URL: `https://${PREVIEW}` }, timbreCheck?: CheckService, slack?: SlackClient) {
  const { db } = await createDemoDatabase()
  const store = new MemoryStore()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...env, ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db, currentWorkStore: store, timbreCheck: timbreCheck ?? null, ...(slack ? { slack } : {}) })
  const owner = as()
  // Asking for an approval needs a check with no gaps (2026-12-18); the tests that are not about that give each version a clean one when it is asked for.
  const call = async (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => {
    if (method === 'POST' && /\/approvals\/(production|gallery)$/.test(path)) await db.query(`update core.work_versions set check_score = 100, check_errors = 0, check_warnings = 0, check_findings = '[]'::jsonb, checked_at = now() where checked_at is null`)
    return app.request(`/api/v1${path}`, {
      method,
      headers: body instanceof FormData || body === undefined ? auth : { ...auth, 'content-type': 'application/json' },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    })
  }
  const preview = createPreviewApp({ previewHost: PREVIEW, appOrigin: 'https://app.example.test', store, platformDb: () => db })
  const open = (url: string, init: RequestInit = {}) => preview.request(url, { ...init, headers: { host: new URL(url).host, ...(init.headers ?? {}) } })
  return { db, store, owner, alex: as('alex'), sam: as('sam'), call, open }
}

test('off until the deployment has a store and a preview address, and until Harmonic is on in the workspace', async () => {
  const off = await setup({})
  assert.equal((await off.call(off.owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)
  assert.equal((await off.call(off.owner, 'GET', '/current-work/designs')).status, 404)
  const { owner, call } = await setup()
  assert.equal((await call(owner, 'GET', '/current-work/designs')).status, 404, 'Harmonic is off')
  assert.equal((await call(owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)
  assert.equal((await call(owner, 'GET', '/current-work/designs')).status, 200)
})

test('an editor uploads a folder and a new version; a viewer can read but not upload; hidden files are left out; it is audited', async () => {
  const { db, store, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  assert.equal((await call(sam, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).status, 403)
  const created = await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))
  assert.equal(created.status, 201)
  const { design, skipped } = await created.json()
  assert.deepEqual(skipped, ['.DS_Store'])
  assert.equal(design.name, 'Approval chain')
  assert.deepEqual(design.versions.map((v: any) => [v.number, v.fileCount, v.files.map((f: any) => f.path)]), [[1, 2, ['css/app.css', 'index.html']]])
  assert.equal(store.size, 2)

  const again = await (await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder({ 'index.html': '<h1>Version 2</h1>' }))).json()
  assert.deepEqual(again.design.versions.map((v: any) => v.number), [2, 1])
  assert.equal((await call(sam, 'POST', `/current-work/designs/${design.id}/versions`, folder({ 'index.html': 'x' }))).status, 403)

  const list = (await (await call(sam, 'GET', '/current-work/designs')).json()).designs
  assert.deepEqual(list.map((d: any) => [d.name, d.versions]), [['Approval chain', 2]])
  assert.equal((await call(sam, 'GET', `/current-work/designs/${design.id}`)).status, 200)
  assert.equal((await call(sam, 'GET', '/current-work/designs/00000000-0000-4000-8000-000000000000')).status, 404)
  const audited = (await db.query(`select verb, after from core.audit_log where entity = 'core.work_designs' order by created_at`)).rows
  assert.deepEqual(audited.map((r: any) => [r.verb, r.after.version]), [['uploaded', 1], ['uploaded', 2]])
})

test('an upload is refused when it is not a built web page, leaves its folder, has no index.html, or is too large', async () => {
  const { store, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const refused = async (form: FormData, code: string) => {
    const r = await call(alex, 'POST', '/current-work/designs', form)
    assert.equal(r.status, 422)
    assert.equal((await r.json()).error.code, code)
  }
  await refused(folder({ 'index.html': 'x' }, ''), 'validation_failed')
  await refused(folder({ 'index.html': 'x', 'run.sh': 'rm -rf /' }, 'A'), 'invalid_upload')
  await refused(folder({ 'index.html': 'x', '../escape.html': 'x' }, 'A'), 'invalid_upload')
  await refused(folder({ 'page.html': 'x' }, 'A'), 'invalid_upload')
  await refused(folder({ 'index.html': new Uint8Array(MAX_UPLOAD_BYTES + 1) }, 'A'), 'too_large')
  assert.equal(store.size, 0, 'nothing was kept')
  assert.equal(filePath('a/b.css'), 'a/b.css')
  assert.equal(filePath('./a.css'), 'a.css')
  for (const bad of ['/a.css', 'a//b.css', 'a\\b.css', '../a.css', 'a/../b.css', '']) assert.equal(filePath(bad), null, bad)
  assert.equal(filePath('.git/config'), 'hidden')
})

test('a link opens its version on the preview host only: relative files resolve, every answer is sandboxed, and nothing else answers', async () => {
  const { owner, alex, sam, call, open, db } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const { design } = await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()
  const v1 = design.versions[0].id
  assert.equal((await call(sam, 'POST', `/current-work/versions/${v1}/links`, { kind: 'permanent' })).status, 403, 'a viewer cannot share')
  const viewerLink = await call(sam, 'POST', `/current-work/versions/${v1}/links`, { kind: 'expiring' })
  assert.equal(viewerLink.status, 201, 'a viewer can open')
  const link = await (await call(alex, 'POST', `/current-work/versions/${v1}/links`, { kind: 'permanent' })).json()
  assert.equal(link.expiresAt, null)
  assert.match(link.url, new RegExp(`^https://${PREVIEW}/p/[A-Za-z0-9_-]{43}/$`))
  const token = link.url.split('/')[4]
  assert.equal((await db.query('select count(*)::int as n from core.work_links where token_hash = $1', [token])).rows[0].n, 0, 'only a hash is kept')

  const page = await open(link.url)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /Approval chain/)
  const h = page.headers
  assert.equal(h.get('content-type'), 'text/html; charset=utf-8')
  assert.match(h.get('content-security-policy')!, /^sandbox allow-scripts;/)
  assert.doesNotMatch(h.get('content-security-policy')!, /allow-same-origin/)
  assert.match(h.get('content-security-policy')!, /connect-src 'none'/)
  assert.match(h.get('content-security-policy')!, /frame-ancestors https:\/\/app\.example\.test/)
  assert.equal(h.get('access-control-allow-origin'), '*')
  assert.equal(h.get('x-content-type-options'), 'nosniff')
  assert.equal(h.get('referrer-policy'), 'no-referrer')
  assert.equal((await open(`${link.url}css/app.css`)).headers.get('content-type'), 'text/css; charset=utf-8')

  const nothing = new Set<string>()
  for (const r of [
    await open(`${link.url}missing.html`),
    await open(`${link.url}../../`),
    await open(`${link.url}%2e%2e/%2e%2e/index.html`),
    await open(`${link.url}.DS_Store`),
    await open(`https://${PREVIEW}/p/${'A'.repeat(43)}/`),
    await open(`https://${PREVIEW}/`),
    await open(`https://${PREVIEW}/api/v1/health`),
    await open(link.url.replace(PREVIEW, 'app.example.test')),
    await open(link.url, { method: 'POST' }),
  ]) {
    assert.equal(r.status, 404)
    nothing.add(await r.text())
  }
  assert.equal(nothing.size, 1, 'one answer for everything that is not there')

  assert.equal((await call(sam, 'DELETE', `/current-work/links/${link.id}`)).status, 403)
  assert.equal((await call(alex, 'DELETE', `/current-work/links/${link.id}`)).status, 204)
  assert.equal((await open(link.url)).status, 404, 'revoked')
  assert.equal((await call(alex, 'DELETE', `/current-work/links/${link.id}`)).status, 404, 'already revoked')
  const detail = await (await call(sam, 'GET', `/current-work/designs/${design.id}`)).json()
  assert.deepEqual(detail.versions[0].links.map((l: any) => [l.kind, !!l.revokedAt]), [['permanent', true]], 'permanent links are listed, without their token')
  const verbs = (await db.query(`select verb from core.audit_log where entity = 'core.work_links' order by created_at`)).rows.map((r: any) => r.verb)
  assert.deepEqual(verbs, ['link_created', 'link_revoked'])
})

test('an expiring link stops working after its hour', async () => {
  const { owner, sam, alex, call, open, db } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const { design } = await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()
  const link = await (await call(sam, 'POST', `/current-work/versions/${design.versions[0].id}/links`, { kind: 'expiring' })).json()
  assert.ok(link.expiresAt)
  const page = await open(link.url)
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('cache-control'), 'private, no-store')
  await db.query(`update core.work_links set expires_at = now() - interval '1 second' where id = $1`, [link.id])
  assert.equal((await open(link.url)).status, 404)
})

test('a served path never leaves its version', () => {
  assert.equal(servedPath('/'), 'index.html')
  assert.equal(servedPath('/a/./b/'), 'a/b/index.html')
  for (const bad of ['/../x', '/%2e%2e/x', '/a%5cb', '/%00', '/.env', '/%E0%A4%A']) assert.equal(servedPath(bad), null, bad)
})

test('slice 2: a version is pinned to the design system version it was built on, carries a note, and the design says where the system stands', async () => {
  const { db, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const first = await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()
  assert.equal(first.design.versions[0].harmonicVersion, null, 'nothing released yet')
  assert.deepEqual(first.design.designSystem, { released: null, inReview: null, draftChanged: false })
  const ws = (await db.query('select workspace_id from core.work_designs where id = $1', [first.design.id])).rows[0].workspace_id
  await db.query(`insert into core.timbre_versions (workspace_id, number, base_core) values ($1, 1, 'core-1'), ($1, 2, 'core-1')`, [ws])

  const pinned = (form: FormData, extra: Record<string, string>) => {
    for (const [k, v] of Object.entries(extra)) form.append(k, v)
    return form
  }
  const latest = await (await call(alex, 'POST', `/current-work/designs/${first.design.id}/versions`, pinned(folder({ 'index.html': 'v2' }), { note: '  Tighter step cards  ' }))).json()
  assert.equal(latest.design.versions[0].harmonicVersion, 2, 'defaults to the latest release')
  assert.equal(latest.design.versions[0].note, 'Tighter step cards')
  const older = await (await call(alex, 'POST', `/current-work/designs/${first.design.id}/versions`, pinned(folder({ 'index.html': 'v3' }), { harmonic_version: '1' }))).json()
  assert.equal(older.design.versions[0].harmonicVersion, 1)
  assert.equal(older.design.versions[0].note, null)
  for (const bad of ['3', 'two', '0']) {
    const r = await call(alex, 'POST', `/current-work/designs/${first.design.id}/versions`, pinned(folder({ 'index.html': 'x' }), { harmonic_version: bad }))
    assert.equal(r.status, 422, bad)
    assert.equal((await r.json()).error.field, 'harmonic_version')
  }
  const tooLong = await call(alex, 'POST', `/current-work/designs/${first.design.id}/versions`, pinned(folder({ 'index.html': 'x' }), { note: 'x'.repeat(501) }))
  assert.equal(tooLong.status, 422)

  await db.query(`insert into core.timbre_overrides (workspace_id, item, value) values ($1, 'color.primary', '#0f62fe')`, [ws])
  const now = await (await call(alex, 'GET', `/current-work/designs/${first.design.id}`)).json()
  assert.deepEqual(now.designSystem, { released: 2, inReview: null, draftChanged: true })
})

test('slice 2: owners and editors download a version as a zip of its files; viewers cannot; it is audited', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const { design } = await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain!'))).json()
  const v1 = design.versions[0].id
  assert.equal((await call(sam, 'GET', `/current-work/versions/${v1}/download`)).status, 403)
  assert.equal((await call(alex, 'GET', '/current-work/versions/00000000-0000-4000-8000-000000000000/download')).status, 404)
  const r = await call(alex, 'GET', `/current-work/versions/${v1}/download`)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('content-type'), 'application/zip')
  assert.equal(r.headers.get('content-disposition'), 'attachment; filename="approval-chain-v1.zip"')
  assert.match(r.headers.get('content-security-policy')!, /^sandbox/)
  const bytes = new Uint8Array(await r.arrayBuffer())
  const view = new DataView(bytes.buffer)
  // Read the zip back through its central directory: names, sizes and contents match the upload.
  const endAt = bytes.length - 22
  assert.equal(view.getUint32(endAt, true), 0x06054b50)
  const count = view.getUint16(endAt + 10, true)
  let at = view.getUint32(endAt + 16, true)
  const got: Record<string, string> = {}
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50)
    const size = view.getUint32(at + 20, true)
    const nameLen = view.getUint16(at + 28, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen))
    const local = view.getUint32(at + 42, true)
    const localName = view.getUint16(local + 26, true)
    got[name] = new TextDecoder().decode(bytes.subarray(local + 30 + localName, local + 30 + localName + size))
    at += 46 + nameLen
  }
  assert.deepEqual(got, { 'css/app.css': PAGE['css/app.css'], 'index.html': PAGE['index.html'] })
  const audited = (await db.query(`select verb, after from core.audit_log where entity = 'core.work_designs' and verb = 'exported'`)).rows
  assert.deepEqual(audited.map((r: any) => r.after), [{ version: 1, files: 2 }])
})

test('slice 3: designs have an owner, a status and tags; the list filters and searches them and leaves set-aside designs out unless asked', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const up = async (name: string, note?: string) => {
    const form = folder({ 'index.html': name }, name)
    if (note) form.append('note', note)
    return (await (await call(alex, 'POST', '/current-work/designs', form)).json()).design
  }
  const a = await up('Approval chain', 'First pass from Claude Design')
  const b = await up('Onboarding checklist')
  const c = await (await call(owner, 'POST', '/current-work/designs', folder({ 'index.html': 'x' }, 'Pricing page'))).json()
  assert.equal(a.status, 'exploring')
  assert.equal(a.owner.name.length > 0, true, 'the uploader owns it')
  assert.deepEqual(a.tags, [])

  assert.equal((await call(sam, 'PATCH', `/current-work/designs/${a.id}`, { status: 'in_review' })).status, 403, 'a viewer cannot change it')
  const changed = await (await call(alex, 'PATCH', `/current-work/designs/${a.id}`, { status: 'in_review', tags: ['approvals', 'launch', 'approvals'], confirmChecks: true })).json()
  assert.equal(changed.status, 'in_review')
  assert.deepEqual(changed.tags, ['approvals', 'launch'], 'a tag repeated is kept once')
  assert.equal((await call(alex, 'PATCH', `/current-work/designs/${a.id}`, { status: 'final' })).status, 422)
  assert.equal((await call(alex, 'PATCH', `/current-work/designs/${a.id}`, { name: '' })).status, 422)
  await call(alex, 'PATCH', `/current-work/designs/${b.id}`, { status: 'set_aside' })
  // The owner takes over a design that someone else uploaded.
  const taken = await (await call(owner, 'PATCH', `/current-work/designs/${b.id}`, { takeOwnership: true })).json()
  assert.notEqual(taken.owner.id, a.owner.id)

  const list = async (q = '') => (await (await call(sam, 'GET', `/current-work/designs${q}`)).json())
  const names = async (q = '') => (await list(q)).designs.map((d: any) => d.name)
  assert.deepEqual(await names(), ['Pricing page', 'Approval chain'], 'set aside is left out of the working list')
  const all = await list('?status=all')
  assert.deepEqual(all.designs.map((d: any) => d.name).sort(), ['Approval chain', 'Onboarding checklist', 'Pricing page'])
  assert.equal(all.setAside, 1)
  assert.deepEqual(all.facets.statuses, ['exploring', 'in_review', 'set_aside'])
  assert.deepEqual(all.facets.tags, ['approvals', 'launch'])
  assert.equal(all.facets.owners.length, 2)
  assert.deepEqual(await names('?status=set_aside'), ['Onboarding checklist'])
  // In review and final are read from the versions, not from the stored status: a design is in review until a version is marked final.
  assert.deepEqual(await names('?status=in_review'), ['Pricing page', 'Approval chain'])
  assert.deepEqual(await names('?status=final'), [])
  assert.equal((await call(alex, 'POST', `/current-work/versions/${c.design.versions[0].id}/final`)).status, 200)
  assert.deepEqual(await names('?status=final'), ['Pricing page'])
  assert.deepEqual(await names('?status=in_review'), ['Approval chain'])
  assert.deepEqual(await names('?tag=launch'), ['Approval chain'])
  assert.deepEqual(await names('?q=claude%20design'), ['Approval chain'], 'a version note is searched')
  assert.deepEqual(await names('?q=LAUNCH'), ['Approval chain'], 'tags are searched')
  assert.deepEqual(await names('?q=pricing'), ['Pricing page'])
  assert.deepEqual(await names(`?owner=${a.owner.id}&status=all`), ['Approval chain'])
  assert.deepEqual(await names('?q=100%25'), [], 'a percent sign is a letter, not a wildcard')
  const row = (await list()).designs.find((d: any) => d.name === 'Approval chain')
  assert.deepEqual([row.versions, row.latestVersion, row.latestNote], [1, 1, 'First pass from Claude Design'])
  assert.ok(c.design.id)

  const audited = (await db.query(`select after from core.audit_log where entity = 'core.work_designs' and verb = 'changed' order by created_at`)).rows
  assert.deepEqual(audited.filter((r: any) => r.after.fields).map((r: any) => r.after.fields), [['status', 'tags'], ['status'], ['takeOwnership']])
})

test('the Blob store keeps files private, reads them back with their type, and removes a whole version page by page', async () => {
  const files = new Map<string, { body: Buffer; contentType: string }>()
  const calls: string[] = []
  const fake: BlobClient = {
    async put(pathname, body, o) { assert.equal(o.access, 'private'); assert.equal(o.addRandomSuffix, false); assert.equal(o.token, 'tok'); calls.push(`put ${pathname}`); files.set(pathname, { body, contentType: o.contentType }) },
    async get(pathname, o) {
      assert.equal(o.access, 'private')
      const f = files.get(pathname)
      return f ? { statusCode: 200, stream: new Blob([new Uint8Array(f.body)]).stream(), blob: { contentType: f.contentType } } : null
    },
    async list({ prefix, cursor, limit }) {
      const all = [...files.keys()].filter((k) => k.startsWith(prefix)).sort()
      const start = cursor ? Number(cursor) : 0
      const take = Math.min(limit, 2)
      return { blobs: all.slice(start, start + take).map((k) => ({ url: `https://blob.test/${k}`, pathname: k })), cursor: String(start + take), hasMore: start + take < all.length }
    },
    async del(urls) { calls.push(`del ${urls.length}`); for (const u of urls) files.delete(u.replace('https://blob.test/', '')) },
  }
  const store = new BlobStore('tok', fake)
  await store.put('ws/v1/index.html', new TextEncoder().encode('<h1>Hi</h1>'), 'text/html; charset=utf-8')
  for (const n of [1, 2, 3, 4]) await store.put(`ws/v1/css/${n}.css`, new Uint8Array([n]), 'text/css; charset=utf-8')
  await store.put('ws/v10/index.html', new Uint8Array([9]), 'text/html; charset=utf-8')
  const got = await store.get('ws/v1/index.html')
  assert.equal(new TextDecoder().decode(got!.body), '<h1>Hi</h1>')
  assert.equal(got!.contentType, 'text/html; charset=utf-8')
  assert.equal(await store.get('ws/v1/missing.css'), null)
  // The listing is paged two at a time here: all five files are found across three pages before any is deleted (deleting between pages
  // would shift the listing and skip some); the version whose id starts the same is left alone.
  await store.deletePrefix('ws/v1')
  assert.deepEqual([...files.keys()], ['ws/v10/index.html'])
  assert.deepEqual(calls.filter((c) => c.startsWith('del')), ['del 5'])
  // Without the store's token Current work stays off instead of failing on the first upload.
  assert.equal(storeFor({ CURRENT_WORK_STORE: 'blob' }), null)
  assert.ok(storeFor({ CURRENT_WORK_STORE: 'blob', BLOB_READ_WRITE_TOKEN: 'x' }) instanceof BlobStore)
})

test('the preview host role sf_preview can look up a link and read nothing else', async () => {
  const { db, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const { design } = await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()
  const link = await (await call(alex, 'POST', `/current-work/versions/${design.versions[0].id}/links`, { kind: 'permanent' })).json()
  const token = link.url.split('/')[4]
  const asPreview = async <T,>(run: () => Promise<T>): Promise<T> => {
    await db.query('begin')
    await db.query('set local role sf_preview')
    try {
      return await run()
    } finally {
      await db.query('rollback')
    }
  }
  const { versionForToken } = await import('./current-work-links.js')
  const found = await asPreview(() => versionForToken(db, token))
  assert.equal(found?.versionId, design.versions[0].id, 'it finds the version across workspaces, with no workspace set')
  const refused = async (sql: string) => {
    await assert.rejects(asPreview(() => db.query(sql)), /permission denied/, sql)
  }
  await refused('select created_by from core.work_links')
  await refused('select files from core.work_versions')
  await refused('select name from core.work_designs')
  await refused('select email from core.users')
  await refused(`update core.work_links set revoked_at = null`)
})

// ---- Slice 4: publish tokens, the data scan, the rendered check, and the confirmation before review ----

const snapshot = (missingAlt: string[]): Snapshot => ({
  page: { lang: true, title: true, main: true, h1: 1 }, texts: [], colors: [{ value: '#0f172a', uses: 5 }], fonts: [{ family: 'inter', uses: 6 }], inlineStyles: 0,
  images: { total: 1, missingAlt }, controls: [], headings: [1, 2], fakeControls: [], truncated: false,
})
const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

test('slice 4: a person makes their own publish token; it uploads as them, can do nothing else, and stops working when revoked or when they may no longer edit', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  assert.equal((await call(sam, 'POST', '/current-work/publish-tokens', {})).status, 403, 'a viewer cannot publish')
  const made = await call(alex, 'POST', '/current-work/publish-tokens', { label: 'Laptop' })
  assert.equal(made.status, 201)
  const { token, id, hint } = await made.json()
  assert.match(token, /^hcw_[A-Za-z0-9_-]{43}$/)
  assert.equal(hint, token.slice(-4))
  const listed = (await (await call(alex, 'GET', '/current-work/publish-tokens')).json()).tokens
  assert.deepEqual(listed.map((t: any) => [t.id, t.label, t.hint, 'token' in t]), [[id, 'Laptop', hint, false]], 'the token itself is never listed')
  assert.deepEqual((await (await call(owner, 'GET', '/current-work/publish-tokens')).json()).tokens, [], 'each person sees only their own')

  const up = await alex.request('/api/v1/current-work/designs', { method: 'POST', headers: bearer(token), body: folder(PAGE, 'From Claude Code') })
  assert.equal(up.status, 201)
  const design = (await up.json()).design
  const alexName = (await db.query(`select display_name from core.users where email = 'alex@demo.signalflow.example'`)).rows[0].display_name
  assert.equal(design.versions[0].uploadedBy, alexName, 'the version carries the person, not a robot')
  assert.equal((await alex.request(`/api/v1/current-work/designs/${design.id}`, { headers: bearer(token) })).status, 200)
  // Anything but uploading, reading designs and checking is refused: the ordinary sign-in does not know the token.
  for (const [method, path] of [['PATCH', `/current-work/designs/${design.id}`], ['POST', '/current-work/publish-tokens'], ['GET', '/projects'], ['POST', `/current-work/versions/${design.versions[0].id}/links`]]) {
    const r = await alex.request(`/api/v1${path}`, { method, headers: { ...bearer(token), 'content-type': 'application/json' }, body: method === 'GET' ? undefined : '{}' })
    assert.equal(r.status, 401, `${method} ${path}`)
  }
  const last = (await db.query('select last_used_at from core.work_publish_tokens where id = $1', [id])).rows[0]
  assert.ok(last.last_used_at, 'use is recorded')

  // A token whose person may only view is refused by the edit check, like their own session would be.
  const samId = (await db.query(`select id from core.users where email = 'sam@demo.signalflow.example'`)).rows[0].id
  const ws = (await db.query('select workspace_id from core.work_designs where id = $1', [design.id])).rows[0].workspace_id
  const { createHash } = await import('node:crypto')
  const samToken = 'hcw_' + 'x'.repeat(43)
  await db.query('insert into core.work_publish_tokens (workspace_id, user_id, token_hash, hint) values ($1, $2, $3, $4)', [ws, samId, createHash('sha256').update(samToken).digest('hex'), 'xxxx'])
  assert.equal((await sam.request('/api/v1/current-work/designs', { method: 'POST', headers: bearer(samToken), body: folder(PAGE, 'Nope') })).status, 403)

  assert.equal((await call(owner, 'DELETE', `/current-work/publish-tokens/${id}`)).status, 404, 'only its person revokes it')
  assert.equal((await call(alex, 'DELETE', `/current-work/publish-tokens/${id}`)).status, 204)
  assert.equal((await alex.request('/api/v1/current-work/designs', { method: 'POST', headers: bearer(token), body: folder(PAGE, 'After') })).status, 401)
  assert.equal((await alex.request('/api/v1/current-work/designs', { method: 'POST', headers: bearer('hcw_unknown'), body: folder(PAGE, 'After') })).status, 401)

  for (let i = 0; i < 5; i++) assert.equal((await call(alex, 'POST', '/current-work/publish-tokens', {})).status, 201)
  const sixth = await call(alex, 'POST', '/current-work/publish-tokens', {})
  assert.equal(sixth.status, 422)
  assert.equal((await sixth.json()).error.code, 'token_limit')

  const audited = (await db.query(`select verb, after from core.audit_log where entity = 'core.work_publish_tokens' order by created_at`)).rows
  assert.deepEqual(audited.slice(0, 2).map((r: any) => r.verb), ['token_created', 'token_revoked'])
  assert.ok(!JSON.stringify(audited).includes(token), 'the token is never in the audit log')
  const stored = JSON.stringify((await db.query('select * from core.work_publish_tokens')).rows)
  assert.ok(!stored.includes(token), 'only its hash is kept')
})

test('slice 4: every upload is scanned for personal data and secrets; it warns, never blocks, and keeps only the kind, file and count', async () => {
  const { db, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const page = {
    'index.html': '<p>Contact jordan.lee@acme-health.com or sample@example.com. Call (415) 867-5309 or 415-555-0123.</p>',
    'js/app.js': 'const max = 9007199254740991; const card = "4111111111111111"; const key = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345";',
    'css/app.css': '.a{color:red}',
  }
  const r = await call(alex, 'POST', '/current-work/designs', folder(page, 'Flags'))
  assert.equal(r.status, 201, 'never blocks')
  const v = (await r.json()).design.versions[0]
  assert.deepEqual(v.dataFlags, [
    { kind: 'email', path: 'index.html', count: 1 },
    { kind: 'phone', path: 'index.html', count: 1 },
    { kind: 'card-number', path: 'js/app.js', count: 1 },
    { kind: 'secret', path: 'js/app.js', count: 1 },
  ])
  const rows = JSON.stringify((await db.query('select * from core.work_versions')).rows) + JSON.stringify((await db.query('select * from core.audit_log')).rows)
  for (const found of ['jordan.lee', '867-5309', '4111111111111111', 'sk-ant-api03']) assert.ok(!rows.includes(found), `${found} is not kept`)
  const clean = await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Clean'))).json()
  assert.deepEqual(clean.design.versions[0].dataFlags, [])
  assert.deepEqual(scanForData([{ path: 'a.png', body: new TextEncoder().encode('x@acme.com'), type: 'image/png' }]), [], 'pictures are not read as text')
})

test('slice 4: a version is checked in the browser through a fresh expiring link and keeps the result; review asks for a confirmation while it has errors or was never checked', async () => {
  const seen: string[] = []
  let missing = ['img.hero']
  const service: CheckService = async (url) => (seen.push(url), { snapshot: snapshot(missing), image: { type: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) } })
  const { db, owner, alex, sam, call } = await setup(undefined, service)
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Checked'))).json()).design
  const versionId = design.versions[0].id
  assert.equal(design.versions[0].check, null)

  // Never checked: review needs a confirmation.
  const unchecked = await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { status: 'in_review' })
  assert.equal(unchecked.status, 409)
  const body = await unchecked.json()
  assert.equal(body.error.code, 'check_concern')
  assert.match(body.error.message, /not been checked/)

  assert.equal((await call(sam, 'POST', `/current-work/versions/${versionId}/check`)).status, 403, 'a viewer cannot run a check')
  const checked = await call(alex, 'POST', `/current-work/versions/${versionId}/check`)
  assert.equal(checked.status, 201)
  const result = await checked.json()
  assert.ok(result.errors > 0)
  assert.ok(result.findings.some((f: any) => f.severity === 'error'))
  assert.equal(seen.length, 1)
  assert.match(seen[0], new RegExp(`^https://${PREVIEW.replace(/\./g, '\\.')}/p/[A-Za-z0-9_-]{43}/$`), 'opened on the preview host through a link')
  const kept = (await (await call(sam, 'GET', `/current-work/designs/${design.id}`)).json()).versions[0].check
  assert.deepEqual([kept.score, kept.errors, kept.warnings], [result.score, result.errors, result.warnings])

  const withErrors = await (await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { status: 'in_review' })).json()
  assert.equal(withErrors.error.code, 'check_concern')
  assert.match(withErrors.error.message, /error/)
  const sent = await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { status: 'in_review', confirmChecks: true })
  assert.equal(sent.status, 200)
  assert.equal((await sent.json()).status, 'in_review')
  const changed = (await db.query(`select after from core.audit_log where entity = 'core.work_designs' and verb = 'changed'`)).rows
  assert.deepEqual(changed.map((r: any) => r.after.reviewedDespite.errors), [result.errors], 'the audit records that it went to review with errors')

  // A clean version goes to review without a question.
  missing = []
  const v2 = (await (await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))).json()).design.versions[0]
  const clean = await (await call(alex, 'POST', `/current-work/versions/${v2.id}/check`)).json()
  assert.equal(clean.errors, 0)
  await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { status: 'exploring' })
  assert.equal((await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { status: 'in_review' })).status, 200)
  const checkedAudit = (await db.query(`select after from core.audit_log where entity = 'core.work_designs' and verb = 'checked' order by created_at`)).rows
  assert.deepEqual(checkedAudit.map((r: any) => r.after.version), [1, 2])

  // Without the browser, checking says so.
  const off = await setup()
  await off.call(off.owner, 'PUT', '/timbre/preview', { enabled: true })
  const d = (await (await off.call(off.owner, 'POST', '/current-work/designs', folder(PAGE, 'No browser'))).json()).design
  assert.equal((await off.call(off.owner, 'POST', `/current-work/versions/${d.versions[0].id}/check`)).status, 503)
})

// ---- Slice 5: a design's Slack channel, a post per version, and notices for the design's owner ----

type Posted = { channel: string; text: string; threadTs?: string; blocks?: any; ts: string }
function recordingSlack(opts: { live?: boolean } = {}) {
  const posts: Posted[] = []
  const updates: { channel: string; ts: string; text: string }[] = []
  const state = { failNext: 0, n: 0 }
  const slack: SlackClient = {
    live: opts.live ?? true,
    async channelId(name) { return `C_${name}` },
    async findChannel(name) {
      if (name === 'no-such-channel') throw new SlackError('channel_not_found')
      return `C_${name}`
    },
    async post(channel, text, threadTs, blocks) {
      if (state.failNext > 0) { state.failNext--; throw new SlackError('ratelimited') }
      const ts = `1700000000.${String(++state.n).padStart(6, '0')}`
      posts.push({ channel, text, threadTs, blocks, ts })
      return { channel, ts }
    },
    async updateMessage(channel, ts, text) { updates.push({ channel, ts, text }) },
    async openView() {},
    async respond() {},
    async history() { return [] },
    async permalink(channel, ts) { return `https://example-workspace.slack.test/archives/${channel}/p${ts.replace('.', '')}` },
  }
  return { slack, posts, updates, state }
}

test('slice 5: the design channel gets a card per version, a re-check edits it in place, review replies in its thread, and a failed post never fails the action', async () => {
  const rec = recordingSlack()
  const service: CheckService = async () => ({ snapshot: snapshot([]), image: { type: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) } })
  const { db, owner, alex, sam, call } = await setup({ CURRENT_WORK_PREVIEW_URL: `https://${PREVIEW}`, BETTER_AUTH_URL: 'https://app.example.test' }, service, rec.slack)
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const form = folder(PAGE, 'Approval chain <b>')
  form.append('note', 'First pass <!channel>')
  const design = (await (await call(alex, 'POST', '/current-work/designs', form)).json()).design
  assert.deepEqual(design.slack, { channel: null, connected: true })
  assert.equal(rec.posts.length, 0, 'no channel, no posts')

  // Only owners and editors set it; a name Slack cannot see is refused; setting it posts the latest version.
  assert.equal((await call(sam, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: 'design-reviews' })).status, 403)
  const missing = await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: '#no-such-channel' })
  assert.equal(missing.status, 422)
  assert.equal((await missing.json()).error.code, 'channel_not_found')
  assert.equal((await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: 'not a channel!' })).status, 422)
  const set = await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: '#Design-Reviews' })
  assert.equal(set.status, 200)
  const withChannel = await set.json()
  assert.deepEqual(withChannel.slack, { channel: 'design-reviews', connected: true })
  assert.equal(rec.posts.length, 1)
  const card = rec.posts[0]
  assert.equal(card.channel, 'C_design-reviews')
  assert.equal(card.threadTs, undefined)
  assert.match(card.text, /Approval chain &lt;b&gt;, version 1: Not checked yet · published by /, 'user text is escaped')
  assert.ok(!card.text.includes('<!channel>'))
  assert.equal(card.blocks[1].elements[0].url, `https://app.example.test/timbre/work/${design.id}?v=1`, 'the button opens the app, never a preview link')
  assert.ok(!JSON.stringify(card.blocks).includes(PREVIEW))
  assert.equal(withChannel.versions[0].slackThread, `https://example-workspace.slack.test/archives/C_design-reviews/p1700000000000001`)
  // Saving the same channel again posts nothing new.
  await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: 'design-reviews' })
  assert.equal(rec.posts.length, 1)

  // A re-check edits the card in place.
  await call(alex, 'POST', `/current-work/versions/${design.versions[0].id}/check`)
  assert.equal(rec.posts.length, 1)
  assert.equal(rec.updates.length, 1)
  assert.equal(rec.updates[0].ts, card.ts)
  assert.match(rec.updates[0].text, /Check score \d+/)

  // A new version is a new card; a failed post does not fail the upload and is tried again by the next re-check.
  rec.state.failNext = 1
  const up = await call(owner, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))
  assert.equal(up.status, 201)
  const v2 = (await up.json()).design.versions[0]
  assert.equal(v2.slackThread, null)
  assert.equal((await db.query(`select status from core.work_slack_posts where version_id = $1`, [v2.id])).rows[0].status, 'failed')
  await call(alex, 'POST', `/current-work/versions/${v2.id}/check`)
  assert.equal(rec.posts.length, 2)
  assert.match(rec.posts[1].text, /version 2: Check score/)

  // To review: one reply in the latest version's thread, once per version.
  assert.equal((await call(owner, 'PATCH', `/current-work/designs/${design.id}`, { status: 'in_review' })).status, 200)
  assert.equal(rec.posts.length, 3)
  assert.equal(rec.posts[2].threadTs, rec.posts[1].ts)
  assert.match(rec.posts[2].text, /Version 2 is in review/)
  await call(owner, 'PATCH', `/current-work/designs/${design.id}`, { status: 'exploring' })
  await call(owner, 'PATCH', `/current-work/designs/${design.id}`, { status: 'in_review' })
  assert.equal(rec.posts.length, 3, 'the same version goes to review once in Slack')

  // Removing the channel stops new posts.
  await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: null })
  await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))
  await call(owner, 'PATCH', `/current-work/designs/${design.id}`, { status: 'exploring' })
  await call(owner, 'PATCH', `/current-work/designs/${design.id}`, { status: 'in_review', confirmChecks: true })
  assert.equal(rec.posts.length, 3, 'no channel: no card and no reply')
  const audit = (await db.query(`select after from core.audit_log where entity = 'core.work_designs' and verb = 'changed' and after ? 'slackChannel' order by created_at`)).rows
  assert.deepEqual(audit.map((r: any) => r.after.slackChannel), ['design-reviews', 'design-reviews', null])
})

test('slice 5: without a Slack connection a channel can still be set; nothing is posted and the page says Slack is not connected', async () => {
  const rec = recordingSlack({ live: false })
  const { owner, alex, call } = await setup(undefined, undefined, rec.slack)
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Offline'))).json()).design
  const set = await (await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: 'design-reviews', status: 'in_review', confirmChecks: true })).json()
  assert.deepEqual(set.slack, { channel: 'design-reviews', connected: false })
  assert.equal(rec.posts.length, 0)
})

test('slice 5: the owner hears, in the bell and the weekly page, when someone else publishes a version or changes the status; not for their own changes', async () => {
  const { db, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design
  await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))
  await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { status: 'set_aside' })
  const told = async () => (await db.query(`select n.kind, n.payload, n.status, u.email from core.notifications n join core.users u on u.id = n.recipient_id where n.kind like 'work.%' order by n.created_at`)).rows
  assert.deepEqual(await told(), [], 'the owner is not told about their own changes')

  await call(owner, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))
  await call(owner, 'PATCH', `/current-work/designs/${design.id}`, { status: 'exploring' })
  const rows = await told()
  assert.deepEqual(rows.map((r: any) => [r.kind, r.status, r.email.split('@')[0]]), [['work.version_added', 'digest', 'alex'], ['work.status_changed', 'digest', 'alex']])
  assert.deepEqual(describeNotice('work.version_added', rows[0].payload, null), { title: 'Approval chain: version 3 published', detail: `By ${rows[0].payload.by}`, path: `/timbre/work/${design.id}?v=3` })
  assert.equal(describeNotice('work.status_changed', rows[1].payload, null).title, 'Approval chain: moved to In review')

  const bell = await (await call(alex, 'GET', '/notifications')).json()
  assert.ok(JSON.stringify(bell).includes('Approval chain: version 3 published'), 'in the bell')
  const week = await (await call(alex, 'GET', '/notifications/weekly')).json()
  const section = week.sections.find((s: any) => s.key === 'work')
  assert.equal(section?.title, 'Your designs')
  assert.equal(section?.items.length, 2)
})

test('slice 5: the check in words', () => {
  assert.equal(checkWords({ checked: false, score: null, errors: null, warnings: null }), 'Not checked yet')
  assert.equal(checkWords({ checked: true, score: 100, errors: 0, warnings: 0 }), 'Check score 100, no errors')
  assert.equal(checkWords({ checked: true, score: 79, errors: 1, warnings: 2 }), 'Check score 79, 1 error and 2 warnings')
})

// ---- Slice 6: final versions, a requirement's design chosen in the Design step, and Monitoring that follows the newest final ----

const requirementOf = async (db: any, key = 'R3') =>
  (await db.query(
    `select s.id, sp.project_id from delivery.stories s join delivery.specs sp on sp.id = s.spec_id
      where s.kind = 'requirement' and sp.status = 'published' and s.key = $1 order by sp.published_at desc limit 1`,
    [key],
  )).rows[0] as { id: string; project_id: string }

test('slice 6: owners and editors flag a version final and clear it; the owner is told; the design joins Monitoring once; the Slack thread gets a reply', async () => {
  const rec = recordingSlack()
  const { db, owner, alex, sam, call } = await setup({ CURRENT_WORK_PREVIEW_URL: `https://${PREVIEW}`, BETTER_AUTH_URL: 'https://app.example.test' }, undefined, rec.slack)
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design
  await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: 'design-reviews' })
  const v1 = design.versions[0]
  assert.equal((await call(sam, 'POST', `/current-work/versions/${v1.id}/final`)).status, 403, 'a viewer cannot')
  const marked = await call(owner, 'POST', `/current-work/versions/${v1.id}/final`)
  assert.equal(marked.status, 200)
  const after = await marked.json()
  assert.ok(after.versions[0].final.at)
  assert.equal(typeof after.versions[0].final.by, 'string')
  assert.equal((await call(owner, 'POST', `/current-work/versions/${v1.id}/final`)).status, 200, 'flagging again changes nothing')

  // Slack: one reply in the version's thread, however often it is flagged.
  const replies = rec.posts.filter((p) => p.threadTs === rec.posts[0].ts)
  assert.equal(replies.length, 1)
  assert.match(replies[0].text, /Version 1 was marked final by /)

  // The owner (alex) is told; the list shows the final version.
  const told = (await db.query(`select kind, payload from core.notifications where kind = 'work.marked_final'`)).rows
  assert.equal(told.length, 1)
  assert.equal(describeNotice('work.marked_final', told[0].payload, null).title, 'Approval chain: version 1 marked final')
  const list = await (await call(alex, 'GET', '/current-work/designs')).json()
  assert.equal(list.designs.find((d: any) => d.id === design.id).finalVersion, 1)

  // Monitoring: one page that follows the design, added once.
  const v2 = (await (await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))).json()).design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v2.id}/final`)
  const pages = (await (await call(alex, 'GET', '/timbre/monitor/pages')).json()).pages.filter((p: any) => p.workDesignId === design.id)
  assert.equal(pages.length, 1)
  assert.deepEqual([pages[0].name, pages[0].url, pages[0].width], ['Approval chain', `/timbre/work/${design.id}`, 1280])

  // Clearing works while no requirement uses it; audited both ways.
  assert.equal((await call(alex, 'DELETE', `/current-work/versions/${v2.id}/final`)).status, 200)
  const verbs = (await db.query(`select verb from core.audit_log where entity = 'core.work_designs' and verb like '%final' order by created_at`)).rows.map((r: any) => r.verb)
  assert.deepEqual(verbs, ['marked_final', 'marked_final', 'unmarked_final'])
})

test('slice 6: the Design step chooses a requirement’s design from final versions; it stays until someone chooses the newer one; a version in use cannot be unflagged', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const req = await requirementOf(db)
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design
  const v1 = design.versions[0]

  const notFinal = await call(alex, 'PUT', `/stories/${req.id}/design/work`, { versionId: v1.id })
  assert.equal(notFinal.status, 422)
  assert.equal((await notFinal.json()).error.code, 'not_final')
  await call(alex, 'POST', `/current-work/versions/${v1.id}/final`)
  const finals = await (await call(sam, 'GET', '/current-work/finals')).json()
  assert.deepEqual(finals.designs.map((d: any) => [d.name, d.versions.map((v: any) => v.number)]), [['Approval chain', [1]]])

  assert.equal((await call(sam, 'PUT', `/stories/${req.id}/design/work`, { versionId: v1.id })).status, 403, 'a viewer cannot choose')
  const chosen = await call(alex, 'PUT', `/stories/${req.id}/design/work`, { versionId: v1.id })
  assert.equal(chosen.status, 200)
  const item = await chosen.json()
  assert.deepEqual([item.work.name, item.work.number, item.work.newerFinal], ['Approval chain', 1, null])

  // The design's page names the requirement; the version cannot be unflagged while it is used.
  const page = await (await call(alex, 'GET', `/current-work/designs/${design.id}`)).json()
  assert.deepEqual(page.versions[0].requirements.map((r: any) => [r.key, r.projectId]), [['R3', req.project_id]])
  const refused = await call(alex, 'DELETE', `/current-work/versions/${v1.id}/final`)
  assert.equal(refused.status, 409)
  assert.equal((await refused.json()).error.code, 'final_in_use')

  // A newer final is offered, never applied on its own.
  const v2 = (await (await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))).json()).design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v2.id}/final`)
  const table = await (await call(alex, 'GET', `/projects/${req.project_id}/design`)).json()
  const row = table.items.find((i: any) => i.storyId === req.id)
  assert.deepEqual([row.work.number, row.work.newerFinal.number], [1, 2])
  const moved = await (await call(alex, 'PUT', `/stories/${req.id}/design/work`, { versionId: v2.id })).json()
  assert.deepEqual([moved.work.number, moved.work.newerFinal], [2, null])
  assert.equal((await call(alex, 'DELETE', `/current-work/versions/${v1.id}/final`)).status, 200, 'free once nothing uses it')

  // Cleared; audited on the row.
  assert.equal((await (await call(alex, 'PUT', `/stories/${req.id}/design/work`, { versionId: null })).json()).work, null)
  const verbs = (await db.query(`select verb from core.audit_log where entity = 'delivery.design_items' and entity_id = $1 order by created_at`, [req.id])).rows.map((r: any) => r.verb)
  assert.deepEqual(verbs, ['design_chosen', 'design_chosen', 'design_cleared'])
})

test('slice 6: Monitoring checks a design at its newest final version through a fresh link, and says so when there is none', async () => {
  const seen: string[] = []
  const service: CheckService = async (url) => (seen.push(url), { snapshot: snapshot([]), image: { type: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) } })
  const { owner, alex, call } = await setup(undefined, service)
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design
  await call(alex, 'POST', `/current-work/versions/${design.versions[0].id}/final`)
  const page = (await (await call(alex, 'GET', '/timbre/monitor/pages')).json()).pages.find((p: any) => p.workDesignId === design.id)
  const checked = await call(alex, 'POST', `/timbre/monitor/pages/${page.id}/check`)
  assert.equal(checked.status, 201)
  assert.equal((await checked.json()).score, 100)
  assert.match(seen[0], new RegExp(`^https://${PREVIEW.replace(/\./g, '\\.')}/p/[A-Za-z0-9_-]{43}/$`), 'opened on the preview host through a link')
  await call(alex, 'DELETE', `/current-work/versions/${design.versions[0].id}/final`)
  const none = await call(alex, 'POST', `/timbre/monitor/pages/${page.id}/check`)
  assert.equal(none.status, 422)
  assert.match((await none.json()).error.message, /no final version/)
})

// ---- Slice 7: production and gallery approval of a final version, and a gallery entry that points at a version ----

const idOf = async (db: any, who: string) => (await db.query(`select id from core.users where email = $1`, [`${who}@demo.signalflow.example`])).rows[0].id as string

test('slice 7: only a final version is asked for; nobody-to-approve is refused; the asker does not answer while someone else can; a final version in review stays final', async () => {
  const rec = recordingSlack()
  const { db, owner, alex, sam, call } = await setup({ CURRENT_WORK_PREVIEW_URL: `https://${PREVIEW}`, BETTER_AUTH_URL: 'https://app.example.test' }, undefined, rec.slack)
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design
  await call(alex, 'PATCH', `/current-work/designs/${design.id}`, { slackChannel: 'design-reviews' })
  const v1 = design.versions[0]
  const ask = (who: any, kind = 'production', id = v1.id) => call(who, 'POST', `/current-work/versions/${id}/approvals/${kind}`)

  const early = await ask(alex)
  assert.equal(early.status, 422)
  assert.equal((await early.json()).error.code, 'not_final')
  await call(alex, 'POST', `/current-work/versions/${v1.id}/final`)
  const nobody = await ask(alex)
  assert.equal(nobody.status, 422)
  assert.equal((await nobody.json()).error.code, 'reviewers_missing')

  // Alex and Sam approve production; Alex (an editor) asks, and may not answer their own request while Sam can.
  const [alexId, samId] = [await idOf(db, 'alex'), await idOf(db, 'sam')]
  const set = await call(owner, 'PUT', '/approval-workflows/work_production/stages/product/reviewers', { teamId: null, approvers: [alexId, samId], backups: [] })
  assert.equal(set.status, 200)
  assert.equal((await ask(sam)).status, 403, 'a viewer cannot ask, even when chosen to answer')
  const asked = await ask(alex)
  assert.equal(asked.status, 201)
  assert.equal((await ask(alex)).status, 409, 'already waiting')
  const page = await (await call(alex, 'GET', `/current-work/designs/${design.id}`)).json()
  const prod = page.versions[0].approvals.production
  assert.deepEqual([prod.status, prod.state, prod.approvers, prod.canAnswer], ['open', 'open', ['Sam Patel'], false])
  assert.equal((await call(alex, 'POST', `/current-work/versions/${v1.id}/approvals/production/answers`, { outcome: 'approve' })).status, 409, 'own request')
  assert.equal(page.versions[0].approvals.gallery, null)

  // It stays final while it waits; Slack hears it was sent.
  const stay = await call(alex, 'DELETE', `/current-work/versions/${v1.id}/final`)
  assert.equal(stay.status, 409)
  assert.equal((await stay.json()).error.code, 'final_in_review')
  assert.ok(rec.posts.some((p) => /sent for production approval/.test(p.text)))

  // The approver must give a reason to ask for changes; approving closes it.
  assert.equal((await call(owner, 'POST', `/current-work/versions/${v1.id}/approvals/production/answers`, { outcome: 'approve' })).status, 403, 'not chosen to answer')
  const noReason = await call(sam, 'POST', `/current-work/versions/${v1.id}/approvals/production/answers`, { outcome: 'request_changes' })
  assert.equal(noReason.status, 422)
  const approved = await call(sam, 'POST', `/current-work/versions/${v1.id}/approvals/production/answers`, { outcome: 'approve' })
  assert.equal(approved.status, 200)
  const done = (await approved.json()).versions[0].approvals.production
  assert.deepEqual([done.status, done.state], ['approved', 'approved'])
  assert.equal((await ask(alex)).status, 409, 'already approved')
  const hold = await call(alex, 'DELETE', `/current-work/versions/${v1.id}/final`)
  assert.equal((await hold.json()).error.code, 'final_approved')
  assert.ok(rec.posts.some((p) => /was approved for production approval/.test(p.text)))
})

test('slice 7: a gallery approval adds the design to the gallery at that version, a later one moves it, and a withdrawn request leaves nothing behind', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design
  const v1 = design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v1.id}/final`)
  const samId = await idOf(db, 'sam')
  assert.equal((await call(owner, 'PUT', '/approval-workflows/work_gallery/stages/design_leadership/reviewers', { teamId: null, approvers: [samId], backups: [] })).status, 200)
  const entries = async () => (await db.query(`select id, title, url, work_version_id from core.timbre_prototypes where title = 'Approval chain'`)).rows

  // Asked, then withdrawn: nothing in the gallery.
  assert.equal((await call(alex, 'POST', `/current-work/versions/${v1.id}/approvals/gallery`)).status, 201)
  assert.equal((await call(alex, 'POST', `/current-work/versions/${v1.id}/approvals/gallery/withdraw`)).status, 200)
  assert.equal((await entries()).length, 0)

  // Asked again and approved: one entry pointing at version 1, with no address of its own.
  await call(alex, 'POST', `/current-work/versions/${v1.id}/approvals/gallery`)
  const ok = await call(sam, 'POST', `/current-work/versions/${v1.id}/approvals/gallery/answers`, { outcome: 'approve' })
  assert.equal(ok.status, 200)
  const first = await entries()
  assert.deepEqual([first.length, first[0].url, first[0].work_version_id], [1, null, v1.id])
  const shown = await (await call(alex, 'GET', `/timbre/prototypes/${first[0].id}`)).json()
  assert.deepEqual([shown.url, shown.work.designName, shown.work.number], [null, 'Approval chain', 1])
  assert.equal((await call(alex, 'PATCH', `/timbre/prototypes/${first[0].id}`, { url: 'https://example.test/x' })).status, 409, 'no address to change')

  // A newer final approved for the gallery moves the same entry; it is audited.
  const v2 = (await (await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))).json()).design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v2.id}/final`)
  await call(alex, 'POST', `/current-work/versions/${v2.id}/approvals/gallery`)
  await call(sam, 'POST', `/current-work/versions/${v2.id}/approvals/gallery/answers`, { outcome: 'approve' })
  const moved = await entries()
  assert.deepEqual([moved.length, moved[0].id === first[0].id, moved[0].work_version_id], [1, true, v2.id])
  const verbs = (await db.query(`select verb from core.audit_log where entity = 'core.timbre_prototypes' and entity_id = $1 order by created_at`, [first[0].id])).rows.map((r: any) => r.verb)
  assert.deepEqual(verbs, ['added', 'moved'])
  const page = await (await call(alex, 'GET', `/current-work/designs/${design.id}`)).json()
  assert.deepEqual(page.versions.map((v: any) => [v.number, v.galleryEntry === first[0].id]), [[2, true], [1, false]])

  // Asking for a newer version replaces an older open request of the same kind.
  const v3 = (await (await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))).json()).design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v3.id}/final`)
  const v4 = (await (await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, folder(PAGE))).json()).design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v4.id}/final`)
  assert.equal((await call(alex, 'POST', `/current-work/versions/${v3.id}/approvals/gallery`)).status, 201)
  assert.equal((await call(alex, 'POST', `/current-work/versions/${v4.id}/approvals/gallery`)).status, 201)
  const latest = (await (await call(alex, 'GET', `/current-work/designs/${design.id}`)).json()).versions
  assert.deepEqual(latest.map((v: any) => [v.number, v.approvals.gallery?.status ?? null]), [[4, 'open'], [3, 'withdrawn'], [2, 'approved'], [1, 'approved']])
  const place = await (await call(alex, 'GET', `/current-work/versions/${v4.id}`)).json()
  assert.deepEqual(place, { designId: design.id, number: 4 })

  // The log tells the decisions and the withdrawal too, each naming the design.
  const told = (await (await call(owner, 'GET', '/current-work/audit?action=approvals')).json()).entries.map((e: any) => `${e.what} ${e.subject}`)
  for (const want of ['approved Approval chain', 'withdrew the request for Approval chain', 'sent for approval version 1 of Approval chain']) assert.ok(told.includes(want), `${want}: ${told.join(' | ')}`)
})

// ---- Slice 8: storage allowance, deleting a design (owners, through the Trash) and the log ----

test('slice 8: uploads stop at the workspace allowance; an owner can raise it; usage is shown', async () => {
  const { db, owner, alex, call } = await setup({ CURRENT_WORK_PREVIEW_URL: `https://${PREVIEW}`, CURRENT_WORK_STORAGE_MB: '0' })
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const full = await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))
  assert.equal(full.status, 409)
  const body = await full.json()
  assert.equal(body.error.code, 'storage_full')
  assert.match(body.error.message, /storage is full/)
  assert.deepEqual(await (await call(alex, 'GET', '/current-work/storage')).json(), { usedBytes: 0, limitBytes: 0 })

  // The workspace's own allowance beats the deployment's default.
  const slug = (await db.query('select slug from core.workspaces limit 1')).rows[0].slug
  await setWorkStorage(db, { slug, mb: '5' })
  assert.equal((await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).status, 201)
  const now = await (await call(alex, 'GET', '/current-work/storage')).json()
  assert.equal(now.limitBytes, 5 * 1024 * 1024)
  assert.ok(now.usedBytes > 0)
  const verbs = (await db.query(`select verb from core.audit_log where verb = 'quota_changed'`)).rows
  assert.equal(verbs.length, 1)
  await setWorkStorage(db, { slug, mb: 'default' })
  assert.equal((await (await call(alex, 'GET', '/current-work/storage')).json()).limitBytes, 0)
})

test('slice 8: only an owner deletes a design, never while a version is protected; it waits in the Trash with its files, comes back whole, and its files go when it is removed for good', async () => {
  const { store, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design
  const v1 = design.versions[0]
  assert.equal((await call(alex, 'DELETE', `/current-work/designs/${design.id}`)).status, 403, 'an editor cannot delete')

  // Protected while final; then free.
  await call(alex, 'POST', `/current-work/versions/${v1.id}/final`)
  const refused = await call(owner, 'DELETE', `/current-work/designs/${design.id}`)
  assert.equal(refused.status, 409)
  const why = (await refused.json()).error
  assert.equal(why.code, 'design_protected')
  assert.match(why.message, /version 1 is protected \(it is final\)/)
  await call(alex, 'DELETE', `/current-work/versions/${v1.id}/final`)

  const files = store.size
  assert.ok(files > 0)
  assert.equal((await call(owner, 'DELETE', `/current-work/designs/${design.id}`)).status, 204)
  assert.equal((await call(owner, 'GET', `/current-work/designs/${design.id}`)).status, 404)
  assert.equal(store.size, files, 'the files wait with the Trash entry')
  assert.equal((await (await call(owner, 'GET', '/current-work/storage')).json()).usedBytes, 0, 'the Trash is not counted')
  const trash = (await (await call(owner, 'GET', '/trash')).json()).data.find((t: any) => t.kind === 'design')
  assert.deepEqual([trash.name, trash.summary.versions], ['Approval chain', 1])

  // Restore puts the design back with its version and files.
  assert.equal((await call(owner, 'POST', `/trash/${trash.id}/restore`)).status, 200)
  const back = await (await call(owner, 'GET', `/current-work/designs/${design.id}`)).json()
  assert.deepEqual(back.versions.map((v: any) => v.number), [1])

  // Deleted again and removed for good: the files go.
  await call(owner, 'DELETE', `/current-work/designs/${design.id}`)
  const again = (await (await call(owner, 'GET', '/trash')).json()).data.find((t: any) => t.kind === 'design')
  assert.equal((await call(owner, 'DELETE', `/trash/${again.id}`)).status, 204)
  assert.equal(store.size, 0)

  // The log tells it, to owners only.
  assert.equal((await call(alex, 'GET', '/current-work/audit')).status, 403)
  const log = (await (await call(owner, 'GET', '/current-work/audit')).json()).entries
  const lines = log.map((e: any) => `${e.what} ${e.subject ?? ''}`.trim())
  for (const want of ['deleted the design Approval chain', 'restored the design Approval chain', 'removed for good the design Approval chain']) assert.ok(lines.includes(want), want)
  assert.ok(lines.some((l: string) => l.startsWith('uploaded version 1 of')))
  assert.ok(lines.some((l: string) => l.startsWith('marked as final version 1 of')))

  // Narrowed by kind of action, person, design name and time; each answer still names who appears anywhere in the log.
  const read = async (query: string) => (await call(owner, 'GET', `/current-work/audit?${query}`)).json()
  const all = await read('')
  assert.equal(all.more, false)
  assert.deepEqual([...new Set((await read('action=deletions')).entries.map((e: any) => e.what))].sort(), ['deleted the design', 'removed for good the design', 'restored the design'])
  assert.ok((await read('action=final')).entries.every((e: any) => e.what.includes('final')))
  assert.equal((await read('q=approval%20CHAIN')).entries.length, all.entries.filter((e: any) => e.subject === 'Approval chain').length)
  assert.equal((await read('q=nothing%20like%20it')).entries.length, 0)
  const someone = all.people.find((p: any) => p.id !== 'system')
  const theirs = await read(`person=${someone.id}`)
  assert.ok(theirs.entries.length && theirs.entries.every((e: any) => e.by === someone.name))
  assert.deepEqual(theirs.people, all.people)
  assert.equal((await read('from=2100-01-01T00:00:00Z')).entries.length, 0)
  assert.equal((await read('to=2100-01-01T00:00:00Z')).entries.length, all.entries.length)
  assert.equal((await call(owner, 'GET', '/current-work/audit?from=soon')).status, 422)
  assert.equal((await call(owner, 'GET', '/current-work/audit?action=everything')).status, 422)
})

test('slice 8: the daily cleanup removes a design\'s files after its 90 days in the Trash', async () => {
  const { db, store, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design
  await call(owner, 'DELETE', `/current-work/designs/${design.id}`)
  await db.query(`update core.trash set purge_at = now() - interval '1 day'`)
  const gone: string[] = []
  const result = await runRetention(db, new Date(), async (workspaceId, ids) => { gone.push(...ids); await purgeWorkFiles(store, workspaceId, ids) })
  assert.equal(result.trashRemoved, 1)
  assert.deepEqual(gone, [design.versions[0].id])
  assert.equal(store.size, 0)
})

// ---- Slice 9a: the page's source is kept with a version, apart from the built files, and never served ----

function withSource(files: Record<string, string>, source: Record<string, string>, name = 'Approval chain') {
  const form = folder(files, name)
  for (const [path, body] of Object.entries(source)) form.append(`source:${path}`, new Blob([body]), path.split('/').pop())
  return form
}
const SOURCE = { 'src/main.tsx': 'export const Page = () => <h1>Approval chain</h1>', 'src/page.scss': 'h1 { color: red }', 'package.json': '{"name":"page"}' }

test('slice 9a: source uploaded with a version is listed, counted, zipped for editors, and never reachable through a link', async () => {
  const { db, store, owner, alex, sam, call, open } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const made = await call(alex, 'POST', '/current-work/designs', withSource(PAGE, { ...SOURCE, '.env': 'SECRET=1', 'node_modules/x/index.js': 'x' }))
  assert.equal(made.status, 201)
  const body = await made.json()
  const v = body.design.versions[0]
  assert.deepEqual(body.skipped.sort(), ['.DS_Store', 'source/.env', 'source/node_modules/x/index.js'].sort())
  assert.deepEqual([v.source.fileCount, v.source.files.map((f: any) => f.path)], [3, ['package.json', 'src/main.tsx', 'src/page.scss']])
  const bytes = Object.values(SOURCE).reduce((n, s) => n + Buffer.byteLength(s), 0)
  assert.equal(v.source.totalBytes, bytes)

  // Counted in the allowance, but not in the built files' own size.
  const used = (await (await call(alex, 'GET', '/current-work/storage')).json()).usedBytes
  assert.equal(used, v.totalBytes + bytes)

  // The editor's download holds the source in its own folder; a viewer cannot download.
  const zip = await call(alex, 'GET', `/current-work/versions/${v.id}/download`)
  assert.equal(zip.status, 200)
  const names = Buffer.from(await zip.arrayBuffer()).toString('latin1')
  assert.ok(names.includes('source/src/main.tsx') && names.includes('index.html'))
  assert.equal((await call(sam, 'GET', `/current-work/versions/${v.id}/download`)).status, 403)

  // A link opens the built page only: the source is under its own prefix and no path reaches it.
  const link = await (await call(alex, 'POST', `/current-work/versions/${v.id}/links`, { kind: 'expiring' })).json()
  const base = new URL(link.url)
  assert.equal((await open(link.url)).status, 200)
  for (const p of ['src/main.tsx', 'source/src/main.tsx', 'package.json']) assert.equal((await open(`${base.origin}${base.pathname}${p}`)).status, 404, p)

  // Removed with the design's files for good.
  const { purgeWorkFiles } = await import('./current-work-manage.js')
  await purgeWorkFiles(store, (await db.query('select workspace_id from core.work_versions where id = $1', [v.id])).rows[0].workspace_id, [v.id])
  assert.equal(store.size, 0)
})

test('slice 9a: odd source is refused, the size limit counts source, and source is scanned for personal data', async () => {
  const { owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const bad = await call(alex, 'POST', '/current-work/designs', withSource(PAGE, { 'src/logo.png': 'x', 'src/main.tsx': 'x' }))
  assert.equal(bad.status, 422)
  assert.match((await bad.json()).error.message, /Only text source files/)
  const big = await call(alex, 'POST', '/current-work/designs', withSource(PAGE, { 'src/big.ts': 'x'.repeat(1024 * 1024 + 1) }))
  assert.equal(big.status, 422)
  const flagged = await (await call(alex, 'POST', '/current-work/designs', withSource(PAGE, { 'src/data.ts': 'export const email = "someone.real@acme-corp.com"' }))).json()
  assert.ok(flagged.design.versions[0].dataFlags.some((f: any) => f.path === 'source/src/data.ts'))
  // A version with no source says so.
  const plain = await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Plain'))).json()
  assert.equal(plain.design.versions[0].source, null)
})

test('slice 9b: only a final version is handed off; the command pulls its files and source with a publish token, reports the branch, and the page lists it', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const v = (await (await call(alex, 'POST', '/current-work/designs', withSource(PAGE, SOURCE, 'Approval chain'))).json()).design.versions[0]
  const { token } = await (await call(alex, 'POST', '/current-work/publish-tokens', { label: 'Laptop' })).json()
  const viaToken = (method: string, path: string, body?: unknown) =>
    owner.request(`/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })

  const early = await viaToken('GET', `/current-work/versions/${v.id}/handoff`)
  assert.equal(early.status, 409)
  assert.equal((await early.json()).error.code, 'not_final')
  const designId = (await db.query('select design_id from core.work_versions where id = $1', [v.id])).rows[0].design_id
  assert.equal((await (await call(alex, 'GET', `/current-work/designs/${designId}`)).json()).versions[0].handoff.ready, false)

  await call(alex, 'POST', `/current-work/versions/${v.id}/final`)
  assert.equal((await call(sam, 'GET', `/current-work/versions/${v.id}/handoff`)).status, 403, 'a viewer cannot pull the files')
  const pulled = await viaToken('GET', `/current-work/versions/${v.id}/handoff`)
  assert.equal(pulled.status, 200)
  const bundle = await pulled.json()
  assert.deepEqual(bundle.files.map((f: any) => f.path).sort(), ['css/app.css', 'index.html'])
  assert.deepEqual(bundle.source.map((f: any) => f.path).sort(), ['package.json', 'src/main.tsx', 'src/page.scss'])
  assert.equal(Buffer.from(bundle.source.find((f: any) => f.path === 'src/main.tsx').base64, 'base64').toString(), SOURCE['src/main.tsx'])
  assert.deepEqual([bundle.design.name, bundle.version.number, bundle.check], ['Approval chain', 1, null])

  assert.equal((await viaToken('POST', `/current-work/versions/${v.id}/handoffs`, { branch: 'harmonic/approval-chain-v1', pullRequest: 'javascript:alert(1)' })).status, 422)
  const told = await viaToken('POST', `/current-work/versions/${v.id}/handoffs`, { branch: 'harmonic/approval-chain-v1', pullRequest: 'https://github.com/acme/app/pull/12' })
  assert.equal(told.status, 201)
  const h = (await told.json()).versions[0].handoff
  assert.deepEqual([h.ready, h.done.length, h.done[0].branch, h.done[0].pullRequest, h.done[0].by], [true, 1, 'harmonic/approval-chain-v1', 'https://github.com/acme/app/pull/12', 'Alex Rivera'])
  // A push that did not happen is not listed as a handoff.
  await viaToken('POST', `/current-work/versions/${v.id}/handoffs`, { branch: 'harmonic/x', pushed: false })
  const again = (await (await call(alex, 'GET', `/current-work/designs/${bundle.design.id}`)).json()).versions[0].handoff
  assert.equal(again.done.length, 1)

  const log = (await (await call(owner, 'GET', '/current-work/audit')).json()).entries.map((e: any) => e.what)
  assert.ok(log.some((w: string) => /pulled for handoff version 1 of/.test(w)) && log.some((w: string) => /handed off version 1 of/.test(w)))
})

test('slice 9b: a workspace can require an approved production request on that exact version; only an owner changes it', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', withSource(PAGE, SOURCE, 'Approval chain'))).json()).design
  const v1 = design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v1.id}/final`)
  const pull = (id = v1.id) => call(alex, 'GET', `/current-work/versions/${id}/handoff`)

  assert.deepEqual(await (await call(sam, 'GET', '/current-work/settings')).json(), { productionRequired: false }, 'off by default; anyone who can see Harmonic reads it')
  assert.equal((await pull()).status, 200, 'off: final is enough')
  assert.equal((await call(alex, 'PATCH', '/current-work/settings', { productionRequired: true })).status, 403, 'an editor may not change it')
  assert.equal((await call(owner, 'PATCH', '/current-work/settings', { productionRequired: true })).status, 200)

  const blocked = await pull()
  assert.equal(blocked.status, 409)
  const err = (await blocked.json()).error
  assert.equal(err.code, 'production_not_approved')
  assert.match(err.message, /approved production request/)

  // Approval on version 1 does not cover version 2.
  const [alexId, samId] = [await idOf(db, 'alex'), await idOf(db, 'sam')]
  await call(owner, 'PUT', '/approval-workflows/work_production/stages/product/reviewers', { teamId: null, approvers: [alexId, samId], backups: [] })
  assert.equal((await call(alex, 'POST', `/current-work/versions/${v1.id}/approvals/production`)).status, 201)
  assert.equal((await pull()).status, 409, 'waiting is not approved')
  const shown = (await (await call(alex, 'GET', `/current-work/designs/${design.id}`)).json()).versions[0].handoff
  assert.deepEqual([shown.ready, /one waiting/.test(shown.reason)], [false, true])
  assert.equal((await call(sam, 'POST', `/current-work/versions/${v1.id}/approvals/production/answers`, { outcome: 'approve' })).status, 200)
  assert.equal((await pull()).status, 200)

  const v2 = (await (await call(alex, 'POST', `/current-work/designs/${design.id}/versions`, withSource(PAGE, SOURCE))).json()).design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v2.id}/final`)
  assert.equal((await pull(v2.id)).status, 409, 'version 2 was never approved')

  assert.equal((await call(owner, 'PATCH', '/current-work/settings', { productionRequired: false })).status, 200)
  assert.equal((await pull(v2.id)).status, 200)
  const log = (await (await call(owner, 'GET', '/current-work/audit')).json()).entries.map((e: any) => e.what)
  assert.ok(log.includes('required production approval before handoff') && log.includes('stopped requiring production approval before handoff'))
})

test('slice 10: a released version\'s tokens download in the design tokens format; only a final version is recorded as sent to Figma, and the page lists it', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  // A released version with one changed colour, so the file shows the version's own values.
  const colour = { id: 'primary' }
  const ws = (await db.query('select id from core.workspaces limit 1')).rows[0].id
  await db.query(`insert into core.timbre_versions (workspace_id, number, base_core, overrides) values ($1, 1, '1.0', '{"primary":"#112233"}'::jsonb)`, [ws])
  const file = await call(sam, 'GET', '/timbre/versions/1/figma')
  assert.equal(file.status, 200)
  assert.match(file.headers.get('content-disposition') ?? '', /harmonic-version-1-figma-tokens\.json/)
  const tokens = await file.json()
  assert.match(tokens.$description, /version 1/)
  assert.deepEqual(tokens.Color[colour.id], { $type: 'color', $value: '#112233', $description: tokens.Color[colour.id].$description })
  assert.equal(tokens.Type['font-size-base'].$type, 'number')
  assert.equal(typeof tokens.Type['font-size-base'].$value, 'number')
  assert.equal(tokens.Shape.radius.$type, 'dimension')
  assert.equal((await call(sam, 'GET', '/timbre/versions/99/figma')).status, 404)

  const v = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Approval chain'))).json()).design.versions[0]
  const early = await call(alex, 'POST', `/current-work/versions/${v.id}/figma`, { url: null })
  assert.equal(early.status, 409)
  assert.equal((await early.json()).error.code, 'not_final')
  await call(alex, 'POST', `/current-work/versions/${v.id}/final`)
  assert.equal((await call(sam, 'POST', `/current-work/versions/${v.id}/figma`, { url: null })).status, 403, 'a viewer cannot record')
  assert.equal((await call(alex, 'POST', `/current-work/versions/${v.id}/figma`, { url: 'https://evil.example/figma.com/x' })).status, 422)
  assert.equal((await call(alex, 'POST', `/current-work/versions/${v.id}/figma`, { url: 'javascript:alert(1)' })).status, 422)
  const sent = await call(alex, 'POST', `/current-work/versions/${v.id}/figma`, { url: 'https://www.figma.com/design/abc/Approval-chain' })
  assert.equal(sent.status, 201)
  await call(alex, 'POST', `/current-work/versions/${v.id}/figma`, { url: null })
  const listed = (await sent.json()).versions[0].figma
  assert.deepEqual([listed.length, listed[0].url, listed[0].by], [1, 'https://www.figma.com/design/abc/Approval-chain', 'Alex Rivera'])
  const log = (await (await call(owner, 'GET', '/current-work/audit')).json()).entries.map((e: any) => e.what)
  assert.ok(log.some((w: string) => /sent to Figma version 1 of/.test(w)))
})

test('a name belongs to one design, capitals and spacing aside: publishing or renaming to a taken name is refused', async () => {
  const { store, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const first = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, '  Approval   chain '))).json()).design
  assert.equal(first.name, 'Approval chain')
  const stored = store.size
  const taken = await call(owner, 'POST', '/current-work/designs', folder(PAGE, 'approval CHAIN'))
  assert.equal(taken.status, 409)
  const { error } = await taken.json()
  assert.equal(error.code, 'name_taken')
  assert.match(error.message, /“Approval chain” is already in Current work \(1 version, owner /)
  assert.equal(store.size, stored, 'nothing is stored for a refused upload')

  const second = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Onboarding'))).json()).design
  assert.equal((await call(alex, 'PATCH', `/current-work/designs/${second.id}`, { name: 'Approval Chain' })).status, 409)
  assert.equal((await call(alex, 'PATCH', `/current-work/designs/${first.id}`, { name: 'Approval Chain' })).status, 200, 'a design may change its own capitals')
})

test('a check keeps a picture of the version: served to the workspace, shown on the list, apart from the files, and purged with them', async () => {
  const service: CheckService = async () => ({ snapshot: snapshot([]), image: { type: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) } })
  const { db, store, owner, alex, sam, call } = await setup(undefined, service)
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Pictured'))).json()).design
  const id = design.versions[0].id
  assert.equal(design.versions[0].picture, false)
  assert.equal((await call(sam, 'GET', `/current-work/versions/${id}/picture`)).status, 404, 'none before a check')
  assert.equal((await call(alex, 'POST', `/current-work/versions/${id}/check`)).status, 201)
  const img = await call(sam, 'GET', `/current-work/versions/${id}/picture`)
  assert.equal(img.status, 200)
  assert.equal(img.headers.get('content-type'), 'image/jpeg')
  assert.equal((await img.arrayBuffer()).byteLength, 4)
  const listed = (await (await call(sam, 'GET', '/current-work/designs')).json()).designs[0]
  assert.deepEqual([listed.latestVersionId, listed.latestPicture], [id, true])
  const ws = (await db.query('select workspace_id from core.work_versions where id = $1', [id])).rows[0].workspace_id
  await purgeWorkFiles(store, ws, [id])
  assert.equal(store.size, 0, 'the picture goes with the files')
})

// ---- Slice D (2026-12-18): a Block refuses at upload, and nothing with a gap is promoted ----

const NO_ALT = '<!doctype html><html lang="en"><head><title>x</title></head><body><main><h1>Hi</h1><img src="a.png"></main></body></html>'
const NO_LANG = '<!doctype html><html><head><title>x</title></head><body><main><h1>Hi</h1><img src="a.png" alt=""></main></body></html>'

test('slice D: an upload with a picture that has no alt, or a page with no language, is refused with the fix, nothing is stored, and only counts are kept', async () => {
  const { db, owner, alex, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const refused = await call(alex, 'POST', '/current-work/designs', folder({ 'index.html': NO_ALT }, 'No alt'))
  assert.equal(refused.status, 422)
  const err = (await refused.json()).error
  assert.equal(err.code, 'blocked')
  assert.match(err.message, /Images have a text alternative/)
  assert.match(err.message, /To fix:/)
  assert.equal((await db.query(`select count(*)::int as n from core.work_designs where name = 'No alt'`)).rows[0].n, 0, 'nothing stored')
  assert.equal((await call(alex, 'POST', '/current-work/designs', folder({ 'index.html': NO_LANG }, 'No lang'))).status, 422)
  const logged = (await db.query(`select after from core.audit_log where entity = 'core.work_publish_refusals' order by created_at`)).rows
  assert.deepEqual(logged.map((r: any) => r.after), [{ rules: { 'image-alt': 1 } }, { rules: { 'page-language': 1 } }], 'counts by rule only')
  assert.equal((await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Fine'))).status, 201)
})

test('slice D: a Block gap stops a production request, any gap stops a gallery request, and a design with no check yet is asked to be checked', async () => {
  const { db, owner, alex, sam, call } = await setup()
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  const design = (await (await call(alex, 'POST', '/current-work/designs', folder(PAGE, 'Gappy'))).json()).design
  const v = design.versions[0]
  await call(alex, 'POST', `/current-work/versions/${v.id}/final`)
  const [alexId, samId] = [await idOf(db, 'alex'), await idOf(db, 'sam')]
  await call(owner, 'PUT', '/approval-workflows/work_production/stages/product/reviewers', { teamId: null, approvers: [samId], backups: [] })
  await call(owner, 'PUT', '/approval-workflows/work_gallery/stages/design_leadership/reviewers', { teamId: null, approvers: [samId], backups: [] })
  void alexId
  const ask = (kind: string) => alex.request(`/api/v1/current-work/versions/${v.id}/approvals/${kind}`, { method: 'POST', headers: { authorization: 'Bearer s3cret' } })
  const unchecked = await ask('production')
  assert.equal(unchecked.status, 422)
  assert.equal((await unchecked.json()).error.code, 'not_checked')
  const set = (findings: unknown[]) => db.query(`update core.work_versions set check_score = 70, check_errors = 0, check_warnings = 1, check_findings = $2::jsonb, checked_at = now() where id = $1`, [v.id, JSON.stringify(findings)])
  await set([{ rule: 'inline-style', severity: 'warning', count: 3, examples: ['p'] }])
  const gallery = await ask('gallery')
  assert.equal(gallery.status, 422)
  const gerr = (await gallery.json()).error
  assert.equal(gerr.code, 'has_gaps')
  assert.match(gerr.message, /no gaps/)
  assert.equal((await ask('production')).status, 201, 'a Warn may go to production')
  await call(alex, 'POST', `/current-work/versions/${v.id}/approvals/production/withdraw`)
  await set([{ rule: 'image-alt', severity: 'error', count: 1, examples: ['img'] }])
  const production = await ask('production')
  assert.equal(production.status, 422)
  assert.match((await production.json()).error.message, /A Block stops a design going to production/)
  await set([])
  assert.equal((await ask('gallery')).status, 201, 'no gaps, so it may go')
})

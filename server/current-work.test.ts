// Harmonic Current work, slice 1: uploading a static folder as a design and its versions, links (permanent and expiring, revocable), and the
// preview host that serves a version to whoever holds a link. The file store is the in-memory one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { MemoryStore } from './current-work-store.js'
import { createPreviewApp, servedPath } from './current-work-serve.js'
import { filePath, MAX_UPLOAD_BYTES } from './current-work.js'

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

async function setup(env: Record<string, string> = { CURRENT_WORK_PREVIEW_URL: `https://${PREVIEW}` }) {
  const { db } = await createDemoDatabase()
  const store = new MemoryStore()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...env, ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db, currentWorkStore: store })
  const owner = as()
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: body instanceof FormData || body === undefined ? auth : { ...auth, 'content-type': 'application/json' },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    })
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

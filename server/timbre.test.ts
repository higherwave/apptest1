// Harmonic, slice 1: who may see it, a team's draft over the core design system, immutable numbered versions with a diff and a restore, the contrast and tier blocks on a release,
// and the stand-alone gallery. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}

const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

// The demo has David (owner), Alex (editor) and Sam (viewer).
async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const f = { pg, db, call, owner: as(), alex: as('alex'), sam: as('sam') }
  return f
}
type F = Awaited<ReturnType<typeof fixture>>
const on = async (f: F) => assert.equal((await f.call(f.owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)
// Every release goes through approval (slice A5). For these tests David approves every stage himself.
const STAGES = ['design', 'engineering', 'accessibility']
async function davidApprovesAll(f: F) {
  const david = (await f.pg.query<any>(`select id from core.users where email = 'david@demo.signalflow.example'`)).rows[0].id
  for (const s of STAGES) assert.equal((await f.call(f.owner, 'PUT', `/approval-workflows/design_system_version/stages/${s}/reviewers`, { teamId: null, approvers: [david], backups: [] })).status, 200)
}
/** Asks (release, or restore of a version) and approves every stage: the version is written on the last approval. Returns the page's state then. */
async function approved(f: F, ask: Response | Promise<Response>): Promise<any> {
  const a = await ask
  assert.equal(a.status, 202, JSON.stringify(await a.clone().json()))
  let last: any
  for (const stage of STAGES) last = await (await f.call(f.owner, 'POST', '/timbre/approval/answers', { stage, outcome: 'approve' })).json()
  return last
}

test('Harmonic is off until an owner switches it on; then everyone signed in reads, owners and editors change the draft, only an owner releases', async () => {
  const f = await fixture()
  assert.equal((await (await f.call(f.owner, 'GET', '/me')).json()).timbre, null, 'off: nobody sees it')
  assert.equal((await f.call(f.owner, 'GET', '/timbre/design-system')).status, 404, 'off: even the owner gets "not found"')
  assert.equal((await f.call(f.alex, 'PUT', '/timbre/preview', { enabled: true })).status, 403, 'an editor cannot switch it on')
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/preview', { enabled: 'yes' })).status, 422)
  await on(f)
  assert.equal((await (await f.call(f.owner, 'GET', '/me')).json()).timbre, 'owner')
  assert.equal((await (await f.call(f.alex, 'GET', '/me')).json()).timbre, 'edit')
  assert.equal((await (await f.call(f.sam, 'GET', '/me')).json()).timbre, 'view')
  for (const who of [f.owner, f.alex, f.sam]) assert.equal((await f.call(who, 'GET', '/timbre/design-system')).status, 200)
  // A viewer reads and cannot change anything.
  for (const [m, path, body] of [['PUT', '/timbre/design-system/items/primary', { value: '#111111' }], ['DELETE', '/timbre/design-system/items/primary', undefined], ['POST', '/timbre/design-system/discard', undefined], ['POST', '/timbre/prototypes', { title: 'x', url: 'https://example.com' }]] as const) {
    assert.equal((await f.call(f.sam, m, path, body)).status, 403, `${m} ${path}`)
  }
  // An editor changes the draft but cannot release or restore.
  assert.equal((await f.call(f.alex, 'PUT', '/timbre/design-system/items/primary', { value: '#1d4ed8' })).status, 200)
  assert.equal((await f.call(f.alex, 'POST', '/timbre/design-system/release', {})).status, 403)
  assert.equal((await f.call(f.alex, 'POST', '/timbre/versions/1/restore')).status, 403)
  // Switching it off hides it again, and the data stays.
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/preview', { enabled: false })).status, 200)
  assert.equal((await f.call(f.alex, 'GET', '/timbre/design-system')).status, 404)
})

test('the draft is the difference from the core: free values are set and cleared, bounded ones kept within range, locked ones refused', async () => {
  const f = await fixture()
  await on(f)
  const get = async () => (await f.call(f.owner, 'GET', '/timbre/design-system')).json()
  const first = await get()
  assert.equal(first.latest, null)
  assert.equal(first.unreleased, false)
  assert.equal(first.values.primary, '#2563eb')
  assert.ok(first.items.filter((i: any) => i.kind === 'component').length >= 12 && first.items.filter((i: any) => i.kind === 'component').every((i: any) => i.tier === 'locked'))

  const set = await (await f.call(f.owner, 'PUT', '/timbre/design-system/items/primary', { value: '#1D4ED8' })).json()
  assert.equal(set.values.primary, '#1d4ed8')
  assert.ok(set.items.find((i: any) => i.id === 'primary').overridden)
  assert.equal(set.unreleased, true)
  const rows = (await f.pg.query<any>(`select item, value from core.timbre_overrides`)).rows
  assert.deepEqual(rows, [{ item: 'primary', value: '#1d4ed8' }], 'only the difference is stored')
  // Setting it back to the core default removes the row, so the layer stays the difference.
  const back = await (await f.call(f.owner, 'PUT', '/timbre/design-system/items/primary', { value: '#2563EB' })).json()
  assert.equal(back.unreleased, false)
  assert.equal(Number((await f.pg.query<any>(`select count(*)::int n from core.timbre_overrides`)).rows[0].n), 0)

  const locked = await f.call(f.owner, 'PUT', '/timbre/design-system/items/button', { value: 'x' })
  assert.equal(locked.status, 422)
  assert.match((await locked.json()).error.message, /locked/)
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/design-system/items/radius', { value: '99' })).status, 422)
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/design-system/items/primary', { value: 'blue' })).status, 422)
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/design-system/items/not-a-thing', { value: 'x' })).status, 422)
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/design-system/items/Bad%20Id', { value: 'x' })).status, 404)
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/design-system/items/radius', {})).status, 422)
})

test('a release is asked for and writes an immutable numbered version once approved; nothing new and a failed contrast pair are refused; a bounded change can now be asked for', async () => {
  const f = await fixture()
  await on(f)
  await davidApprovesAll(f)
  const rel = (note?: string) => f.call(f.owner, 'POST', '/timbre/design-system/release', note === undefined ? {} : { note })
  assert.equal((await rel()).status, 409, 'nothing to release')
  assert.equal((await (await rel()).json()).error.code, 'nothing_to_release')

  // Contrast: white text on a pale primary is refused on save, in plain words, and nothing is stored.
  const refused = await f.call(f.owner, 'PUT', '/timbre/design-system/items/primary', { value: '#93c5fd' })
  assert.equal(refused.status, 422)
  const rj = await refused.json()
  assert.equal(rj.error.code, 'contrast')
  assert.match(rj.error.message, /Text on a primary button: [\d.]+ to 1, needs 4\.5/)
  assert.equal(Number((await f.pg.query<any>(`select count(*)::int n from core.timbre_overrides`)).rows[0].n), 0, 'nothing was saved')
  // The release block stays as a safety net for a draft that already fails (seeded directly).
  await f.call(f.owner, 'PUT', '/timbre/design-system/items/primary', { value: '#1d4ed8' })
  await f.pg.query(`update core.timbre_overrides set value = '#93c5fd' where item = 'primary'`)
  const sys = await (await f.call(f.owner, 'GET', '/timbre/design-system')).json()
  assert.ok(sys.contrast.some((c: any) => !c.pass && c.text === 'primary-foreground'))
  assert.ok(sys.blockers.some((b: string) => /Text on a primary button/.test(b)))
  const blocked = await rel()
  assert.equal(blocked.status, 409)
  const bj = await blocked.json()
  assert.equal(bj.error.code, 'release_blocked')
  assert.ok(bj.blockers.length >= 1)
  assert.equal(Number((await f.pg.query<any>(`select count(*)::int n from core.timbre_versions`)).rows[0].n), 0, 'nothing was written')

  // A bounded change is no longer blocked: the approval is the larger check it waited for. Asking, then withdrawing, writes nothing.
  await f.call(f.owner, 'POST', '/timbre/design-system/discard')
  await f.call(f.owner, 'PUT', '/timbre/design-system/items/font-size-base', { value: '17' })
  assert.equal((await rel()).status, 202)
  assert.equal((await f.call(f.owner, 'POST', '/timbre/approval/withdraw')).status, 200)

  // A good change releases as version 1 once every stage approves, then 2.
  await f.call(f.owner, 'POST', '/timbre/design-system/discard')
  await f.call(f.owner, 'PUT', '/timbre/design-system/items/primary', { value: '#1d4ed8' })
  const oj = await approved(f, rel('Brand blue'))
  assert.equal(oj.unreleased, false)
  assert.equal(oj.latest, 1)
  assert.equal(oj.approval.releasedNumber, 1)
  await f.call(f.owner, 'PUT', '/timbre/design-system/items/radius', { value: '4' })
  assert.equal((await approved(f, rel())).latest, 2)

  const versions = (await (await f.call(f.sam, 'GET', '/timbre/versions')).json()).versions
  assert.deepEqual(versions.map((v: any) => [v.number, v.parentNumber, v.changes, v.note]), [[2, 1, 1, null], [1, null, 1, 'Brand blue']])
  assert.equal(versions[0].baseCore, '1.0')
  // Versions are history: the database refuses to change one.
  await assert.rejects(f.pg.query(`update core.timbre_versions set note = 'changed' where number = 1`), /cannot be changed/)
})

test('the diff compares two versions, the core and the draft; a restore is a new version and never rewrites history', async () => {
  const f = await fixture()
  await on(f)
  await davidApprovesAll(f)
  const set = (id: string, value: string) => f.call(f.owner, 'PUT', `/timbre/design-system/items/${id}`, { value })
  const rel = async () => (await approved(f, f.call(f.owner, 'POST', '/timbre/design-system/release', {}))).latest
  await set('primary', '#1d4ed8')
  assert.equal(await rel(), 1)
  await set('radius', '4')
  await set('primary', '#1e40af')
  assert.equal(await rel(), 2)

  const cmp = async (from: number, to: number | string) => (await (await f.call(f.sam, 'GET', `/timbre/versions/compare?from=${from}&to=${to}`)).json()).changes.map((c: any) => `${c.id}:${c.from}>${c.to}`)
  assert.deepEqual(await cmp(0, 1), ['primary:#2563eb>#1d4ed8'], 'from the core as shipped')
  assert.deepEqual(await cmp(1, 2), ['primary:#1d4ed8>#1e40af', 'radius:8px>4px'])
  assert.deepEqual(await cmp(2, 2), [])
  await set('density', 'compact')
  assert.deepEqual(await cmp(2, 'draft'), ['density:comfortable>compact'])
  assert.equal((await f.call(f.sam, 'GET', '/timbre/versions/compare?from=1&to=9')).status, 404)
  assert.equal((await f.call(f.sam, 'GET', '/timbre/versions/compare?from=x&to=1')).status, 422)

  // A released version as a file a product builds its theme from: the layer and every token in force.
  const tk = await (await f.call(f.sam, 'GET', '/timbre/versions/2/tokens')).json()
  assert.equal(tk.format, 'harmonic-version-tokens/1')
  assert.deepEqual([tk.version, tk.coreRelease, tk.overrides], [2, '1.0', { primary: '#1e40af', radius: '4px' }])
  assert.deepEqual([tk.values.primary, tk.values.radius, tk.values.foreground, tk.values['font-sans']], ['#1e40af', '4px', '#0f172a', 'Inter, system-ui, sans-serif'])
  assert.equal((await f.call(f.sam, 'GET', '/timbre/versions/9/tokens')).status, 404)
  assert.equal((await f.call(f.sam, 'GET', '/timbre/versions/x/tokens')).status, 422)

  // Restoring version 1 makes version 3 that matches it, sets the draft to match, and leaves versions 1 and 2 as they were.
  const before = (await f.pg.query<any>(`select number, overrides from core.timbre_versions order by number`)).rows
  // The draft has a density change; a restore does not follow the draft.
  const rj = await approved(f, f.call(f.owner, 'POST', '/timbre/versions/1/restore'))
  assert.equal(rj.latest, 3)
  assert.equal(rj.unreleased, false, 'the draft was reset to the restored state')
  assert.equal(rj.values.primary, '#1d4ed8')
  assert.equal(rj.values.radius, '8px')
  const after = (await f.pg.query<any>(`select number, overrides, restored_from, parent_number from core.timbre_versions order by number`)).rows
  assert.deepEqual(after.slice(0, 2).map((v: any) => [v.number, v.overrides]), before.map((v: any) => [v.number, v.overrides]), 'history is untouched')
  assert.deepEqual([after[2].restored_from, after[2].parent_number, after[2].overrides], [1, 2, { primary: '#1d4ed8' }])
  assert.equal((await f.call(f.owner, 'POST', '/timbre/versions/1/restore')).status, 409, 'the latest already matches version 1')
  assert.equal((await f.call(f.owner, 'POST', '/timbre/versions/99/restore')).status, 404)
  // Discarding goes back to the latest release.
  await set('radius', '2')
  const d = await (await f.call(f.alex, 'POST', '/timbre/design-system/discard')).json()
  assert.equal(d.unreleased, false)
  // Every change is in the audit log.
  const verbs = (await f.pg.query<any>(`select verb from core.audit_log where entity = 'core.timbre_versions' order by created_at`)).rows.map((r: any) => r.verb)
  assert.deepEqual(verbs, ['released', 'released', 'restored'])
})

test('the gallery: registered by link, filtered, read by everyone, written by owners and editors; one workspace never sees another', async () => {
  const f = await fixture()
  await on(f)
  const post = (who: any, body: unknown) => f.call(who, 'POST', '/timbre/prototypes', body)
  assert.equal((await post(f.alex, { title: 'Sign-up flow', url: 'ftp://nope' })).status, 422, 'a link must be http or https')
  assert.equal((await post(f.alex, { title: '', url: 'https://example.com' })).status, 422)
  const a = await (await post(f.alex, { title: 'Renewal workspace', url: 'https://example.com/renewal', product: 'Anchor', pattern: 'Data table', usageNotes: 'Used for account lists.', status: 'chosen', tags: ['tables', 'accounts'] })).json()
  await post(f.owner, { title: 'Health score card', url: 'https://example.com/health', product: 'Anchor', pattern: 'Card', status: 'exploring', tags: ['cards'] })
  await post(f.owner, { title: 'Onboarding checklist', url: 'https://example.com/onboarding', product: 'Portal', pattern: 'Data table', status: 'built' })
  assert.equal(a.ownerName !== null, true)

  const list = async (qs = '') => (await (await f.call(f.sam, 'GET', `/timbre/prototypes${qs}`)).json())
  const titles = async (qs: string) => (await list(qs)).prototypes.map((p: any) => p.title).sort()
  assert.equal((await list()).prototypes.length, 3)
  assert.deepEqual(await titles('?status=built'), ['Onboarding checklist'])
  assert.deepEqual(await titles('?product=Anchor'), ['Health score card', 'Renewal workspace'])
  assert.deepEqual(await titles('?pattern=Data%20table'), ['Onboarding checklist', 'Renewal workspace'])
  assert.deepEqual(await titles('?pattern=Data%20table&product=Anchor'), ['Renewal workspace'], 'filters combine')
  assert.deepEqual(await titles('?tag=cards'), ['Health score card'])
  assert.deepEqual(await titles('?q=account'), ['Renewal workspace'], 'search reaches the usage notes')
  assert.deepEqual(await titles('?q=%25'), [], 'a percent sign is searched for, not a wildcard')
  assert.deepEqual(await titles('?owner=' + a.ownerId), ['Renewal workspace'])
  const facets = (await list('?status=built')).facets
  assert.deepEqual(facets.products, ['Anchor', 'Portal'], 'a filter never hides its own other choices')
  assert.deepEqual(facets.statuses, ['exploring', 'chosen', 'built'])
  assert.deepEqual(facets.patterns, ['Card', 'Data table'])

  // Detail, change, remove.
  const one = await (await f.call(f.sam, 'GET', `/timbre/prototypes/${a.id}`)).json()
  assert.equal(one.usageNotes, 'Used for account lists.')
  assert.equal((await f.call(f.sam, 'PATCH', `/timbre/prototypes/${a.id}`, { status: 'built' })).status, 403)
  const upd = await (await f.call(f.alex, 'PATCH', `/timbre/prototypes/${a.id}`, { status: 'built', pattern: null })).json()
  assert.equal(upd.status, 'built')
  assert.equal(upd.pattern, null)
  assert.equal(upd.title, 'Renewal workspace', 'a change names only what it changes')
  // The detail page's three cards: empty until written, kept as written, and limited to eight points each.
  assert.deepEqual([one.why, one.principles, one.waysToExtend], [null, [], []])
  const story = await (await f.call(f.alex, 'PATCH', `/timbre/prototypes/${a.id}`, { why: 'One place for every renewal.', principles: ['Show who is responsible', 'Progress at each level'], waysToExtend: ['Hand off to a teammate'] })).json()
  assert.deepEqual([story.why, story.principles, story.waysToExtend], ['One place for every renewal.', ['Show who is responsible', 'Progress at each level'], ['Hand off to a teammate']])
  assert.deepEqual([story.status, story.tags, story.usageNotes, story.ownerId], ['built', ['tables', 'accounts'], 'Used for account lists.', a.ownerId], 'writing the story leaves the rest alone')
  assert.equal((await f.call(f.alex, 'PATCH', `/timbre/prototypes/${a.id}`, { principles: Array.from({ length: 9 }, (_, i) => `Point ${i}`) })).status, 422, 'up to eight points')
  assert.equal((await f.call(f.alex, 'GET', '/timbre/prototypes/00000000-0000-0000-0000-000000000000')).status, 404)
  assert.equal((await f.call(f.sam, 'DELETE', `/timbre/prototypes/${a.id}`)).status, 403)
  assert.equal((await f.call(f.alex, 'DELETE', `/timbre/prototypes/${a.id}`)).status, 204)
  assert.equal((await list()).prototypes.length, 2)
})

test('the demo fill adds the Anchor brand as version 1 and six prototypes, never twice, and the brand passes contrast', async () => {
  const { fillDemoTimbre, BRAND } = await import('../scripts/demo-timbre.js')
  const { releaseBlockers } = await import('./timbre.js')
  const f = await fixture()
  await on(f)
  const slug = (await f.pg.query<any>(`select slug from core.workspaces order by created_at limit 1`)).rows[0].slug
  assert.deepEqual(releaseBlockers(BRAND), [], 'the shipped brand can be released')
  const dry = await fillDemoTimbre(f.db, slug, false)
  assert.ok(dry.lines.length === 7 && dry.added === 0)
  assert.equal(Number((await f.pg.query<any>(`select count(*)::int n from core.timbre_prototypes`)).rows[0].n), 0, 'a dry run writes nothing')
  assert.equal((await fillDemoTimbre(f.db, slug, true)).added, 7)
  assert.equal((await fillDemoTimbre(f.db, slug, true)).added, 0, 'a second run adds nothing')
  const sys = await (await f.call(f.sam, 'GET', '/timbre/design-system')).json()
  assert.equal(sys.latest, 1)
  assert.equal(sys.unreleased, false)
  assert.equal(sys.values.primary, '#0b5cff')
  assert.equal((await (await f.call(f.sam, 'GET', '/timbre/prototypes')).json()).prototypes.length, 6)
})

test('a batch of edits is checked together and saved all or nothing; the check stores nothing', async () => {
  const f = await fixture()
  await on(f)
  const count = async () => Number((await f.pg.query<any>(`select count(*)::int n from core.timbre_overrides`)).rows[0].n)
  // The check says, per item, what would be refused.
  const chk = await f.call(f.owner, 'POST', '/timbre/design-system/check', { changes: { primary: '#1d4ed8', 'primary-foreground': '#93c5fd', radius: '99' } })
  assert.equal(chk.status, 200)
  const { errors } = await chk.json()
  assert.match(errors['primary-foreground'], /Text on a primary button: [\d.]+ to 1, needs 4\.5/)
  assert.match(errors.radius, /cannot be above 16/)
  assert.match(errors.primary, /Text on a primary button/, 'both halves of a failing pair say so')
  assert.equal(await count(), 0, 'the check stored nothing')
  // One refused edit stops the whole save.
  const bad = await f.call(f.owner, 'PUT', '/timbre/design-system/items', { changes: { primary: '#1d4ed8', radius: '99' } })
  assert.equal(bad.status, 422)
  assert.equal(await count(), 0, 'nothing was saved')
  // Edits that read well save together.
  const good = await f.call(f.owner, 'PUT', '/timbre/design-system/items', { changes: { primary: '#1d4ed8', radius: '12' } })
  assert.equal(good.status, 200)
  assert.equal(await count(), 2)
  // Viewers cannot check or save.
  assert.equal((await f.call(f.sam, 'POST', '/timbre/design-system/check', { changes: { primary: '#1d4ed8' } })).status, 403)
})

test('chart colours: every check is in the read model; an edit that breaks an error-level check is refused on that token, a warning never refuses, and a seeded failure blocks a release', async () => {
  const f = await fixture()
  await on(f)
  await davidApprovesAll(f)
  const sys = await (await f.call(f.owner, 'GET', '/timbre/design-system')).json()
  assert.ok(sys.items.filter((i: any) => i.category === 'Data visualization').length === 16)
  // The core defaults (Carbon's palette) pass every error-level check, with warnings said.
  assert.deepEqual(sys.chartChecks.filter((c: any) => c.level === 'error' && !c.pass), [])
  assert.ok(sys.chartChecks.some((c: any) => c.level === 'warning' && !c.pass))
  assert.deepEqual(sys.blockers, [])
  // A pale yellow series is under 3:1 against the page: refused, in words, on that token only.
  const refused = await f.call(f.owner, 'PUT', '/timbre/design-system/items/chart-4', { value: '#ffd84d' })
  assert.equal(refused.status, 422)
  const rj = await refused.json()
  assert.equal(rj.error.code, 'contrast')
  assert.match(rj.error.message, /Series colours against the page: chart-4 [\d.]+:1/)
  // A change that only moves a warning is saved.
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/design-system/items/chart-3', { value: '#007d79' })).status, 200)
  // Seeded straight in (as an old draft might be), two neighbours that look alike block the release with the reason.
  await f.pg.query(`insert into core.timbre_overrides (workspace_id, item, value, updated_by) select workspace_id, 'chart-2', '#6a2ac5', updated_by from core.timbre_overrides limit 1`)
  const after = await (await f.call(f.owner, 'GET', '/timbre/design-system')).json()
  assert.ok(after.blockers.some((b: string) => b.startsWith('Neighbouring series')), after.blockers.join(' | '))
  const blocked = await f.call(f.owner, 'POST', '/timbre/design-system/release', {})
  assert.equal(blocked.status, 409)
  assert.equal((await blocked.json()).error.code, 'release_blocked')
})

test('the read-only demo visitor sees Harmonic only when an owner chooses to show it, and can only look', async () => {
  const f = await fixture()
  const slug = ((await f.pg.query<any>('select slug from core.workspaces limit 1')).rows[0] as { slug: string }).slug
  const visitor = createApp({ env: { DEV_TOKEN: 's3cret', PUBLIC_VIEW: 'true', WORKSPACE_SLUG: slug }, getDb: () => f.db })
  const look = (path: string) => visitor.request(`/api/v1${path}`)
  await on(f)
  assert.equal((await look('/timbre/design-system')).status, 404, 'Harmonic is on, but the demo switch is off: the visitor sees nothing')
  assert.equal((await (await look('/me')).json()).timbre, null)
  assert.equal((await f.call(f.alex, 'PUT', '/timbre/demo', { enabled: true })).status, 403, 'only an owner chooses')
  assert.deepEqual(await (await f.call(f.owner, 'GET', '/timbre/demo')).json(), { enabled: false })
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/demo', { enabled: 'yes' })).status, 422)

  assert.deepEqual(await (await f.call(f.owner, 'PUT', '/timbre/demo', { enabled: true })).json(), { enabled: true })
  assert.equal((await look('/timbre/design-system')).status, 200, 'with the switch on, the visitor can look')
  assert.equal((await (await look('/me')).json()).timbre, 'view', 'to look, not to change')
  const write = (method: string, path: string, body: unknown = {}) => visitor.request(`/api/v1${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body) })
  for (const [m, path, body] of [['PUT', '/timbre/design-system/items/primary', { value: '#111111' }], ['POST', '/timbre/design-system/discard', {}], ['POST', '/timbre/prototypes', { title: 'x', url: 'https://example.com' }], ['PUT', '/timbre/preview', { enabled: false }], ['GET', '/timbre/demo', undefined]] as const) {
    const r = await write(m, path, body)
    assert.ok([401, 403, 404].includes(r.status), `${m} ${path}: the visitor cannot (${r.status})`)
  }
  await f.call(f.owner, 'PUT', '/timbre/preview', { enabled: false })
  assert.equal((await look('/timbre/design-system')).status, 404, 'with Harmonic itself off, the demo switch shows nothing')
})

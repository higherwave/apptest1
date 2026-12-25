// Harmonic step 2b: connecting and importing a team's design system. Only the results file `design-rules import` writes on the team's machine is uploaded;
// it is read strictly, records the sources it read, and on submit becomes the draft and asks for version approval. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildImportFile, importTokens } from '@higherwave/design-rules'
import { readFolderInventory } from '@higherwave/design-rules/inventory'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}

const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const root = new URL('../', import.meta.url)
const read = (p: string) => readFileSync(new URL(p, root), 'utf8')

// Signal Flow's own Carbon theme, as `design-rules import --tokens src/theme.scss --set radius=0 --package @carbon/react` reads it (a few of the package's
// components stand in for its 378), and the shadcn starter as the kit ships it.
const carbonFile = () => JSON.parse(JSON.stringify(buildImportFile({
  tokens: { files: ['theme.scss'], result: importTokens([{ name: 'theme.scss', text: read('src/theme.scss') }], { set: { radius: '0' } }) },
  inventories: [{ source: 'package', from: '@carbon/react@1.121.0', problems: [], components: ['Button', 'DataTable', 'Modal', 'Tabs'].map((name) => ({ name, import: '@carbon/react', kind: 'component' as const, status: 'stable' as const, file: 'lib/index.d.ts' })) }],
})))
const shadcnFile = (css = read('vendor/design-rules/starters/shadcn/src/styles/tokens.css')) => JSON.parse(JSON.stringify(buildImportFile({
  tokens: { files: ['tokens.css'], result: importTokens([{ name: 'tokens.css', text: css }]) },
  inventories: [readFolderInventory(new URL('vendor/design-rules/starters/shadcn/src/components/ui', root).pathname, '@/components/ui')],
})))

// The demo has David (owner), Alex (editor) and Sam (viewer).
async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown, raw?: string) =>
    app.request(`/api/v1${path}`, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) })
  const f = { pg, db, call, owner: as(), alex: as('alex'), sam: as('sam') }
  assert.equal((await call(f.owner, 'PUT', '/timbre/preview', { enabled: true })).status, 200)
  return f
}
type F = Awaited<ReturnType<typeof fixture>>
const STAGES = ['design', 'engineering', 'accessibility']
async function davidApprovesAll(f: F) {
  const david = (await f.pg.query<any>(`select id from core.users where email = 'david@demo.signalflow.example'`)).rows[0].id
  for (const s of STAGES) assert.equal((await f.call(f.owner, 'PUT', `/approval-workflows/design_system_version/stages/${s}/reviewers`, { teamId: null, approvers: [david], backups: [] })).status, 200)
}
const draft = async (f: F) => (await (await f.call(f.owner, 'GET', '/timbre/design-system')).json()).values

test('Signal Flow\'s Carbon imports with no hand fixes, records its sources, and on submit becomes the draft and asks for approval', async () => {
  const f = await fixture()
  const up = await f.call(f.alex, 'POST', '/timbre/imports', carbonFile())
  assert.equal(up.status, 201, JSON.stringify(await up.clone().json()))
  const imp = await up.json()
  assert.equal(imp.system, 'carbon')
  assert.deepEqual(imp.fileProblems, [])
  assert.deepEqual(imp.blockers, [], 'no hand fixes')
  assert.equal(imp.status, 'uploaded')
  const radius = imp.tokens.find((t: any) => t.id === 'radius')
  assert.equal(radius.how, 'set')
  assert.equal(radius.value, '0px')
  // Signal Flow's theme takes its core colours from Harmonic (theme:sync), so reading it back gives Harmonic's values: primary is found and changes nothing.
  assert.ok(imp.tokens.some((t: any) => t.id === 'primary' && t.from === '--at-primary' && t.value === '#2563eb' && !t.changes), 'primary comes from the app\'s own token, which already matches')
  assert.ok(imp.tokens.some((t: any) => t.id === 'muted' && t.from === '--at-surface-soft' && t.changes), 'a token Signal Flow sets itself changes the draft')
  assert.ok(imp.contrast.every((c: any) => c.pass))

  const src = await (await f.call(f.sam, 'GET', '/timbre/sources')).json()
  assert.deepEqual(src.sources.map((s: any) => `${s.kind}:${s.name}`), ['package:@carbon/react', 'tokens:theme.scss'])
  assert.equal(src.sources[0].summary.version, '1.121.0')
  assert.equal(src.sources[0].summary.components, 4)
  assert.equal(src.imports.length, 1)
  assert.equal(src.current, null, 'nothing submitted yet')

  // Only an owner submits; with nobody named to approve, the submit is refused and the draft is left as it was.
  assert.equal((await f.call(f.alex, 'POST', `/timbre/imports/${imp.id}/submit`)).status, 403)
  const before = await draft(f)
  const refused = await f.call(f.owner, 'POST', `/timbre/imports/${imp.id}/submit`)
  assert.equal(refused.status, 409)
  assert.equal((await refused.json()).error.code, 'reviewers_missing')
  assert.deepEqual(await draft(f), before, 'a refused submit changes nothing')

  await davidApprovesAll(f)
  const ok = await f.call(f.owner, 'POST', `/timbre/imports/${imp.id}/submit`)
  assert.equal(ok.status, 202, JSON.stringify(await ok.clone().json()))
  assert.equal((await ok.json()).status, 'submitted')
  const values = await draft(f)
  assert.equal(values.radius, '0px')
  assert.equal(values.primary, imp.tokens.find((t: any) => t.id === 'primary').value)
  const approval = (await (await f.call(f.owner, 'GET', '/timbre/approval')).json()).approval
  assert.equal(approval.status, 'open')
  assert.match(approval.note ?? approval.title ?? '', /Version 1|Imported/)
  assert.equal((await (await f.call(f.owner, 'GET', '/timbre/sources')).json()).current.id, imp.id, 'the submitted import is the one in force')
  assert.equal((await f.call(f.owner, 'POST', `/timbre/imports/${imp.id}/submit`)).status, 409, 'once only')
  for (const stage of STAGES) assert.equal((await f.call(f.owner, 'POST', '/timbre/approval/answers', { stage, outcome: 'approve' })).status, 200)
  assert.equal((await (await f.call(f.owner, 'GET', '/timbre/design-system')).json()).latest, 1, 'approved: version 1 is the imported system')
  const audit = (await f.pg.query<any>(`select verb from core.audit_log where entity = 'core.timbre_imports'`)).rows
  assert.deepEqual(audit.map((a: any) => a.verb), ['submitted'])
})

test('the shadcn starter imports with no file problems and every colour pair passing, so it can be submitted', async () => {
  const f = await fixture()
  const imp = await (await f.call(f.alex, 'POST', '/timbre/imports', shadcnFile())).json()
  assert.equal(imp.system, 'shadcn')
  assert.deepEqual(imp.fileProblems, [])
  assert.deepEqual(imp.blockers, [])
  assert.ok(imp.contrast.every((c: any) => c.pass), 'every pair passes')
  await davidApprovesAll(f)
  assert.equal((await f.call(f.owner, 'POST', `/timbre/imports/${imp.id}/submit`)).status, 202)
})

test('shadcn with its default colours: the three WCAG 2 AA gaps (muted text, field border, focus ring) block submitting until they are fixed', async () => {
  const f = await fixture()
  const defaults = shadcnFile(read('vendor/design-rules/starters/shadcn/src/styles/tokens.css').replace(/--muted-foreground: #6b6b6b/, '--muted-foreground: #737373').replace(/--input: #8a8a8a/, '--input: #e5e5e5').replace(/--ring: #171717/, '--ring: #a1a1a1'))
  const imp = await (await f.call(f.alex, 'POST', '/timbre/imports', defaults)).json()
  assert.deepEqual(imp.contrast.filter((c: any) => !c.pass).map((c: any) => [c.label, c.ratio]), [
    ['Supporting text on a muted area', 4.35], ["A field's border against the page", 1.26], ['The focus ring against the page', 2.58],
  ])
  assert.equal(imp.blockers.length, 3)
  await davidApprovesAll(f)
  const r = await f.call(f.owner, 'POST', `/timbre/imports/${imp.id}/submit`)
  assert.equal(r.status, 409)
  assert.equal((await r.json()).error.code, 'import_blocked')
})

test('a file that is not a clean import is refused whole, and nothing is kept', async () => {
  const f = await fixture()
  const bad = carbonFile()
  bad.tokens.core.primary.value = 'url(https://example.test/x)'
  let r = await f.call(f.alex, 'POST', '/timbre/imports', bad)
  assert.equal(r.status, 422)
  const body = await r.json()
  assert.equal(body.error.code, 'invalid_import')
  assert.ok(body.problems.length >= 1, 'the problems are listed')
  r = await f.call(f.alex, 'POST', '/timbre/imports', undefined, '{not json')
  assert.equal(r.status, 422)
  r = await f.call(f.alex, 'POST', '/timbre/imports', undefined, JSON.stringify({ ...carbonFile(), pad: 'x'.repeat(1_000_001) }))
  assert.equal(r.status, 422)
  assert.equal((await r.json()).error.code, 'too_large')
  assert.equal((await f.pg.query<any>(`select count(*)::int n from core.timbre_imports`)).rows[0].n, 0)
  assert.equal((await f.pg.query<any>(`select count(*)::int n from core.timbre_sources`)).rows[0].n, 0)
})

test('who may: viewers read, editors upload and save links, nobody sees anything while Harmonic is off', async () => {
  const f = await fixture()
  assert.equal((await f.call(f.sam, 'POST', '/timbre/imports', carbonFile())).status, 403)
  assert.equal((await f.call(f.sam, 'POST', '/timbre/sources', { name: 'Storybook', url: 'https://storybook.example.test' })).status, 403)
  assert.equal((await f.call(f.alex, 'POST', '/timbre/sources', { name: 'Storybook', url: 'http://storybook.example.test' })).status, 422, 'https only')
  const sb = await f.call(f.alex, 'POST', '/timbre/sources', { name: 'Storybook', url: 'https://storybook.example.test' })
  assert.equal(sb.status, 201)
  const id = (await sb.json()).id
  assert.equal((await (await f.call(f.sam, 'GET', '/timbre/sources')).json()).sources[0].kind, 'storybook')
  assert.equal((await f.call(f.sam, 'DELETE', `/timbre/sources/${id}`)).status, 403)
  assert.equal((await f.call(f.alex, 'DELETE', `/timbre/sources/${id}`)).status, 204)
  assert.equal((await f.call(f.alex, 'DELETE', `/timbre/sources/${id}`)).status, 404)
  assert.equal((await f.call(f.owner, 'PUT', '/timbre/preview', { enabled: false })).status, 200)
  assert.equal((await f.call(f.owner, 'GET', '/timbre/sources')).status, 404)
  assert.equal((await f.call(f.owner, 'POST', '/timbre/imports', carbonFile())).status, 404)
})

test('shadcn with its own five chart colours: the pale and look-alike series block submitting, and the checks say which', async () => {
  const f = await fixture()
  const own = { 'chart-1': '#f54900', 'chart-2': '#009689', 'chart-3': '#104e64', 'chart-4': '#ffb900', 'chart-5': '#fe9a00' }
  let css = read('vendor/design-rules/starters/shadcn/src/styles/tokens.css')
  for (const [id, hex] of Object.entries(own)) css = css.replace(new RegExp(`--${id}: #[0-9a-f]{6};`), `--${id}: ${hex};`)
  const imp = await (await f.call(f.alex, 'POST', '/timbre/imports', shadcnFile(css))).json()
  assert.deepEqual(imp.contrast.filter((c: any) => !c.pass), [], 'the page colours still pass')
  assert.deepEqual(imp.chartChecks.filter((c: any) => c.level === 'error' && !c.pass).map((c: any) => c.id), ['series-contrast', 'series-cvd', 'series-normal'])
  assert.ok(imp.blockers.some((b: string) => b.startsWith('Series colours against the page: chart-4 1.72:1')), imp.blockers.join(' | '))
  await davidApprovesAll(f)
  assert.equal((await f.call(f.owner, 'POST', `/timbre/imports/${imp.id}/submit`)).status, 409)
})

test('a team\'s dark theme is imported with the light one, checked in dark, and a hard-to-read dark pair blocks it', async () => {
  const f = await fixture()
  const css = `:root { --background: #ffffff; --foreground: #111111; --input-border: #767676; } .dark { --background: #101820; --foreground: #f0f0f0; }`
  const file = JSON.parse(JSON.stringify(buildImportFile({ tokens: { files: ['t.css'], result: importTokens([{ name: 't.css', text: css }]) } })))
  const imp = await (await f.call(f.alex, 'POST', '/timbre/imports', file)).json()
  const dark = imp.tokens.filter((t: any) => t.id.startsWith('dark:'))
  assert.deepEqual(dark.map((t: any) => t.id), ['dark:background', 'dark:foreground'])
  assert.equal(dark[0].name, 'Background (dark theme)')
  assert.ok(dark[0].changes)
  assert.ok(imp.contrast.some((c: any) => c.mode === 'dark'))
  assert.deepEqual(imp.blockers, [])
  // A dark foreground that cannot be read on the dark background blocks the import.
  const hard = JSON.parse(JSON.stringify(buildImportFile({ tokens: { files: ['t.css'], result: importTokens([{ name: 't.css', text: css.replace('#f0f0f0', '#202830') }]) } })))
  const bad = await (await f.call(f.alex, 'POST', '/timbre/imports', hard)).json()
  assert.ok(bad.blockers.some((b: string) => /dark theme/.test(b)))
})

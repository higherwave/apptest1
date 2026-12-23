// A team's repo and Harmonic (timbre-repos.ts, Harmonic step 3 task 5): an owner makes a token per repo, shown once and kept only as a hash; with it the
// repo downloads its rule pack, a sound pack with Harmonic's modes in its profile, and sends check results, which are refused if they carry anything
// but the command's own results.
// Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SOURCE_RULE_IDS } from '@higherwave/design-rules'
import { verifyPack } from '@higherwave/design-rules/pack'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { recordingMailer } from './mailer.js'
// @ts-expect-error a plain JavaScript script
import { basePacksText, OUT } from '../scripts/base-packs.mjs'

declare global {
  interface Response {
    json(): Promise<any>
  }
}

const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

async function fixture() {
  const { db: root } = await createDemoDatabase()
  const ws = (await root.query(`select id from core.workspaces order by created_at limit 1`)).rows[0].id as string
  const ed = (await root.query(`insert into core.users (email, display_name) values ('ed@acme.co', 'Ed Lee') returning id`)).rows[0].id as string
  await root.query(`insert into core.memberships (workspace_id, user_id, role) values ($1, $2, 'editor')`, [ws, ed])
  const as = (email?: string) => createApp({ env: { DEV_TOKEN: 's3cret', APP_URL: 'https://sf.test', ...(email ? { DEV_USER_EMAIL: email } : {}) }, getDb: () => root, mailer: recordingMailer() })
  const apps = { owner: as(), ed: as('ed@acme.co') }
  const call = async (who: keyof typeof apps, method: string, path: string, body?: unknown) => {
    const res = await apps[who].request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: res.status === 204 ? null : await res.json() }
  }
  // A repo's call: its token, no person.
  const repo = async (token: string, method: string, path: string, body?: unknown) => {
    const res = await apps.owner.request(`/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  await call('owner', 'PUT', '/timbre/preview', { enabled: true })
  return { ws, root, call, repo }
}

const results = (over: Record<string, unknown> = {}) => ({
  run: { branch: 'feature/cart', commit: 'a1b2c3d4e5f6', pullRequest: 42 },
  results: {
    pack: { name: 'Harmonic', version: 'harmonic-v1', id: 'a'.repeat(64) },
    files: 12, passed: 11, failed: 1, warned: 1,
    byRule: { 'no-raw-px': 2, 'a11y-missing-alt': 1 },
    modes: { 'no-raw-px': 'warn', 'a11y-missing-alt': 'enforce' },
    findings: [
      { rule: 'no-raw-px', mode: 'warn', file: 'src/Cart.tsx', lines: [4, 9], count: 2 },
      { rule: 'a11y-missing-alt', mode: 'enforce', file: 'src/Hero.tsx', lines: [12], count: 1 },
    ],
    ...over,
  },
})

test('an owner makes a token for one repo: shown once, kept as a hash, audited; only owners make or revoke them', async () => {
  const f = await fixture()
  assert.equal((await f.call('ed', 'POST', '/timbre/repos', { repo: 'acme/storefront' })).status, 403)
  assert.equal((await f.call('owner', 'POST', '/timbre/repos', { repo: 'not a repo' })).status, 422)
  const made = await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/storefront' })
  assert.equal(made.status, 201)
  assert.match(made.body.token, /^hrm_[A-Za-z0-9_-]{32}$/)
  assert.equal(made.body.hint, made.body.token.slice(-4))
  const kept = (await f.root.query(`select token_hash from core.timbre_repo_tokens`)).rows
  assert.equal(kept.length, 1)
  assert.notEqual(kept[0].token_hash, made.body.token, 'only the hash is kept')
  const listed = await f.call('ed', 'GET', '/timbre/repos')
  assert.deepEqual(listed.body.repos.map((r: any) => [r.repo, r.hint, 'token' in r]), [['acme/storefront', made.body.hint, false]])
  assert.equal((await f.call('ed', 'DELETE', `/timbre/repos/${made.body.id}`)).status, 403)
  assert.equal((await f.call('owner', 'DELETE', `/timbre/repos/${made.body.id}`)).status, 204)
  assert.equal((await f.call('owner', 'DELETE', `/timbre/repos/${made.body.id}`)).status, 404, 'already revoked')
  const verbs = (await f.root.query(`select verb from core.audit_log where entity = 'core.timbre_repo_tokens' order by created_at`)).rows.map((r) => r.verb)
  assert.deepEqual(verbs, ['created', 'revoked'])
  assert.equal((await f.repo(made.body.token, 'GET', '/timbre/ci/pack')).status, 401, 'a revoked token is refused')
})

test('a revoked token is listed for 30 days, an owner can remove it from the list sooner, and an active one cannot be removed', async () => {
  const f = await fixture()
  const a = (await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/one' })).body
  const b = (await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/two' })).body
  const c = (await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/three' })).body
  const names = async () => (await f.call('ed', 'GET', '/timbre/repos')).body.repos.map((r: any) => r.repo).sort()
  assert.equal((await f.call('owner', 'POST', `/timbre/repos/${a.id}/remove`)).status, 404, 'an active token cannot be removed, only revoked')
  for (const t of [a, b, c]) assert.equal((await f.call('owner', 'DELETE', `/timbre/repos/${t.id}`)).status, 204)
  assert.deepEqual(await names(), ['acme/one', 'acme/three', 'acme/two'], 'revoked tokens are listed at first')
  assert.equal((await f.call('ed', 'POST', `/timbre/repos/${a.id}/remove`)).status, 403, 'only owners remove')
  assert.equal((await f.call('owner', 'POST', `/timbre/repos/${a.id}/remove`)).status, 204)
  assert.equal((await f.call('owner', 'POST', `/timbre/repos/${a.id}/remove`)).status, 404, 'already removed')
  assert.deepEqual(await names(), ['acme/three', 'acme/two'])
  await f.root.query(`update core.timbre_repo_tokens set revoked_at = now() - interval '31 days' where id = $1`, [b.id])
  assert.deepEqual(await names(), ['acme/three'], 'after 30 days a revoked token leaves the list by itself')
  assert.equal((await f.root.query(`select 1 from core.timbre_repo_tokens`)).rows.length, 3, 'the rows stay until the 12-month clean-up')
  const verbs = (await f.root.query(`select verb from core.audit_log where entity = 'core.timbre_repo_tokens' and entity_id = $1 order by created_at`, [a.id])).rows.map((r) => r.verb)
  assert.deepEqual(verbs, ['created', 'revoked', 'removed from list'])
})

test('the pack a repo downloads is sound and carries the modes set in Harmonic', async () => {
  const f = await fixture()
  const { token } = (await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/storefront' })).body
  assert.equal((await f.repo('hrm_not-a-real-token', 'GET', '/timbre/ci/pack')).status, 401)
  assert.equal((await f.repo('s3cret', 'GET', '/timbre/ci/pack')).status, 401, 'a person’s token is not a repo token')
  await f.call('owner', 'PUT', '/timbre/rules/flags/no-inline-style', { flag: 'block' })
  const got = await f.repo(token, 'GET', '/timbre/ci/pack')
  assert.equal(got.status, 200)
  assert.deepEqual(verifyPack(got.body.manifest, got.body.files), [], 'the checker accepts it as it is')
  const profile = JSON.parse(got.body.files['profile.json'])
  assert.deepEqual(Object.keys(profile.rules).sort(), [...SOURCE_RULE_IDS].sort(), 'every rule is named')
  assert.equal(profile.rules['no-raw-px'], 'warn')
  assert.equal(profile.rules['no-inline-style'], 'enforce', 'a team may tighten a rule')
  assert.equal(profile.rules['a11y-missing-alt'], 'enforce', 'accessibility blocks by default')
  assert.equal(profile.defaultMode, 'warn')
  assert.match(got.body.manifest.version, /^harmonic-(v\d+|unreleased)$/)
  assert.ok((await f.root.query(`select last_used_at from core.timbre_repo_tokens`)).rows[0].last_used_at, 'use is recorded')

  // Harmonic switched off for the workspace: the token no longer works.
  await f.call('owner', 'PUT', '/timbre/preview', { enabled: false })
  assert.equal((await f.repo(token, 'GET', '/timbre/ci/pack')).status, 401)
})

test('a repo sends its check results; anything but the command’s results is refused', async () => {
  const f = await fixture()
  const { token } = (await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/storefront' })).body
  const sent = await f.repo(token, 'POST', '/timbre/ci/results', results())
  assert.equal(sent.status, 201)
  assert.deepEqual([sent.body.repo, sent.body.pullRequest, sent.body.pass, sent.body.enforced, sent.body.warned], ['acme/storefront', 42, false, 1, 1])
  const row = (await f.root.query(`select repo, commit_sha, findings from core.timbre_ci_runs`)).rows[0]
  assert.equal(row.commit_sha, 'a1b2c3d4e5f6')
  assert.deepEqual(row.findings.map((x: any) => x.file), ['src/Cart.tsx', 'src/Hero.tsx'])

  const withMessage = results()
  ;(withMessage.results.findings[0] as any).message = 'const pad = "12px" // the code itself'
  assert.equal((await f.repo(token, 'POST', '/timbre/ci/results', withMessage)).status, 422, 'a message would quote the code')
  assert.equal((await f.repo(token, 'POST', '/timbre/ci/results', { ...results(), source: 'x' })).status, 422)
  assert.equal((await f.repo(token, 'POST', '/timbre/ci/results', results({ findings: [{ rule: 'no-raw-px', mode: 'warn', file: '/etc/passwd', lines: [1], count: 1 }] }))).status, 422)
  assert.equal((await f.repo(token, 'POST', '/timbre/ci/results', results({ findings: [{ rule: 'no-raw-px', mode: 'warn', file: 'src/../../x', lines: [1], count: 1 }] }))).status, 422)
  assert.equal((await f.repo('hrm_nope', 'POST', '/timbre/ci/results', results())).status, 401)
  assert.equal((await f.root.query(`select count(*)::int as n from core.timbre_ci_runs`)).rows[0].n, 1)
})

test('the packs the API serves are the ones pinned in vendor/design-rules', () => {
  assert.equal(readFileSync(OUT, 'utf8'), basePacksText(), 'run: node scripts/base-packs.mjs')
})

test('the Checks tab reads the runs: newest first, findings by rule with enforced rules first, files and lines only', async () => {
  const f = await fixture()
  const { token } = (await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/storefront' })).body
  await f.repo(token, 'POST', '/timbre/ci/results', { ...results(), run: { branch: 'main', commit: 'b1b2b3b', pullRequest: null } })
  const second = (await f.repo(token, 'POST', '/timbre/ci/results', results())).body
  const list = await f.call('ed', 'GET', '/timbre/runs')
  assert.equal(list.status, 200)
  assert.deepEqual(list.body.runs.map((r: any) => r.pullRequest), [42, null], 'newest first')
  const one = await f.call('ed', 'GET', `/timbre/runs/${second.id}`)
  assert.deepEqual(one.body.rules.map((r: any) => [r.rule, r.title, r.mode, r.count]), [
    ['a11y-missing-alt', 'Images have a text alternative', 'enforce', 1],
    ['no-raw-px', 'Spacing and sizes use tokens, not px', 'warn', 2],
  ])
  assert.deepEqual(one.body.rules[1].files, [{ file: 'src/Cart.tsx', lines: [4, 9], count: 2 }])
  assert.equal((await f.call('ed', 'GET', '/timbre/runs/00000000-0000-0000-0000-000000000000')).status, 404)
  assert.equal((await f.call('ed', 'GET', '/timbre/runs/not-an-id')).status, 404)
})

test('a repo picks its design system when connected: a Carbon workspace can check a shadcn repo', async () => {
  const f = await fixture()
  const shadcn = (await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/storefront', system: 'shadcn' })).body
  const carbon = (await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/console' })).body
  assert.deepEqual([shadcn.system, carbon.system], ['shadcn', null])
  assert.equal((await f.call('owner', 'POST', '/timbre/repos', { repo: 'acme/other', system: 'bootstrap' })).status, 422)
  const a = (await f.repo(shadcn.token, 'GET', '/timbre/ci/pack')).body
  const b = (await f.repo(carbon.token, 'GET', '/timbre/ci/pack')).body
  assert.deepEqual(verifyPack(a.manifest, a.files), [])
  assert.match(JSON.parse(a.files['components.json']).allowed.map((c: any) => c.name).join(' '), /\bCard\b/, 'the shadcn starter’s components')
  assert.equal(JSON.parse(b.files['profile.json']).library.package, '@carbon/react', 'the workspace’s own system')
  assert.deepEqual(Object.keys(JSON.parse(a.files['profile.json']).rules).sort(), [...SOURCE_RULE_IDS].sort(), 'Harmonic’s modes either way')
})

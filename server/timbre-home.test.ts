// Harmonic's home page (timbre-home.ts): the release card follows where the design system stands (nothing yet, changes not released, an approval waiting on
// this person or on others, the latest version), activity is told in words, and one search finds tokens, slots, page patterns, prototypes and rules.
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
  const person = async (key: string) => {
    const id = (await root.query(`insert into core.users (email, display_name) values ($1, $2) returning id`, [`${key}@acme.co`, `${key[0].toUpperCase()}${key.slice(1)} Lee`])).rows[0].id as string
    await root.query(`insert into core.memberships (workspace_id, user_id, role) values ($1, $2, 'editor')`, [ws, id])
    return id
  }
  const ids = { ana: await person('ana'), ben: await person('ben'), cy: await person('cy') }
  const mailer = recordingMailer()
  const as = (email?: string) => createApp({ env: { DEV_TOKEN: 's3cret', APP_URL: 'https://sf.test', ...(email ? { DEV_USER_EMAIL: email } : {}) }, getDb: () => root, mailer })
  const apps = { owner: as(), ana: as('ana@acme.co'), ben: as('ben@acme.co'), cy: as('cy@acme.co') }
  const call = async (who: keyof typeof apps, method: string, path: string, body?: unknown) => {
    const res = await apps[who].request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: res.status === 204 ? null : await res.json() }
  }
  return { ids, call }
}

test('Home and search are 404 until Harmonic is on, like every Harmonic page', async () => {
  const f = await fixture()
  assert.equal((await f.call('owner', 'GET', '/timbre/home')).status, 404)
  assert.equal((await f.call('owner', 'GET', '/timbre/search?q=table')).status, 404)
})

test('the release card follows the design system: nothing yet, changes not released, waiting on you or on others, then the latest version', async () => {
  const f = await fixture()
  await f.call('owner', 'PUT', '/timbre/preview', { enabled: true })
  const home = async (who: 'owner' | 'ana' | 'ben' = 'owner') => (await f.call(who, 'GET', '/timbre/home')).body
  assert.equal((await home()).release.state, 'none')
  assert.equal((await home()).release.latest, null)

  for (const [id, value] of [['primary', '#1d4ed8'], ['radius', '4px'], ['ring', '#1e40af'], ['muted-foreground', '#334155']]) {
    assert.equal((await f.call('owner', 'PUT', `/timbre/design-system/items/${id}`, { value })).status, 200)
  }
  let h = await home()
  assert.equal(h.release.state, 'draft')
  assert.equal(h.release.changeCount, 4)
  assert.equal(h.release.changes.length, 3, 'the card lists three, and says how many in all')
  assert.deepEqual(h.release.changes[0], { id: 'primary', name: 'Primary', tier: 'free', from: '#2563eb', to: '#1d4ed8' })

  for (const [stage, who] of [['design', f.ids.ana], ['engineering', f.ids.ben], ['accessibility', f.ids.cy]] as const) {
    await f.call('owner', 'PUT', `/approval-workflows/design_system_version/stages/${stage}/reviewers`, { teamId: null, approvers: [who], backups: [] })
  }
  assert.equal((await f.call('owner', 'POST', '/timbre/design-system/release', { note: 'Brand blue' })).status, 202)
  h = await home('ben')
  assert.equal(h.release.state, 'waiting_on_you')
  assert.equal(h.release.approval.title, 'Version 1')
  assert.deepEqual(h.release.approval.stages.map((s: any) => [s.name, s.state, s.yours]), [['Design', 'open', false], ['Engineering', 'open', true], ['Accessibility', 'open', false]])
  assert.equal((await home('owner')).release.state, 'waiting', 'the owner asked, but approves no stage')

  for (const who of ['ana', 'ben', 'cy'] as const) {
    const stage = { ana: 'design', ben: 'engineering', cy: 'accessibility' }[who]
    assert.equal((await f.call(who, 'POST', '/timbre/approval/answers', { stage, outcome: 'approve' })).status, 200)
  }
  h = await home()
  assert.equal(h.release.state, 'latest')
  assert.equal(h.release.approval, null)
  assert.equal(h.release.latest.number, 1)
  assert.equal(h.release.latest.note, 'Brand blue')
  assert.equal(h.release.changeCount, 4, 'version 1 over the core release')

  // Activity, newest first, in words, each pointing to where it happened.
  const texts = h.activity.map((a: any) => a.text)
  assert.match(texts[0], /released version 1$/, 'a release made by the last approval shows above it')
  assert.ok(texts.some((t: string) => /^Ben Lee approved Version 1 for Engineering$/.test(t)), texts.join(' | '))
  assert.ok(texts.some((t: string) => /asked for approval of Version 1$/.test(t)), texts.join(' | '))
  assert.equal(h.activity[0].to, '/timbre/versions')
  assert.ok(h.activity.length <= 6)
})

test('recent prototypes are the newest three, and adding or checking one shows in activity', async () => {
  const f = await fixture()
  await f.call('owner', 'PUT', '/timbre/preview', { enabled: true })
  for (const title of ['First page', 'Second page', 'Third page', 'Fourth page']) {
    assert.equal((await f.call('owner', 'POST', '/timbre/prototypes', { title, url: `https://example.com/${title.replace(/\W/g, '')}`, product: null, pattern: null, usageNotes: null, status: 'exploring', tags: [] })).status, 201)
  }
  const h = (await f.call('owner', 'GET', '/timbre/home')).body
  assert.deepEqual(h.prototypes.map((p: any) => p.title), ['Fourth page', 'Third page', 'Second page'])
  assert.match(h.activity[0].text, /added the prototype Fourth page$/)
  assert.match(h.activity[0].to, /^\/timbre\/gallery\//)
})

test('search finds every kind by name, job or description, grouped, with a link to each', async () => {
  const f = await fixture()
  await f.call('owner', 'PUT', '/timbre/preview', { enabled: true })
  await f.call('owner', 'POST', '/timbre/prototypes', { title: 'Renewals table', url: 'https://example.com/renewals', product: null, pattern: null, usageNotes: null, status: 'exploring', tags: [] })
  const find = async (q: string) => (await f.call('owner', 'GET', `/timbre/search?q=${encodeURIComponent(q)}`)).body.results as any[]

  const table = await find('table')
  const kinds = [...new Set(table.map((r) => r.kind))]
  const order = ['slot', 'pattern', 'token', 'prototype', 'rule']
  assert.deepEqual(kinds, order.filter((k) => kinds.includes(k)), 'grouped in a fixed order')
  assert.ok(kinds.includes('slot') && kinds.includes('pattern') && kinds.includes('prototype'))
  assert.ok(table.some((r) => r.id === 'data-table' && r.to === '/timbre/system?slot=data-table'))
  assert.ok(table.some((r) => r.kind === 'prototype' && r.name === 'Renewals table' && r.to.startsWith('/timbre/gallery/')))

  const primary = (await find('primary')).find((r) => r.kind === 'token' && r.id === 'primary')
  assert.equal(primary.value, '#2563eb', 'a token carries its value in the latest version (the core, before any release)')
  assert.equal(primary.to, '/timbre/system?item=primary')

  // A job finds the slots of that job and the page patterns that use them.
  const job = await find('find and compare')
  assert.ok(job.some((r) => r.id === 'filter-rail'))
  assert.ok(job.some((r) => r.kind === 'pattern' && r.id === 'review-a-list' && r.to === '/timbre/patterns?pattern=review-a-list'))
  assert.ok((await find('contrast')).some((r) => r.kind === 'rule'))

  assert.deepEqual(await find('   '), [])
  assert.deepEqual(await find('zzzz nothing'), [])
  assert.ok((await find('a')).filter((r) => r.kind === 'token').length <= 5, 'at most five of each kind')
  assert.equal((await f.call('owner', 'GET', `/timbre/search?q=${'x'.repeat(81)}`)).status, 422)
})

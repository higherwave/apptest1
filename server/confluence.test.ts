// Send requirements to Confluence: the page content, the connection, making then updating one page, and every refusal. A stand-in answers for Confluence. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { confluenceConfig, storageFormat } from './confluence.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const JIRA = { baseUrl: 'https://acme.atlassian.net', email: 'a@acme.test', token: 'tok', projectKey: 'KAN' }

test('the page is Confluence storage format, every piece of the document escaped', () => {
  const body = storageFormat({ title: 'T', sections: [{ heading: 'Scope <b>', lines: ['R1: a < b & "c"', '<ac:structured-macro ac:name="html"/>'] }, { heading: 'Empty', lines: [] }], publishedOn: '2026-12-01', appName: 'Signal Flow', sourceUrl: 'https://x.test/p?a=1&b=2' })
  assert.match(body, /<h2>Scope &lt;b&gt;<\/h2>/)
  assert.match(body, /<p>R1: a &lt; b &amp; &quot;c&quot;<\/p>/)
  assert.ok(!body.includes('<ac:structured-macro'), 'text is never markup')
  assert.match(body, /<p>Nothing recorded\.<\/p>/)
  assert.match(body, /Published from Signal Flow on 2026-12-01\. Changes made here are replaced the next time it is sent\./)
  assert.match(body, /href="https:\/\/x\.test\/p\?a=1&amp;b=2"/)
  assert.match(storageFormat({ title: 'T', sections: [], publishedOn: null, appName: 'Signal Flow', sourceUrl: null }), /The requirements document is empty\./)
})

test('the connection borrows the Jira sign-in and needs a valid space key (and a numeric parent page, if any)', () => {
  assert.equal(confluenceConfig(null, { spaceKey: 'REQUIREMEN' }), null, 'no Jira, no Confluence')
  assert.equal(confluenceConfig(JIRA, {}), null, 'no space')
  assert.equal(confluenceConfig(JIRA, { spaceKey: 'bad key' }), null)
  assert.equal(confluenceConfig(JIRA, { spaceKey: 'REQUIREMEN', parentPageId: 'abc' }), null)
  assert.deepEqual(confluenceConfig(JIRA, { spaceKey: ' REQUIREMEN ', parentPageId: 123 }), { baseUrl: JIRA.baseUrl, email: JIRA.email, token: JIRA.token, spaceKey: 'REQUIREMEN', parentPageId: '123' })
})

type Call = { method: string; path: string; body: any; auth: string }
/** A stand-in for Confluence: one space, pages kept in memory, and switches for the things that go wrong. */
function fakeConfluence() {
  const calls: Call[] = []
  const pages = new Map<string, { id: string; title: string; version: number; status: string }>()
  const s = { titleTaken: new Set<string>(), refuse: 0, noSpace: false, down: false, nextId: 1000 }
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const u = new URL(url)
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (s.down) throw new Error('network')
    if (u.pathname.startsWith('/wiki/api/v2')) calls.push({ method, path: u.pathname + u.search, body, auth: String((init?.headers as any)?.authorization ?? '') })
    if (s.refuse) return json(s.refuse, { message: 'no' })
    if (u.pathname === '/wiki/api/v2/spaces') return json(200, { results: s.noSpace ? [] : [{ id: '55', key: 'REQUIREMEN', name: 'Requirements' }] })
    if (u.pathname === '/wiki/api/v2/pages' && method === 'POST') {
      if (s.titleTaken.has(body.title)) return json(400, { errors: [{ title: 'A page with this title already exists in the space.' }] })
      const id = String(s.nextId++)
      pages.set(id, { id, title: body.title, version: 1, status: 'current' })
      return json(200, { id, title: body.title, version: { number: 1 }, _links: { webui: `/spaces/REQUIREMEN/pages/${id}`, base: 'https://acme.atlassian.net/wiki' } })
    }
    const m = /^\/wiki\/api\/v2\/pages\/(\d+)$/.exec(u.pathname)
    if (m) {
      const p = pages.get(m[1])
      if (!p) return json(404, { message: 'not found' })
      if (method === 'GET') return json(200, { id: p.id, status: p.status, title: p.title, version: { number: p.version } })
      if (s.titleTaken.has(body.title)) return json(400, { errors: [{ title: 'A page with this title already exists in the space.' }] })
      assert.equal(body.version.number, p.version + 1, 'an update names the next version')
      p.version = body.version.number
      p.title = body.title
      return json(200, { id: p.id, title: p.title, version: { number: p.version }, _links: { webui: `/spaces/REQUIREMEN/pages/${p.id}`, base: 'https://acme.atlassian.net/wiki' } })
    }
    return json(404, {})
  }
  return { fetchImpl, calls, pages, s }
}

async function fixture(opts: { connected?: boolean; drafts?: boolean } = {}) {
  const { pglite: pg, db } = await createDemoDatabase({ drafts: opts.drafts })
  const cf = fakeConfluence()
  const env = {
    DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', JIRA_BASE_URL: JIRA.baseUrl, JIRA_EMAIL: JIRA.email, JIRA_API_TOKEN: JIRA.token, JIRA_PROJECT_KEY: JIRA.projectKey,
    ...(opts.connected === false ? {} : { CONFLUENCE_SPACE_KEY: 'REQUIREMEN' }),
  }
  const app = createApp({ env, getDb: () => db, jiraFetch: cf.fetchImpl as any })
  const call = (method: string, path: string, body?: unknown, who = app) => who.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const specId = ((await pg.query<any>(`select id from delivery.specs ${opts.drafts ? '' : `where status = 'published'`} limit 1`)).rows[0] as { id: string }).id
  return { pg, db, cf, env, app, call, specId }
}

test('the first send makes the page in the space with the Jira sign-in; the second updates the same page; both are recorded and audited', async () => {
  const f = await fixture()
  const state = await (await f.call('GET', `/specs/${f.specId}/confluence`)).json()
  assert.deepEqual({ ...state, page: null }, { connected: true, siteUrl: JIRA.baseUrl, spaceKey: 'REQUIREMEN', parentPageId: null, page: null })
  assert.equal(state.page, null, 'nothing sent yet')

  const first = await f.call('POST', `/specs/${f.specId}/confluence`)
  assert.equal(first.status, 200)
  const one = await first.json()
  assert.equal(one.created, true)
  assert.equal(one.version, 1)
  assert.equal(one.spaceKey, 'REQUIREMEN')
  assert.match(one.url, /^https:\/\/acme\.atlassian\.net\/wiki\/spaces\/REQUIREMEN\/pages\/\d+$/)
  const made = f.cf.calls.find((c) => c.method === 'POST' && c.path === '/wiki/api/v2/pages')!
  assert.equal(made.body.spaceId, '55')
  assert.equal(made.body.body.representation, 'storage')
  assert.equal(made.body.status, 'current')
  assert.equal(made.auth, `Basic ${Buffer.from(`${JIRA.email}:${JIRA.token}`).toString('base64')}`, 'the Jira sign-in is the Confluence sign-in')
  assert.match(made.body.body.value, /<h2>/)

  const second = await (await f.call('POST', `/specs/${f.specId}/confluence`)).json()
  assert.equal(second.created, false)
  assert.equal(second.version, 2)
  assert.equal(second.url, one.url, 'the same page')
  assert.equal(second.sends, 2)
  assert.equal(f.cf.pages.size, 1, 'no second page')
  assert.equal((await f.pg.query<any>(`select count(*)::int as n from delivery.confluence_pages`)).rows[0].n, 1)
  assert.deepEqual((await f.pg.query<any>(`select verb from core.audit_log where entity = 'delivery.confluence_pages' order by created_at`)).rows.map((r: any) => r.verb), ['sent', 'resent'])
  const after = await (await f.call('GET', `/specs/${f.specId}/confluence`)).json()
  assert.equal(after.page.version, 2)
  assert.equal(after.page.url, one.url)
})

test('a page deleted in Confluence is made again, and a title another page holds is made unique', async () => {
  const f = await fixture()
  await f.call('POST', `/specs/${f.specId}/confluence`)
  f.cf.pages.clear() // deleted in Confluence
  const again = await (await f.call('POST', `/specs/${f.specId}/confluence`)).json()
  assert.equal(again.created, true, 'made again')
  assert.equal((await f.pg.query<any>(`select count(*)::int as n from delivery.confluence_pages`)).rows[0].n, 1, 'still one record for the document')

  const g = await fixture()
  const title = (await (await g.call('GET', `/specs/${g.specId}`)).json()).projectName + ': requirements'
  g.cf.s.titleTaken.add(title)
  const made = await (await g.call('POST', `/specs/${g.specId}/confluence`)).json()
  assert.equal(made.title, `${title} (2)`)
})

test('a draft is not sent, a viewer cannot send, an unconnected workspace says so, and the demo visitor gets a preview only', async () => {
  const d = await fixture({ drafts: true })
  const draft = await d.call('POST', `/specs/${d.specId}/confluence`)
  assert.equal(draft.status, 409)
  assert.equal((await draft.json()).error.code, 'not_published')
  assert.equal(d.cf.calls.filter((c) => c.method !== 'GET').length, 0, 'nothing was sent')

  const f = await fixture()
  const sam = createApp({ env: { DEV_TOKEN: 's3cret', DEV_USER_EMAIL: 'sam@demo.signalflow.example', BETTER_AUTH_URL: 'https://app.example.test', JIRA_BASE_URL: JIRA.baseUrl, JIRA_EMAIL: JIRA.email, JIRA_API_TOKEN: JIRA.token, JIRA_PROJECT_KEY: 'KAN', CONFLUENCE_SPACE_KEY: 'REQUIREMEN' }, getDb: () => f.db, jiraFetch: f.cf.fetchImpl as any })
  assert.equal((await f.call('POST', `/specs/${f.specId}/confluence`, undefined, sam)).status, 403)

  const n = await fixture({ connected: false })
  const state = await (await n.call('GET', `/specs/${n.specId}/confluence`)).json()
  assert.equal(state.connected, false)
  const refused = await n.call('POST', `/specs/${n.specId}/confluence`)
  assert.equal(refused.status, 409)
  assert.equal((await refused.json()).error.code, 'not_connected')

  const slug = ((await f.pg.query<any>('select slug from core.workspaces limit 1')).rows[0] as { slug: string }).slug
  const visitor = createApp({ env: { DEV_TOKEN: 's3cret', WORKSPACE_SLUG: slug, BETTER_AUTH_URL: 'https://app.example.test', JIRA_BASE_URL: JIRA.baseUrl, JIRA_EMAIL: JIRA.email, JIRA_API_TOKEN: JIRA.token, JIRA_PROJECT_KEY: 'KAN', CONFLUENCE_SPACE_KEY: 'REQUIREMEN', PUBLIC_VIEW: 'true' }, getDb: () => f.db, jiraFetch: f.cf.fetchImpl as any })
  const v = await visitor.request(`/api/v1/specs/${f.specId}/confluence`)
  assert.equal(v.status, 200)
  assert.equal((await v.json()).connected, false, 'the read-only visitor sees the preview')
  assert.equal((await visitor.request(`/api/v1/specs/${f.specId}/confluence`, { method: 'POST' })).status, 401, 'and cannot send')
})

test('what Confluence refuses is said plainly: bad sign-in, no such space, no permission, unreachable', async () => {
  const code = async (set: (cf: ReturnType<typeof fakeConfluence>) => void) => {
    const f = await fixture()
    set(f.cf)
    const r = await f.call('POST', `/specs/${f.specId}/confluence`)
    assert.equal(r.status, 502)
    return (await r.json()).error.code
  }
  assert.equal(await code((cf) => (cf.s.refuse = 401)), 'confluence_refused')
  assert.equal(await code((cf) => (cf.s.refuse = 403)), 'confluence_forbidden')
  assert.equal(await code((cf) => (cf.s.noSpace = true)), 'confluence_no_space')
  assert.equal(await code((cf) => (cf.s.down = true)), 'confluence_unreachable')
  const f = await fixture()
  f.cf.s.refuse = 401
  await f.call('POST', `/specs/${f.specId}/confluence`)
  assert.equal((await f.pg.query<any>(`select count(*)::int as n from delivery.confluence_pages`)).rows[0].n, 0, 'a failed send records nothing')
})

test('an owner chooses the space in Settings: it is tried first, needs Jira, shows in the connections, and disconnecting falls back to the deployment', async () => {
  const f = await fixture({ connected: false })
  const status = async () => (await (await f.call('GET', '/connections')).json()).confluence
  assert.deepEqual(await status(), { connected: false, source: 'none', spaceKey: null, parentPageId: null })
  assert.equal((await f.call('PUT', '/connections/confluence', { spaceKey: 'bad key' })).status, 422)
  assert.equal((await f.call('PUT', '/connections/confluence', { spaceKey: 'REQUIREMEN', parentPageId: 'abc' })).status, 422)
  f.cf.s.noSpace = true
  const none = await f.call('PUT', '/connections/confluence', { spaceKey: 'NOPE' })
  assert.equal(none.status, 422)
  assert.match((await none.json()).error.message, /no space with the key NOPE/)
  f.cf.s.noSpace = false
  assert.equal((await status()).connected, false, 'nothing stored after a refusal')

  const ok = await f.call('PUT', '/connections/confluence', { spaceKey: 'REQUIREMEN', parentPageId: null })
  assert.equal(ok.status, 200)
  assert.deepEqual((await ok.json()).confluence, { connected: true, source: 'own', spaceKey: 'REQUIREMEN', parentPageId: null })
  const sent = await f.call('POST', `/specs/${f.specId}/confluence`)
  assert.equal(sent.status, 200, 'sending works at once')
  assert.deepEqual((await f.pg.query<any>(`select verb, after from core.audit_log where entity = 'core.workspace_integrations' order by created_at`)).rows.map((r: any) => r.verb), ['connected'])

  const gone = await (await f.call('DELETE', '/connections/confluence')).json()
  assert.equal(gone.confluence.connected, false)
  const again = await f.call('POST', `/specs/${f.specId}/confluence`)
  assert.equal(again.status, 409)
})

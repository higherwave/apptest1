// Harmonic Current work, slice 12: the hosted MCP server for web and desktop Claude. A claude.ai-style connection end to end (client made by an owner,
// consent, PKCE code exchange, refresh, tool calls), and every way in that must be refused.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { MemoryStore } from './current-work-store.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const auth = { authorization: 'Bearer s3cret' }
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const b64 = (b: Buffer) => b.toString('base64url')

async function setup() {
  const { db } = await createDemoDatabase()
  const store = new MemoryStore()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', CURRENT_WORK_PREVIEW_URL: 'https://previews.example.test', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => db, currentWorkStore: store, timbreCheck: null })
  const owner = as()
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) =>
    app.request(`/api/v1${path}`, { method, headers: body === undefined ? auth : { ...auth, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  await call(owner, 'PUT', '/timbre/preview', { enabled: true })
  return { db, owner, alex: as('alex'), sam: as('sam'), call }
}
const pkce = () => { const verifier = b64(randomBytes(32)); return { verifier, challenge: b64(createHash('sha256').update(verifier).digest()) } }
const form = (o: Record<string, string>) => new URLSearchParams(o).toString()

/** Runs the whole connection as `who` and returns the tokens. */
async function connect(t: Awaited<ReturnType<typeof setup>>, who: any, client: { clientId: string; clientSecret: string }) {
  const { verifier, challenge } = pkce()
  const allowed = await t.call(who, 'POST', '/mcp/authorize', { clientId: client.clientId, redirectUri: REDIRECT, codeChallenge: challenge, codeChallengeMethod: 'S256', state: 'xyz', decision: 'allow' })
  assert.equal(allowed.status, 200, await allowed.clone().text())
  const to = new URL((await allowed.json()).redirectTo)
  assert.equal(to.origin + to.pathname, REDIRECT)
  assert.equal(to.searchParams.get('state'), 'xyz')
  const code = to.searchParams.get('code')!
  const token = await who.request('/api/v1/mcp/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', client_id: client.clientId, client_secret: client.clientSecret, code, redirect_uri: REDIRECT, code_verifier: verifier }) })
  return { code, verifier, token, tokens: token.status === 200 ? await token.json() : null }
}
const rpc = (app: any, access: string, method: string, params: unknown = {}, id = 1) =>
  app.request('/api/v1/mcp', { method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })

test('an owner makes the connector; a person allows it; claude.ai exchanges the code and the tools answer from the workspace\'s own pack', async () => {
  const t = await setup()
  assert.equal((await t.call(t.alex, 'POST', '/mcp/clients', { label: 'Design team' })).status, 403, 'only an owner makes one')
  const made = await t.call(t.owner, 'POST', '/mcp/clients', { label: 'Design team' })
  assert.equal(made.status, 201)
  const client = await made.json()
  assert.match(client.clientId, /^hmc_/)
  assert.match(client.clientSecret, /^hms_/)
  const listed = (await (await t.call(t.owner, 'GET', '/mcp/clients')).json()).clients
  assert.deepEqual(listed.map((c: any) => [c.label, c.connections, 'clientSecret' in c]), [['Design team', 0, false]], 'the secret is never listed')

  assert.equal((await t.call(t.sam, 'GET', `/mcp/authorize?client_id=${client.clientId}&redirect_uri=${encodeURIComponent(REDIRECT)}`)).status, 200, 'a viewer may connect: it reads only')
  const info = await (await t.call(t.alex, 'GET', `/mcp/authorize?client_id=${client.clientId}&redirect_uri=${encodeURIComponent(REDIRECT)}`)).json()
  assert.equal(info.connector, 'Design team')

  const c = await connect(t, t.alex, client)
  assert.equal(c.token.status, 200)
  assert.match(c.tokens.access_token, /^hma_/)
  assert.deepEqual([c.tokens.token_type, c.tokens.expires_in], ['Bearer', 3600])

  const init = await rpc(t.owner, c.tokens.access_token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude', version: '1' } })
  assert.equal(init.status, 200, await init.clone().text())
  const list = await rpc(t.owner, c.tokens.access_token, 'tools/list', {}, 2)
  const text = await list.text()
  for (const name of ['list_design_tokens', 'search_patterns', 'validate_page', 'list_slots']) assert.ok(text.includes(name), name)
  assert.ok(!text.includes('register_pattern'), 'the registry write tool is never offered here')
  const call = await rpc(t.owner, c.tokens.access_token, 'tools/call', { name: 'get_design_system_profile', arguments: {} }, 3)
  assert.equal(call.status, 200)
  assert.match(await call.text(), /library|profile|name/i)
  assert.equal((await (await t.call(t.owner, 'GET', '/mcp/clients')).json()).clients[0].connections, 1)
  const log = (await t.db.query(`select verb from core.audit_log where entity = 'core.mcp_clients' order by created_at`)).rows.map((r: any) => r.verb)
  assert.deepEqual(log, ['connector_created', 'connector_allowed'])
})

test('only claude.ai\'s redirect addresses are accepted: Claude Code\'s localhost one, a look-alike and an open redirect are refused', async () => {
  const t = await setup()
  const client = await (await t.call(t.owner, 'POST', '/mcp/clients', {})).json()
  const { challenge } = pkce()
  for (const bad of ['http://localhost:54321/callback', 'http://127.0.0.1:8080/cb', 'https://claude.ai.evil.example/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback/../x', 'https://evil.example/']) {
    const r = await t.call(t.alex, 'POST', '/mcp/authorize', { clientId: client.clientId, redirectUri: bad, codeChallenge: challenge, codeChallengeMethod: 'S256', decision: 'allow' })
    assert.equal(r.status, 422, bad)
    assert.equal((await r.json()).error.code, 'redirect_not_allowed')
    assert.equal((await t.call(t.alex, 'GET', `/mcp/authorize?client_id=${client.clientId}&redirect_uri=${encodeURIComponent(bad)}`)).status, 422)
  }
  // The list can be set by a deployment, for another web address of Claude's.
  const other = createApp({ env: { DEV_TOKEN: 's3cret', MCP_REDIRECT_URIS: 'https://claude.example/cb' }, getDb: () => t.db, currentWorkStore: new MemoryStore(), timbreCheck: null })
  assert.equal((await t.call(other, 'POST', '/mcp/authorize', { clientId: client.clientId, redirectUri: 'https://claude.example/cb', codeChallenge: challenge, codeChallengeMethod: 'S256', decision: 'allow' })).status, 200)
  assert.equal((await t.call(other, 'POST', '/mcp/authorize', { clientId: client.clientId, redirectUri: REDIRECT, codeChallenge: challenge, codeChallengeMethod: 'S256', decision: 'allow' })).status, 422)
})

test('the code exchange is strict: PKCE must match, a code works once, secrets must be right, and a plain challenge is refused', async () => {
  const t = await setup()
  const client = await (await t.call(t.owner, 'POST', '/mcp/clients', {})).json()
  const { challenge } = pkce()
  const plain = await t.call(t.alex, 'POST', '/mcp/authorize', { clientId: client.clientId, redirectUri: REDIRECT, codeChallenge: 'a'.repeat(43), codeChallengeMethod: 'plain', decision: 'allow' })
  assert.equal(plain.status, 422)
  assert.equal((await t.call(t.alex, 'POST', '/mcp/authorize', { clientId: 'hmc_nope', redirectUri: REDIRECT, codeChallenge: challenge, codeChallengeMethod: 'S256', decision: 'allow' })).status, 422)
  const denied = await (await t.call(t.alex, 'POST', '/mcp/authorize', { clientId: client.clientId, redirectUri: REDIRECT, codeChallenge: challenge, codeChallengeMethod: 'S256', state: 's', decision: 'deny' })).json()
  assert.match(denied.redirectTo, /error=access_denied/)
  assert.ok(!denied.redirectTo.includes('code='))

  const ok = await connect(t, t.alex, client)
  assert.equal(ok.token.status, 200)
  const again = await t.alex.request('/api/v1/mcp/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', client_id: client.clientId, client_secret: client.clientSecret, code: ok.code, redirect_uri: REDIRECT, code_verifier: ok.verifier }) })
  assert.equal(again.status, 400, 'a code is used once')
  assert.equal((await again.json()).error, 'invalid_grant')

  const fresh = async () => {
    const p = pkce()
    const r = await (await t.call(t.alex, 'POST', '/mcp/authorize', { clientId: client.clientId, redirectUri: REDIRECT, codeChallenge: p.challenge, codeChallengeMethod: 'S256', decision: 'allow' })).json()
    return { code: new URL(r.redirectTo).searchParams.get('code')!, verifier: p.verifier }
  }
  const exchange = (o: Record<string, string>) => t.alex.request('/api/v1/mcp/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: REDIRECT, ...o }) })
  const a = await fresh()
  assert.equal((await exchange({ code: a.code, code_verifier: 'wrong'.repeat(10) })).status, 400, 'the verifier must match')
  const b = await fresh()
  assert.equal((await exchange({ code: b.code, code_verifier: b.verifier, client_secret: 'hms_wrong' })).status, 401, 'the secret must match')
  const c2 = await fresh()
  assert.equal((await exchange({ code: c2.code, code_verifier: c2.verifier, redirect_uri: 'https://claude.com/api/mcp/auth_callback' })).status, 400, 'the redirect address must match')
  const other = await (await t.call(t.owner, 'POST', '/mcp/clients', {})).json()
  const d = await fresh()
  const wrongClient = await exchange({ code: d.code, code_verifier: d.verifier, client_id: other.clientId, client_secret: other.clientSecret })
  assert.equal(wrongClient.status, 400, 'a code belongs to the client it was made for')
  const basic = await fresh()
  const viaBasic = await t.alex.request('/api/v1/mcp/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString('base64')}` }, body: form({ grant_type: 'authorization_code', code: basic.code, redirect_uri: REDIRECT, code_verifier: basic.verifier }) })
  assert.equal(viaBasic.status, 200, 'client_secret_basic works too')
  assert.equal((await t.alex.request('/api/v1/mcp/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'password', client_id: client.clientId, client_secret: client.clientSecret }) })).status, 400)
})

test('refresh replaces the pair; revoking the connector, or losing access to Harmonic, ends a connection at once; no token and a publish token get nothing', async () => {
  const t = await setup()
  const client = await (await t.call(t.owner, 'POST', '/mcp/clients', {})).json()
  const c = await connect(t, t.alex, client)
  const refreshed = await t.alex.request('/api/v1/mcp/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'refresh_token', client_id: client.clientId, client_secret: client.clientSecret, refresh_token: c.tokens.refresh_token }) })
  assert.equal(refreshed.status, 200)
  const next = await refreshed.json()
  assert.notEqual(next.access_token, c.tokens.access_token)
  assert.equal((await rpc(t.owner, c.tokens.access_token, 'tools/list')).status, 401, 'the old access token stopped')
  const reuse = await t.alex.request('/api/v1/mcp/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'refresh_token', client_id: client.clientId, client_secret: client.clientSecret, refresh_token: c.tokens.refresh_token }) })
  assert.equal(reuse.status, 400, 'a refresh token works once')
  assert.equal((await rpc(t.owner, next.access_token, 'tools/list')).status, 200)

  const none = await t.owner.request('/api/v1/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.equal(none.status, 401)
  assert.match(none.headers.get('www-authenticate') ?? '', /resource_metadata="https?:\/\/[^"]+\/\.well-known\/oauth-protected-resource\/api\/v1\/mcp"/)
  assert.equal((await rpc(t.owner, 'hma_madeup', 'tools/list')).status, 401)
  assert.equal((await rpc(t.owner, 'hcw_publishtoken', 'tools/list')).status, 401, 'a publish token is not an MCP token')

  // Harmonic switched off for the workspace: the connection stops, though the token has not expired.
  await t.call(t.owner, 'PUT', '/timbre/preview', { enabled: false })
  assert.equal((await rpc(t.owner, next.access_token, 'tools/list')).status, 403)
  await t.call(t.owner, 'PUT', '/timbre/preview', { enabled: true })
  assert.equal((await rpc(t.owner, next.access_token, 'tools/list')).status, 200)

  const id = (await (await t.call(t.owner, 'GET', '/mcp/clients')).json()).clients[0].id
  assert.equal((await t.call(t.alex, 'DELETE', `/mcp/clients/${id}`)).status, 403)
  assert.equal((await t.call(t.owner, 'DELETE', `/mcp/clients/${id}`)).status, 204)
  assert.equal((await rpc(t.owner, next.access_token, 'tools/list')).status, 401, 'revoking the connector ends its connections')
  assert.equal((await t.call(t.alex, 'POST', '/mcp/authorize', { clientId: client.clientId, redirectUri: REDIRECT, codeChallenge: pkce().challenge, codeChallengeMethod: 'S256', decision: 'allow' })).status, 422)
  const log = (await t.db.query(`select verb from core.audit_log where entity = 'core.mcp_clients' order by created_at`)).rows.map((r: any) => r.verb)
  assert.ok(log.includes('connector_revoked'))
})

test('the discovery documents name the server, the authorization server and PKCE, and offer no open registration', async () => {
  const t = await setup()
  const prm = await t.owner.request('https://acme.example.test/.well-known/oauth-protected-resource/api/v1/mcp')
  assert.equal(prm.status, 200)
  const p = await prm.json()
  assert.deepEqual([p.resource, p.authorization_servers], ['https://acme.example.test/api/v1/mcp', ['https://acme.example.test']])
  const as = await (await t.owner.request('https://acme.example.test/.well-known/oauth-authorization-server')).json()
  assert.deepEqual([as.authorization_endpoint, as.token_endpoint, as.code_challenge_methods_supported], ['https://acme.example.test/connect/authorize', 'https://acme.example.test/api/v1/mcp/token', ['S256']])
  assert.equal('registration_endpoint' in as, false, 'only an owner makes a client')
  assert.equal((await t.owner.request('https://acme.example.test/.well-known/oauth-protected-resource')).status, 200)
})

// The tool's answer as Claude reads it.
async function publishCall(t: Awaited<ReturnType<typeof setup>>, access: string, args: Record<string, unknown>, tool = 'publish_design') {
  const res = await rpc(t.owner, access, 'tools/call', { name: tool, arguments: args }, 9)
  assert.equal(res.status, 200)
  const body = await res.text()
  const json = JSON.parse(body.startsWith('{') ? body : body.split('\n').find((l: string) => l.startsWith('data:'))!.slice(5))
  return { text: json.result.content[0].text as string, isError: !!json.result.isError }
}
const PAGE = [{ path: 'index.html', content: '<link rel="stylesheet" href="https://cdn.example.com/x.css"><h1>Checkout</h1>' }]

test('publish_design: a new design as the person; a used name is asked about before a version is added', async () => {
  const t = await setup()
  const client = await (await t.call(t.owner, 'POST', '/mcp/clients', {})).json()
  const access = (await connect(t, t.alex, client)).tokens.access_token
  const first = await publishCall(t, access, { name: '  Checkout ', files: PAGE, note: 'First pass' })
  assert.match(first.text, /^Published "Checkout", version 1\. Open it: .*\/timbre\/work\/[0-9a-f-]{36}/)
  assert.match(first.text, /will be missing: https:\/\/cdn\.example\.com\/x\.css/)

  const ask = await publishCall(t, access, { name: 'CHECKOUT', files: PAGE })
  assert.equal(ask.isError, false)
  assert.match(ask.text, /Not published yet\. "Checkout" is already in Current work\./)
  assert.match(ask.text, /Ask the person: add this as version 2 of "Checkout" \(owner .+\)\?/)
  assert.match((await publishCall(t, access, { name: 'Checkout', files: PAGE, add_version: 7 })).text, /Not published yet/, 'a yes is for one version number')
  assert.match((await publishCall(t, access, { name: 'Checkout', files: PAGE, add_version: 2 })).text, /Published "Checkout", version 2/)

  const designs = (await (await t.call(t.owner, 'GET', '/current-work/designs')).json()).designs
  assert.deepEqual(designs.map((d: any) => [d.name, d.latestVersion]), [['Checkout', 2]])
  const refused = await publishCall(t, access, { name: 'Other', files: [{ path: 'page.html', content: 'x' }] })
  assert.ok(refused.isError)
  assert.match(refused.text, /needs an index\.html/)
})

test('publish_design: refused for a viewer, and for a connection allowed before publishing was on the consent page', async () => {
  const t = await setup()
  const client = await (await t.call(t.owner, 'POST', '/mcp/clients', {})).json()
  const viewer = (await connect(t, t.sam, client)).tokens.access_token
  assert.match((await publishCall(t, viewer, { name: 'A', files: PAGE })).text, /you can view Harmonic but not change it/)

  const old = (await connect(t, t.alex, client)).tokens
  await t.db.query('update core.mcp_tokens set can_publish = false')
  const r = await publishCall(t, old.access_token, { name: 'A', files: PAGE })
  assert.ok(r.isError)
  assert.match(r.text, /connect it again/)
  // Refreshing does not add the permission.
  const fresh = await t.owner.request('/api/v1/mcp/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'refresh_token', client_id: client.clientId, client_secret: client.clientSecret, refresh_token: old.refresh_token }) })
  const next = await fresh.json()
  assert.equal(next.scope, 'design-system:read')
  assert.match((await publishCall(t, next.access_token, { name: 'A', files: PAGE })).text, /connect it again/)
  assert.equal((await (await t.call(t.owner, 'GET', '/current-work/designs')).json()).designs.length, 0)
})

test('check_design and publish_design: a Block in the files is refused with the fix, Claude can fix it and retry, nothing is stored', async () => {
  const t = await setup()
  const client = await (await t.call(t.owner, 'POST', '/mcp/clients', {})).json()
  const access = (await connect(t, t.alex, client)).tokens.access_token
  const bad = [{ path: 'index.html', content: '<!doctype html><html><body><main><h1>Hi</h1><img src="a.png"></main></body></html>' }]
  const good = [{ path: 'index.html', content: '<!doctype html><html lang="en"><body><main><h1>Hi</h1><img src="a.png" alt="A product photo"></main></body></html>' }]
  const checked = await publishCall(t, access, { files: bad }, 'check_design')
  assert.match(checked.text, /Would be refused/)
  assert.match(checked.text, /Images have a text alternative/)
  assert.match(checked.text, /The page says what language it is in/)
  assert.match(checked.text, /Nothing was stored/)
  const refused = await publishCall(t, access, { name: 'Hero', files: bad })
  assert.ok(refused.isError)
  assert.match(refused.text, /^Not published: .*To fix:/s)
  assert.equal((await (await t.call(t.owner, 'GET', '/current-work/designs')).json()).designs.length, 0)
  assert.match((await publishCall(t, access, { files: good }, 'check_design')).text, /Nothing in the files would stop a publish/)
  assert.match((await publishCall(t, access, { name: 'Hero', files: good })).text, /^Published "Hero"/)
})

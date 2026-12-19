// The pinned design rules: the copy is the one recorded in SOURCE.json, the pack verifies, it works with no other checkout, and it still
// catches what the design system forbids.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { optionsFromProfile, validatePage } from '@higherwave/design-rules'
import { readPack } from '@higherwave/design-rules/pack'
import { run } from '@higherwave/design-rules-cli'

const dir = join(import.meta.dirname, '..', 'vendor', 'design-rules')
const source = JSON.parse(readFileSync(join(dir, 'SOURCE.json'), 'utf8'))
const pack = readPack(join(dir, 'pack')) // throws if the pack is not exactly what was built
const allowed = pack.components.allowed.map((c) => c.name)
const appRoot = join(import.meta.dirname, '..')

test('the pinned files are exactly what SOURCE.json says, so a hand edit is caught', () => {
  assert.ok(source.repo && source.commit, 'SOURCE.json names the repo and the commit the copy came from')
  assert.equal(source.pack.id, pack.manifest.id, 'SOURCE.json names the pack that is pinned')
  for (const [file, meta] of Object.entries(source.files)) {
    const hash = createHash('sha256').update(readFileSync(join(dir, file), 'utf8')).digest('hex')
    assert.equal(hash, meta.sha256, `${file} was edited by hand: change it upstream and run npm run rules:sync`)
  }
})

test('the allowlist has the components the app uses', () => {
  for (const c of ['Button', 'Modal', 'Tag', 'ProgressBar', 'InlineNotification']) assert.ok(allowed.includes(c), `${c} is allowed`)
})

test('the validator passes a clean page and flags raw colors, inline styles, raw px and raw elements', () => {
  const clean = `import { Button } from '@carbon/react'\nexport const A = () => <Button kind="ghost">Go</Button>\n`
  assert.deepEqual(validatePage(clean, { allowedComponents: allowed }).violations, [])
  const bad = `import { Button } from '@carbon/react'\nexport const A = () => <div style={{ color: '#aa2d00', width: '12px' }}><button>Go</button></div>\n`
  assert.equal(validatePage(bad, { allowedComponents: allowed }).pass, true, 'these rules warn by default; a team tightens them')
  const r = validatePage(bad, { allowedComponents: allowed, defaultMode: 'enforce' })
  assert.equal(r.pass, false)
  const rules = new Set(r.violations.map((v) => v.rule))
  assert.ok(rules.size >= 3, `several rules fire: ${[...rules].join(', ')}`)
})

test('the type roles in the registry are exactly the roles the role() mixin knows, and the validator rejects any other', () => {
  const registry = pack.tokens.airtable.type.roles.map((r) => r.token)
  const mixin = [...readFileSync(join(import.meta.dirname, '..', 'src', 'tokens.scss'), 'utf8').matchAll(/\$name == '([a-z0-9-]+)'/g)].map((m) => m[1])
  assert.deepEqual([...registry].sort(), [...mixin].sort(), 'src/tokens.scss and the registry list different roles: change both together')
  const r = validatePage(`.a { @include tokens.role('body-xl'); }`, { typeRoles: registry })
  assert.deepEqual(r.violations.map((v) => v.rule), ['type-role-unknown'])
  assert.deepEqual(validatePage(`.a { @include tokens.role('body-md'); }`, { typeRoles: registry }).violations, [])
})

// A mistyped token inside var() with a fallback never fails: the fallback quietly wins. Every --at-* a page uses must be defined,
// except those the page sets itself while it runs.
const SET_BY_SCRIPT = new Set(['--at-banner', '--at-error-banner', '--at-content-pad', '--at-bar-inset', '--at-banner-start']) // --at-banner-start: RailLayout sets it on the page root to where the spend and problem bars begin, beside the rail and the page panel. --at-error-banner: the problem bar (ProblemBanner) sets it to its height, 0 when it is not showing. --at-banner: AppShell sets it to the height of the spend alert, 0 when there is none. --at-content-pad: the page's padding, set in AppShell.module.scss and reached back through by the title area. --at-bar-inset: where the page's column starts, set on the stage in AppShell.module.scss for a project and for Settings, so the title bar and the step menu start in line with it
test('every --at-* token used in src is defined in theme.scss, _repoints.scss or tokens.scss (or set by a script on purpose)', () => {
  const src = join(import.meta.dirname, '..', 'src')
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))
  const files = walk(src).filter((f) => /\.(scss|tsx)$/.test(f))
  const defined = new Set()
  for (const f of ['theme.scss', '_repoints.scss', 'tokens.scss']) for (const m of readFileSync(join(src, f), 'utf8').matchAll(/(--at-[a-z0-9-]+)\s*:/g)) defined.add(m[1])
  const undefinedUses = []
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/var\((--at-[a-z0-9-]+)/g)) if (!defined.has(m[1]) && !SET_BY_SCRIPT.has(m[1])) undefinedUses.push(`${f.slice(src.length + 1)}: ${m[1]}`)
  assert.deepEqual(undefinedUses, [], 'these tokens do not exist: fix the name or add the token (theme.scss and the registry together)')
})

test('the app’s own restrictions only restrict: real components, each with a reason, none that the profile already restricts', () => {
  const config = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'design-rules.config.json'), 'utf8'))
  const profile = pack.profile
  assert.ok(Array.isArray(config.restricted))
  for (const r of config.restricted) {
    assert.ok(allowed.includes(r.name), `${r.name} is restricted here but is not a component in the list`)
    assert.ok(r.reason, `${r.name} needs a reason`)
    assert.ok(!(profile.components?.restricted ?? []).some((p) => p.name === r.name), `${r.name} is already restricted by the profile`)
  }
  const options = optionsFromProfile(profile, pack.components, pack.tokens, config)
  assert.equal(options.importFrom, '@carbon/react')
  assert.deepEqual(validatePage(`import { Tabs, TabList, Tab, DataTable, Table, TableCell } from '@carbon/react'`, options).violations, [], 'tabs and tables are allowed')
})

test('validate:pages (the design-rules command) runs from the pinned pack alone and passes src/', () => {
  const r = run(['check'], appRoot)
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, new RegExp(`Rules: .* \\(pack ${pack.manifest.id.slice(0, 12)}\\)`))
  assert.match(r.out, /(\d+) of \1 files pass/)
})

test('the design-rules command fails a page that breaks the rules, and its JSON names rules and lines, never the code', () => {
  const dir = mkdtempSync(join(tmpdir(), 'design-rules-planted-'))
  writeFileSync(join(dir, 'Planted.tsx'), `export const P = () => <div style={{ color: '#aa2d00' }}>Quarterly numbers</div>\n`)
  const r = run(['check', dir, '--json'], appRoot)
  assert.equal(r.code, 1)
  const out = JSON.parse(r.out)
  const rules = out.findings.map((f) => f.rule)
  for (const rule of ['no-inline-hex-colors', 'no-inline-style']) assert.ok(rules.includes(rule), `${rule} fires`)
  assert.ok(out.findings.some((f) => f.rule === 'no-inline-hex-colors' && f.lines[0] === 1))
  for (const secret of ['#aa2d00', 'Quarterly numbers']) assert.ok(!r.out.includes(secret), `the JSON output carries "${secret}"`)
})

test('the local MCP server in .mcp.json starts from the pinned pack and serves the read and validate tools, nothing that writes', async () => {
  const server = JSON.parse(readFileSync(join(appRoot, '.mcp.json'), 'utf8')).mcpServers['design-rules']
  const child = spawn(server.command, server.args, { cwd: appRoot, stdio: ['pipe', 'pipe', 'pipe'] })
  let buffer = ''
  let stderr = ''
  const waiting = new Map()
  child.stderr.on('data', (d) => { stderr += d })
  child.stdout.on('data', (d) => {
    buffer += d
    let i
    while ((i = buffer.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buffer.slice(0, i))
      buffer = buffer.slice(i + 1)
      waiting.get(msg.id)?.(msg)
    }
  })
  let next = 0
  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next
    const timer = setTimeout(() => reject(new Error(`no answer to ${method}: ${stderr}`)), 15_000)
    waiting.set(id, (msg) => { clearTimeout(timer); resolve(msg.result) })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
  try {
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    const { tools } = await request('tools/list')
    assert.deepEqual(tools.map((t) => t.name), ['list_design_tokens', 'get_design_system_profile', 'list_components', 'search_patterns', 'get_pattern', 'list_slots', 'get_slot', 'list_page_patterns', 'get_page_pattern', 'validate_page'])
    const result = await request('tools/call', { name: 'validate_page', arguments: { code: `const A = () => <div style={{ color: '#ff0000' }} />` } })
    assert.equal(JSON.parse(result.content[0].text).pass, false)
    assert.match(stderr, new RegExp(`pack ${pack.manifest.id.slice(0, 12)}`))
  } finally {
    child.kill()
  }
})

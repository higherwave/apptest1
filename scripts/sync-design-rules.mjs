// Keeps a pinned copy of the design rules in vendor/design-rules/, so every check runs with no sibling checkout (a fresh clone, CI, Vercel,
// a new company's fork). Everything comes from one commit of the design-system-mcp repo:
//   packages/rules/  @higherwave/design-rules: the rules (page source, tokens, contrast, rendered pages) and the rule pack reader
//   packages/cli/    @higherwave/design-rules-cli: the design-rules command (validate:pages, check:tokens, check:contrast)
//   packages/mcp/    @higherwave/design-rules-mcp: the local MCP server (design-rules-mcp, started by Claude Code from .mcp.json)
//   pack/            the rule pack: profile, components, tokens, patterns and slot mappings from that commit's registry/, with a manifest
//                    of hashes; built here by the pinned pack code, and verified by every check that reads it
//   starters/shadcn/ the Tailwind + shadcn/ui starter: its sources (src/, which Harmonic's shadcn preview is built from), its licence, and
//                    its own pack built from its registry/ the same way
// Both packages are the repo's built release/ folders (plain JavaScript), installed as file: dependencies in package.json, so the app imports
// them by name. vendor/design-rules/SOURCE.json records the repo, the commit and a hash of every file, so a hand edit is caught by the tests.
//
//   npm run rules:sync                       copy from ../design-system-mcp if it is checked out, else download from `repo` in SOURCE.json
//   npm run rules:sync -- --from /path       copy from this checkout (to try a rule change before it is merged)
//   npm run rules:sync -- --ref v1.2.0       download that branch, tag or commit (default: the repo's main branch)
//   npm run rules:sync -- --repo owner/name  use another repository (written to SOURCE.json); GITHUB_TOKEN is used if set (private repos)
//   npm run rules:check                      compare the copy with upstream; exits 1 when they differ
// After a sync that changes a package's package.json (a new command, a new export), run npm install.
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const dir = join(root, 'vendor', 'design-rules')
const PACKAGES = ['rules', 'cli', 'mcp']
const REGISTRY = ['profile.json', 'components.json', 'tokens.json']
const sha256 = (s) => createHash('sha256').update(s).digest('hex')

const args = process.argv.slice(2)
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const check = args.includes('--check')
const current = existsSync(join(dir, 'SOURCE.json')) ? JSON.parse(readFileSync(join(dir, 'SOURCE.json'), 'utf8')) : {}
const repo = flag('--repo') || current.repo
const ref = flag('--ref') || current.ref || 'main'
const sibling = resolve(root, '..', 'design-system-mcp')
const localCheckout = flag('--from') || process.env.MCP_REPO || (existsSync(join(sibling, 'packages', 'rules', 'release')) ? sibling : undefined)

/** Which upstream paths to take: every file of each package's release/ folder, and the registry. */
const wanted = (path) =>
  PACKAGES.some((p) => path.startsWith(`packages/${p}/release/`)) ||
  REGISTRY.some((f) => path === `registry/${f}`) ||
  /^registry\/(patterns|page-patterns|mappings)\/[^/]+\.json$/.test(path) ||
  /^starters\/shadcn\/(src\/.+|registry\/.+\.json|LICENSE-shadcn)$/.test(path)

const walk = (base, rel = '') =>
  readdirSync(join(base, rel)).sort().flatMap((name) => {
    const r = rel ? `${rel}/${name}` : name
    return statSync(join(base, r)).isDirectory() ? walk(base, r) : [r]
  })

async function fromCheckout(path) {
  if (!existsSync(join(path, 'packages', 'rules', 'release'))) throw new Error(`${path} has no packages/rules/release: is it a design-system-mcp checkout, at a version with packages?`)
  const files = {}
  for (const rel of ['packages', 'registry', 'starters'].filter((top) => existsSync(join(path, top))).flatMap((top) => walk(path, top)).filter(wanted)) files[rel] = readFileSync(join(path, rel), 'utf8')
  let commit = 'unknown'
  try { commit = execFileSync('git', ['-C', path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() } catch { /* not a git checkout */ }
  return { files, commit, where: path }
}

async function fromGitHub(repo, ref) {
  if (!repo) throw new Error('No source: pass --from <checkout> or --repo owner/name (or keep "repo" in vendor/design-rules/SOURCE.json).')
  const headers = { 'user-agent': 'sync-design-rules', ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) }
  const get = async (url) => {
    const res = await fetch(url, { headers })
    if (!res.ok) throw new Error(`${url} answered ${res.status}. For a private repo set GITHUB_TOKEN.`)
    return res
  }
  const commit = (await (await get(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref)}`)).json()).sha
  const tree = await (await get(`https://api.github.com/repos/${repo}/git/trees/${commit}?recursive=1`)).json()
  if (tree.truncated) throw new Error(`The file list of ${repo}@${commit.slice(0, 7)} is too long for one request; sync from a checkout instead (--from).`)
  const paths = tree.tree.filter((e) => e.type === 'blob' && wanted(e.path)).map((e) => e.path).sort()
  if (!paths.some((p) => p.startsWith('packages/rules/release/'))) throw new Error(`${repo}@${commit.slice(0, 7)} has no packages/rules/release: pin a newer commit.`)
  const files = {}
  for (const p of paths) files[p] = await (await get(`https://raw.githubusercontent.com/${repo}/${commit}/${p}`)).text()
  return { files, commit, where: `${repo}@${commit.slice(0, 7)}` }
}

/** Lays the copy out in `out`: the packages, then the pack built from the registry by the pinned pack code. Returns the pack manifest. */
async function stage(src, out) {
  for (const [path, text] of Object.entries(src.files)) {
    const pkg = PACKAGES.find((p) => path.startsWith(`packages/${p}/release/`))
    if (!pkg) continue
    const to = join(out, 'packages', pkg, path.slice(`packages/${pkg}/release/`.length))
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, text)
    if (to.endsWith('.js') && text.startsWith('#!')) chmodSync(to, 0o755) // a command (bin): npm only marks it executable when it installs the package
  }
  const { registryFiles, writePack } = await import(pathToFileURL(join(out, 'packages', 'rules', 'pack.js')).href)
  /** Builds a pack in `to` from the upstream registry folder `prefix` (registry/, or a starter's registry/). */
  const buildPack = (prefix, to) => {
    const registry = mkdtempSync(join(tmpdir(), 'design-rules-registry-'))
    for (const [path, text] of Object.entries(src.files)) {
      if (!path.startsWith(prefix)) continue
      mkdirSync(dirname(join(registry, path.slice(prefix.length))), { recursive: true })
      writeFileSync(join(registry, path.slice(prefix.length)), text)
    }
    const files = registryFiles(registry)
    const name = JSON.parse(files['profile.json']).name
    const manifest = writePack(to, files, { name, version: `dev-${String(src.commit).slice(0, 7)}`, source: { repo: repo ?? null, commit: src.commit } })
    rmSync(registry, { recursive: true, force: true })
    return manifest
  }
  const manifest = buildPack('registry/', join(out, 'pack'))
  if (Object.keys(src.files).some((p) => p.startsWith('starters/shadcn/registry/'))) {
    for (const [path, text] of Object.entries(src.files)) {
      if (!path.startsWith('starters/shadcn/') || path.startsWith('starters/shadcn/registry/')) continue
      mkdirSync(dirname(join(out, path)), { recursive: true })
      writeFileSync(join(out, path), text)
    }
    buildPack('starters/shadcn/registry/', join(out, 'starters', 'shadcn', 'pack'))
  }
  return manifest
}

const src = localCheckout && !flag('--repo') && !flag('--ref') ? await fromCheckout(localCheckout) : await fromGitHub(repo, ref)
const staged = mkdtempSync(join(tmpdir(), 'design-rules-'))
const manifest = await stage(src, staged)
// pack/pack.json names the commit, so it changes with every upstream commit; the pack's id (a hash of its files) is what has to match.
const compared = walk(staged).filter((f) => !f.endsWith('pack/pack.json'))

if (check) {
  const have = existsSync(dir) ? walk(dir).filter((f) => !f.endsWith('pack/pack.json') && f !== 'SOURCE.json') : []
  const drift = [...new Set([...compared, ...have])].filter((f) => !existsSync(join(dir, f)) || !existsSync(join(staged, f)) || readFileSync(join(dir, f), 'utf8') !== readFileSync(join(staged, f), 'utf8'))
  if (current.pack?.id !== manifest.id && !drift.length) drift.push('pack/pack.json')
  rmSync(staged, { recursive: true, force: true })
  if (drift.length) {
    console.log(`Out of date with ${src.where}: ${drift.slice(0, 8).join(', ')}${drift.length > 8 ? `, and ${drift.length - 8} more` : ''}. Run: npm run rules:sync`)
    process.exit(1)
  }
  console.log(`Up to date with ${src.where}`)
  process.exit(0)
}

rmSync(dir, { recursive: true, force: true })
cpSync(staged, dir, { recursive: true })
rmSync(staged, { recursive: true, force: true })
const all = walk(dir)
const source = {
  repo: repo ?? current.repo ?? null,
  ref,
  commit: src.commit,
  pack: { name: manifest.name, version: manifest.version, id: manifest.id },
  files: Object.fromEntries(all.map((f) => [f, { sha256: sha256(readFileSync(join(dir, f), 'utf8')) }])),
}
writeFileSync(join(dir, 'SOURCE.json'), JSON.stringify(source, null, 2) + '\n')
console.log(`Pinned ${all.length} files from ${src.where} (commit ${String(src.commit).slice(0, 7)}) into vendor/design-rules/: packages ${PACKAGES.join(', ')}, pack ${manifest.id.slice(0, 12)}`)
// The packs the API serves to a team's repo (GET /timbre/ci/pack) are generated from what was just pinned.
execFileSync(process.execPath, [join(root, 'scripts', 'base-packs.mjs')], { stdio: 'inherit' })

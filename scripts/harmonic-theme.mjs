// Keeps Signal Flow's theme in step with a released Harmonic version. harmonic/version.json is the pinned version (the file Harmonic's Version history
// gives under Download tokens, or GET /timbre/versions/{n}/tokens); harmonic/theme-map.json says which Signal Flow token takes which Harmonic token.
// The values are written into src/theme.scss between the harmonic:begin and harmonic:end lines; nothing else in the file is touched.
//
//   npm run theme:sync                          rewrite the block from the pinned version
//   npm run theme:sync -- --file <export.json>  pin a new version (checked first), then rewrite the block
//   npm run check:harmonic                      exit 1 when the block is not what the pinned version and the map give
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const MAP = join(root, 'harmonic', 'theme-map.json')
const VERSION = join(root, 'harmonic', 'version.json')
const THEME = join(root, 'src', 'theme.scss')
const BEGIN = '  // harmonic:begin'
const END = '  // harmonic:end'
const FORMAT = 'harmonic-version-tokens/1'

const args = process.argv.slice(2)
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const fail = (msg) => { console.error(`theme:sync: ${msg}`); process.exit(1) }

/** Checks a version file: the shape we know, and a value for every token the map reads. Returns the problems in words. */
export function versionProblems(file, map) {
  if (!file || typeof file !== 'object') return ['it is not a JSON object']
  if (file.format !== FORMAT) return [`its format is ${JSON.stringify(file.format)}, expected ${FORMAT}`]
  const out = []
  if (!Number.isInteger(file.version) || file.version < 1) out.push('it has no version number')
  if (!file.values || typeof file.values !== 'object') return [...out, 'it has no values']
  for (const [target, src] of Object.entries(map)) {
    const id = typeof src === 'string' ? src : src.from
    const v = file.values[id]
    if (typeof v !== 'string' || !v.trim()) out.push(`${target} needs ${id}, which the version does not have`)
    else if (/[;{}<>]/.test(v)) out.push(`${id} has a value that cannot go in a stylesheet`)
  }
  return out
}

/** The block's lines, in the map's order. */
export function block(file, map) {
  const lines = [`${BEGIN}: written by npm run theme:sync from Harmonic version ${file.version} (core ${file.coreRelease}), through harmonic/theme-map.json. Do not edit by hand.`]
  for (const [target, src] of Object.entries(map)) {
    const id = typeof src === 'string' ? src : src.from
    const value = typeof src === 'string' || !src.prepend ? file.values[id] : `${src.prepend}, ${file.values[id]}`
    lines.push(`  ${target}: ${value}; // ${id}`)
  }
  lines.push(END)
  return lines.join('\n')
}

/** The stylesheet with its block replaced. */
export function withBlock(scss, text) {
  const a = scss.indexOf(BEGIN)
  const b = scss.indexOf(END)
  if (a < 0 || b < a || scss.indexOf(BEGIN, a + 1) >= 0) throw new Error('src/theme.scss needs exactly one harmonic:begin line followed by one harmonic:end line')
  return scss.slice(0, a) + text + scss.slice(b + END.length)
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)
if (isMain) {
  const map = JSON.parse(readFileSync(MAP, 'utf8')).map
  const from = flag('--file')
  if (from) {
    const file = JSON.parse(readFileSync(resolve(from), 'utf8'))
    const problems = versionProblems(file, map)
    if (problems.length) fail(`${from} cannot be pinned: ${problems.join('; ')}`)
    writeFileSync(VERSION, JSON.stringify(file, null, 2) + '\n')
    console.log(`Pinned Harmonic version ${file.version} in harmonic/version.json`)
  }
  const file = JSON.parse(readFileSync(VERSION, 'utf8'))
  const problems = versionProblems(file, map)
  if (problems.length) fail(`harmonic/version.json: ${problems.join('; ')}`)
  const scss = readFileSync(THEME, 'utf8')
  const next = withBlock(scss, block(file, map))
  if (args.includes('--check')) {
    if (next !== scss) fail(`src/theme.scss is not in step with Harmonic version ${file.version}: run npm run theme:sync`)
    console.log(`theme.scss is in step with Harmonic version ${file.version} (${Object.keys(map).length} tokens)`)
  } else {
    if (next !== scss) writeFileSync(THEME, next)
    console.log(next === scss ? `theme.scss already matches Harmonic version ${file.version}` : `Wrote ${Object.keys(map).length} tokens from Harmonic version ${file.version} into src/theme.scss`)
  }
}

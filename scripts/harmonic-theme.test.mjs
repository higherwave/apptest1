// The Harmonic theme sync: a version file is checked before it is pinned, the block is written in the map's order, and only the block changes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { block, versionProblems, withBlock } from './harmonic-theme.mjs'

const map = { '--at-ink': 'foreground', '--at-font-text': { from: 'font-sans', prepend: "'Inter Variable'" } }
const file = { format: 'harmonic-version-tokens/1', version: 3, coreRelease: '1.0', values: { foreground: '#0f172a', 'font-sans': 'Inter, sans-serif' } }

test('a version file is refused when it is not one, or lacks a value the map reads', () => {
  assert.deepEqual(versionProblems(file, map), [])
  assert.match(versionProblems({ ...file, format: 'other' }, map)[0], /format/)
  assert.match(versionProblems({ ...file, values: { foreground: '#0f172a' } }, map)[0], /--at-font-text needs font-sans/)
  assert.match(versionProblems({ ...file, values: { ...file.values, foreground: 'red; } body { x' } }, map)[0], /cannot go in a stylesheet/)
})

test('the block names the version and writes each token, and only the block is replaced', () => {
  const b = block(file, map)
  assert.match(b, /Harmonic version 3 \(core 1\.0\)/)
  assert.match(b, /--at-ink: #0f172a; \/\/ foreground/)
  assert.match(b, /--at-font-text: 'Inter Variable', Inter, sans-serif; \/\/ font-sans/)
  const scss = ':root {\n  --a: 1;\n  // harmonic:begin\n  --old: 2;\n  // harmonic:end\n  --b: 3;\n}\n'
  const out = withBlock(scss, b)
  assert.ok(out.startsWith(':root {\n  --a: 1;\n  // harmonic:begin'))
  assert.ok(out.endsWith('// harmonic:end\n  --b: 3;\n}\n'))
  assert.ok(!out.includes('--old'))
  assert.throws(() => withBlock(':root {}', b), /exactly one harmonic:begin/)
})

test('the theme and the pinned version are in step, and every mapped token is one theme.scss defines nowhere else', () => {
  const real = JSON.parse(readFileSync(new URL('../harmonic/theme-map.json', import.meta.url), 'utf8')).map
  const version = JSON.parse(readFileSync(new URL('../harmonic/version.json', import.meta.url), 'utf8'))
  const scss = readFileSync(new URL('../src/theme.scss', import.meta.url), 'utf8')
  assert.deepEqual(versionProblems(version, real), [])
  assert.equal(withBlock(scss, block(version, real)), scss, 'run npm run theme:sync')
  const outside = withBlock(scss, '')
  for (const t of Object.keys(real)) assert.ok(!new RegExp(`${t}\\s*:`).test(outside), `${t} is also set by hand in theme.scss`)
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
// @ts-expect-error plain ESM helper
import { OUT, themeColorsText } from '../scripts/theme-colors.mjs'
import { designColors, withColorValues } from './design-colors.js'

const db = (system: string | null) => ({ query: async (sql: string) => ({ rows: sql.includes('timbre_imports') && system ? [{ system }] : [] }) }) as never

test('the generated theme colours are up to date', () => {
  assert.equal(readFileSync(OUT, 'utf8'), themeColorsText(), 'run: node scripts/theme-colors.mjs')
})

test('the palette holds the current theme colours, light and dark, and none that were replaced', async () => {
  const { colors } = await designColors(db(null), 'w')
  const all = colors.flatMap((c) => [c.value, c.dark]).filter(Boolean)
  for (const now of ['#334155', '#f8fafc', '#eceef2', '#0f172a']) assert.ok(all.includes(now), now)
  for (const old of ['#181d26', '#41454d', '#333840']) assert.ok(!all.includes(old), old)
  assert.ok((await designColors(db('shadcn'), 'w')).colors.every((c) => !c.name.startsWith('--at-')), 'another system does not take this theme')
})

test('the served tokens carry values and leave out the old colours', async () => {
  const served = withColorValues(JSON.parse(readFileSync('vendor/design-rules/pack/tokens.json', 'utf8')), 'airtable', await designColors(db(null), 'w'))
  const text = JSON.stringify(served)
  assert.ok(text.includes('#334155') && !text.includes('#181d26') && !text.includes('fromPrototype'))
})

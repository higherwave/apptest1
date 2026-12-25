// Harmonic's core design system: the tiers, the checks on a value, the layering of a team's overrides on the core, the contrast math and the diff. Pure, no database.
// Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALL_ITEMS, CORE_COMPONENTS, CORE_ITEMS, checkOverride, contrastRatio, contrastReport, contrastReportBoth, CONTRAST_PAIRS, defaultOf, resolveDark, diffOverrides, needsApproval, resolve } from './timbre-core.js'

test('every item has a unique id, a tier, and a default when it is a token', () => {
  assert.equal(new Set(ALL_ITEMS.map((i) => i.id)).size, ALL_ITEMS.length)
  for (const i of CORE_ITEMS) assert.ok(i.default !== undefined && i.type, `${i.id} needs a default and a type`)
  assert.ok(CORE_COMPONENTS.length >= 12 && CORE_COMPONENTS.every((c) => c.tier === 'locked' && c.locks), 'components are all locked, and say what is held in place')
})

test('a locked item can never be overridden, and an unknown item is refused', () => {
  for (const c of CORE_COMPONENTS) assert.equal(checkOverride(c.id, 'anything').ok, false, c.id)
  const r = checkOverride('button', 'x')
  assert.ok(!r.ok && /locked/.test(r.reason))
  assert.ok(!checkOverride('nope', 'x').ok)
})

test('free values are checked by their type, and tidied', () => {
  assert.deepEqual(checkOverride('primary', '#1D4ED8'), { ok: true, value: '#1d4ed8' })
  assert.ok(!checkOverride('primary', 'blue').ok && !checkOverride('primary', '#fff').ok, 'six hexadecimal digits only')
  assert.deepEqual(checkOverride('radius', '12'), { ok: true, value: '12px' })
  assert.deepEqual(checkOverride('radius', '4px'), { ok: true, value: '4px' })
  assert.ok(!checkOverride('radius', '40').ok && !checkOverride('radius', '-1').ok && !checkOverride('radius', 'big').ok)
  assert.deepEqual(checkOverride('density', 'compact'), { ok: true, value: 'compact' })
  assert.ok(!checkOverride('density', 'tiny').ok)
  assert.ok(checkOverride('font-sans', 'Georgia, serif').ok && !checkOverride('font-sans', 'x;} body{display:none').ok, 'a font name cannot carry style rules')
})

test('a bounded value must sit inside its range', () => {
  assert.deepEqual(checkOverride('font-size-base', '17'), { ok: true, value: '17' })
  assert.ok(!checkOverride('font-size-base', '13').ok && !checkOverride('font-size-base', '19').ok)
  assert.ok(!checkOverride('type-scale', '1.5').ok && checkOverride('type-scale', '1.25').ok)
  assert.deepEqual(needsApproval({ 'font-size-base': '17', primary: '#000000' }).map((i) => i.id), ['font-size-base'], 'only the bounded one needs the larger approval')
})

test('a team\'s version is the core with its overrides laid over it, and the diff is of values in force', () => {
  const core = resolve({})
  assert.equal(core.primary, '#2563eb')
  assert.equal(resolve({ primary: '#111111' }).primary, '#111111')
  assert.equal(resolve({ button: 'x', nope: 'y' } as any).button, undefined, 'a component or unknown entry is ignored')
  const d = diffOverrides({ primary: '#111111' }, { radius: '4px' })
  assert.deepEqual(d.map((c) => [c.id, c.from, c.to]), [['primary', '#111111', '#2563eb'], ['radius', '8px', '4px']], 'a removed override shows as going back to the core')
  assert.deepEqual(diffOverrides({}, {}), [])
})

test('contrast: black on white is 21 to 1, and the core passes every pair', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21)
  assert.equal(Math.round(contrastRatio('#777777', '#ffffff') * 10) / 10, 4.5)
  assert.ok(contrastReport(resolve({})).every((r) => r.pass), 'the shipped core has to be readable')
  const bad = contrastReport(resolve({ 'primary-foreground': '#93c5fd' }))
  assert.equal(bad.filter((r) => !r.pass).map((r) => r.text + '/' + r.on).join(), 'primary-foreground/primary')
})

test('contrast: link text needs 4.5 to 1, though a filled primary only needs 3 to 1', () => {
  // #3b82f6 is 3.68 to 1 on white: enough for a checked box or a button fill, not for text.
  const mid = '#3b82f6'
  assert.ok(contrastRatio(mid, '#ffffff') >= 3 && contrastRatio(mid, '#ffffff') < 4.5)
  const asFill = contrastReport(resolve({ 'primary-foreground': '#000000', primary: mid }))
  assert.equal(asFill.filter((r) => !r.pass).length, 0, 'a mid blue passes as the primary colour (a fill with dark text, and 3 to 1 for a checked box) while the link keeps its own, readable colour')
  const asLink = contrastReport(resolve({ link: mid }))
  assert.deepEqual(asLink.filter((r) => !r.pass).map((r) => `${r.text}/${r.on}`), ['link/background'])
  assert.equal(asLink.find((r) => r.text === 'link')?.needs, 4.5)
  assert.match(asLink.find((r) => r.text === 'link')!.label, /^Link text/)
})

test('dark theme: Harmonic defaults pass every pair, and an edit that breaks one is seen', () => {
  assert.ok(contrastReportBoth({}).every((r) => r.pass), 'the shipped dark theme has to be readable')
  assert.equal(contrastReportBoth({}).length, CONTRAST_PAIRS.length * 2)
  const bad = contrastReportBoth({ 'dark:foreground': '#1e293b' }).filter((r) => !r.pass)
  assert.ok(bad.length > 0 && bad.every((r) => r.mode === 'dark' && /dark theme/.test(r.label)))
  assert.equal(resolveDark({ 'dark:primary': '#abcdef' }).primary, '#abcdef')
  assert.equal(resolve({ 'dark:primary': '#abcdef' }).primary, resolve({}).primary, 'a dark value never changes the light theme')
})

test('dark theme: values are checked, defaults clear, and the diff names the dark theme', () => {
  assert.equal(checkOverride('dark:primary', 'blue').ok, false)
  assert.equal(checkOverride('dark:radius', '#ffffff').ok, false)
  assert.deepEqual(checkOverride('dark:primary', '#ABCDEF'), { ok: true, value: '#abcdef' })
  assert.equal(defaultOf('dark:primary'), '#60a5fa')
  const d = diffOverrides({}, { 'dark:primary': '#abcdef' })
  assert.deepEqual(d.map((c) => [c.id, c.name]), [['dark:primary', 'Primary (dark theme)']])
})

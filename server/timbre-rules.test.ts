// Timbre's core rules over hand-made snapshots: every number below is counted by hand from the snapshot, so a rule that drifts fails here before it reaches a page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CORE_RULES, evaluate, RULE_PACK, type Snapshot } from './timbre-rules.js'

const PALETTE = ['#ffffff', '#0f172a', '#2563eb', '#475569']
const clean = (): Snapshot => ({
  page: { lang: true, title: true, main: true, h1: 1 },
  texts: [{ sel: 'p', fg: '#0f172a', bg: '#ffffff', size: 16, bold: false, family: 'inter' }],
  colors: [{ value: '#0f172a', uses: 4 }, { value: '#ffffff', uses: 3 }],
  fonts: [{ family: 'inter', uses: 4 }],
  inlineStyles: 0,
  images: { total: 1, missingAlt: [] },
  controls: [{ sel: 'button.go', tag: 'button', kind: 'button', named: true, w: 96, h: 40, inline: false }],
  headings: [1, 2, 3],
  fakeControls: [],
  truncated: false,
})
const ids = (s: Snapshot) => evaluate(s, PALETTE, 'Inter, system-ui, sans-serif').findings.map((f) => f.rule)

test('a clean page has no findings and scores 100', () => {
  const r = evaluate(clean(), PALETTE, 'Inter, system-ui, sans-serif')
  assert.deepEqual(r.findings, [])
  assert.deepEqual([r.errors, r.warnings, r.score], [0, 0, 100])
})

test('every rule is in the published pack with a reason and a fix, and no finding names a rule that is not', () => {
  assert.equal(RULE_PACK, '1.0')
  assert.ok(CORE_RULES.length >= 10 && CORE_RULES.every((r) => r.reason.length > 40 && r.fix.length > 10))
  assert.equal(new Set(CORE_RULES.map((r) => r.id)).size, CORE_RULES.length)
  const s = clean()
  s.page = { lang: false, title: false, main: false, h1: 0 }
  s.images.missingAlt = ['img.hero']
  assert.ok(ids(s).every((id) => CORE_RULES.some((r) => r.id === id)))
})

test('text contrast: 4.5 to 1 for body text, 3 to 1 for large text, and a background we cannot measure is not guessed at', () => {
  const s = clean()
  s.texts = [
    { sel: 'p.grey', fg: '#999999', bg: '#ffffff', size: 16, bold: false, family: 'inter' }, // 2.8 to 1: fails
    { sel: 'h1.big', fg: '#767676', bg: '#ffffff', size: 32, bold: false, family: 'inter' }, // 4.5 to 1 and large: passes
    { sel: 'h2.light', fg: '#aaaaaa', bg: '#ffffff', size: 32, bold: false, family: 'inter' }, // 2.3 to 1, large still fails 3
    { sel: 'p.over-photo', fg: '#ffffff', bg: null, size: 16, bold: false, family: 'inter' }, // unknown background: skipped
    { sel: 'b.bold', fg: '#949494', bg: '#ffffff', size: 19, bold: true, family: 'inter' }, // 3.0 and large bold: passes
  ]
  const f = evaluate(s, PALETTE, 'Inter').findings.find((x) => x.rule === 'text-contrast')!
  assert.equal(f.count, 2)
  assert.equal(f.severity, 'error')
  assert.ok(f.examples[0].startsWith('p.grey: 2.8 to 1, needs 4.5') && f.examples[1].startsWith('h2.light'))
})

test('images, control names and the page language are errors', () => {
  const s = clean()
  s.images = { total: 3, missingAlt: ['img.a', 'img.b'] }
  s.controls.push({ sel: 'a.icon', tag: 'a', kind: 'link', named: false, w: 30, h: 30, inline: false }, { sel: 'input#q', tag: 'input', kind: 'field', named: false, w: 200, h: 40, inline: false })
  s.page.lang = false
  const r = evaluate(s, PALETTE, 'Inter')
  const by = Object.fromEntries(r.findings.map((f) => [f.rule, f.count]))
  assert.deepEqual(by, { 'image-alt': 2, 'control-name': 2, 'page-language': 1 })
  assert.equal(r.errors, 3)
  assert.equal(r.score, 100 - (15 + 2) - (15 + 2) - 15) // each error 15, plus 2 for each further instance
})

test('colors and fonts are held to the design system, generic families are fine, and the worst offenders are listed first', () => {
  const s = clean()
  s.colors = [{ value: '#0f172a', uses: 9 }, { value: '#ff00aa', uses: 2 }, { value: '#00ccff', uses: 7 }, { value: '#2563EB', uses: 1 }]
  s.fonts = [{ family: 'inter', uses: 5 }, { family: 'comic sans ms', uses: 2 }, { family: 'sans-serif', uses: 1 }, { family: 'system-ui', uses: 1 }]
  const r = evaluate(s, PALETTE, 'Inter, system-ui, sans-serif')
  const color = r.findings.find((f) => f.rule === 'off-palette-color')!
  assert.equal(color.count, 2, 'two colors are off the palette (an uppercase palette color still matches)')
  assert.deepEqual(color.examples, ['#00ccff (7 uses)', '#ff00aa (2 uses)'])
  assert.deepEqual(r.findings.find((f) => f.rule === 'off-palette-font')!.examples, ['comic sans ms (2 uses)'])
})

test('inline styles, fake controls, small targets (but not links inside a line of text), heading jumps and the page structure are warnings', () => {
  const s = clean()
  s.inlineStyles = 7
  s.fakeControls = ['div.card', 'span.close']
  s.controls.push(
    { sel: 'button.tiny', tag: 'button', kind: 'button', named: true, w: 16, h: 16, inline: false }, // too small
    { sel: 'a.in-text', tag: 'a', kind: 'link', named: true, w: 40, h: 14, inline: true }, // small but inside a line of text: exempt
    { sel: 'input.edge', tag: 'input', kind: 'field', named: true, w: 24, h: 24, inline: false }, // exactly 24 by 24: passes
  )
  s.headings = [2, 4, 5, 1, 3]
  s.page = { lang: true, title: false, main: false, h1: 0 }
  const r = evaluate(s, PALETTE, 'Inter')
  const by = Object.fromEntries(r.findings.map((f) => [f.rule, f.count]))
  assert.deepEqual(by, { 'inline-style': 7, 'real-controls': 2, 'target-size': 1, 'heading-order': 3, 'page-structure': 3 })
  assert.deepEqual(r.findings.find((f) => f.rule === 'heading-order')!.examples, ['starts at heading 2', 'heading 2 to heading 4', 'heading 1 to heading 3'])
  assert.equal(r.errors, 0)
  assert.equal(r.warnings, 5)
})

test('the score never goes below 0 and always counts a failing rule, however often it fails', () => {
  const s = clean()
  s.images = { total: 99, missingAlt: Array.from({ length: 99 }, (_, i) => `img.${i}`) }
  s.controls = Array.from({ length: 50 }, (_, i) => ({ sel: `a.${i}`, tag: 'a', kind: 'link' as const, named: false, w: 10, h: 10, inline: false }))
  s.page = { lang: false, title: false, main: false, h1: 0 }
  s.inlineStyles = 400
  s.fakeControls = Array.from({ length: 30 }, (_, i) => `div.${i}`)
  const r = evaluate(s, PALETTE, 'Inter')
  assert.ok(r.score >= 0 && r.score < 20)
  // a page with one instance costs less than a page with six
  const one = clean()
  one.images = { total: 1, missingAlt: ['img.a'] }
  const six = clean()
  six.images = { total: 6, missingAlt: ['a', 'b', 'c', 'd', 'e', 'f'] }
  assert.ok(evaluate(six, PALETTE, 'Inter').score < evaluate(one, PALETTE, 'Inter').score)
})

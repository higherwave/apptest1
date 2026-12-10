// The slot previews: every starter slot has sample data that passes its props contract, a mapping in both systems' pinned packs, and a renderer
// in both preview bundles; the frame accepts only well-formed render messages; and the preview pages may be framed by this site only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { STARTER_PATTERNS, STARTER_SLOTS, bindPattern, checkMappings, slotsUsed, validatePattern, type SlotMapping } from '@higherwave/design-rules'
import { FIXTURES, PAGE_DATA } from './fixtures'
import { pageAreas, readFrame, readRender, stateInPage } from './protocol'

const root = new URL('../../', import.meta.url)
const read = (p: string) => readFileSync(new URL(p, root), 'utf8')
const mappings = (dir: string): SlotMapping[] => readdirSync(new URL(dir, root)).map((f) => JSON.parse(read(`${dir}/${f}`)))

test('every starter slot has sample data that its props contract accepts, nested slots included', () => {
  assert.deepEqual(Object.keys(FIXTURES).sort(), STARTER_SLOTS.map((s) => s.id).sort())
  for (const [slot, f] of Object.entries(FIXTURES)) {
    assert.deepEqual(validatePattern({ id: 'preview', job: 'Show a slot', title: slot, slots: [{ slot, props: f.props, children: f.children }] }, STARTER_SLOTS), [], slot)
  }
})

test('both systems map every slot, from their pinned packs, with nothing wrong', () => {
  for (const dir of ['vendor/design-rules/pack/mappings', 'vendor/design-rules/starters/shadcn/pack/mappings']) {
    const r = checkMappings(mappings(dir), STARTER_SLOTS)
    assert.deepEqual(r.problems, [], dir)
    assert.deepEqual(r.unmapped, [], dir)
  }
})

test('both preview bundles draw every slot', () => {
  for (const system of ['carbon', 'shadcn']) {
    const main = read(`src/previews/${system}/main.tsx`)
    for (const s of STARTER_SLOTS) assert.ok(main.includes(`'${s.id}':`), `${system} has no renderer for ${s.id}`)
  }
})

test('the frame takes only a well-formed render message, and drops values that are not plain token values', () => {
  const good = { harmonic: 1, type: 'render', slot: 'data-table', state: 'empty', props: { rows: [] } }
  assert.equal(readRender(good)?.slot, 'data-table')
  for (const bad of [null, 'render', { ...good, harmonic: 2 }, { ...good, slot: 'hero' }, { ...good, state: 'sideways' }, { ...good, props: [] }, { ...good, children: {} }]) assert.equal(readRender(bad), null)
  const values = readRender({ ...good, values: { primary: '#7c3aed', radius: '8px', 'font-sans': "'Inter', sans-serif", 'chart-1': '#6929c4', ring: 'url(https://x)', 'Bad Key': '1', foreground: 'red;}body{display:none' } })!.values
  assert.deepEqual(values, { primary: '#7c3aed', radius: '8px', 'font-sans': "'Inter', sans-serif", 'chart-1': '#6929c4' })
  assert.deepEqual(readFrame({ harmonic: 1, type: 'height', h: 420 }), { harmonic: 1, type: 'height', h: 420 })
  assert.equal(readFrame({ harmonic: 1, type: 'height', h: -1 }), null)
  assert.equal(readFrame({ harmonic: 1, type: 'height', h: 99999 })?.type, 'height')
})

test('the slot frame is sandboxed without same-origin outside development', () => {
  const frame = read('src/pages/timbre/SlotFrame.tsx')
  assert.match(frame, /const SANDBOX = import\.meta\.env\.DEV \? 'allow-scripts allow-same-origin' : 'allow-scripts'/)
  assert.match(frame, /sandbox=\{SANDBOX\}/)
})

// The first release's gate: the review-a-list page pattern renders in both systems unedited. The pattern comes straight from the rules
// package; only its data is supplied here. The browser half of the gate is e2e/timbre.mjs (both frames draw it, with no console errors).
test('gate: every starter page pattern binds to its sample data with nothing wrong, and both systems map every slot it uses', () => {
  for (const pattern of STARTER_PATTERNS) {
    assert.ok(PAGE_DATA[pattern.id], `no sample data for ${pattern.id}`)
    const { pattern: bound, problems } = bindPattern(pattern, PAGE_DATA[pattern.id], STARTER_SLOTS)
    assert.deepEqual(problems, [], pattern.id)
    for (const dir of ['vendor/design-rules/pack/mappings', 'vendor/design-rules/starters/shadcn/pack/mappings']) {
      const mapped = new Set(mappings(dir).map((m) => m.slot))
      for (const id of slotsUsed(pattern)) assert.ok(mapped.has(id), `${dir} does not map ${id}, used by ${pattern.id}`)
    }
    // The frame takes the bound page exactly as sent: nothing dropped or reshaped on the way.
    const m = readRender({ harmonic: 1, type: 'render', page: bound.slots, values: {} })
    assert.deepEqual(m?.page, bound.slots.map((n) => ({ ...n, props: n.props ?? {} })))
  }
})

test('gate: review-a-list is laid out and opened as the pattern says', () => {
  const { pattern } = bindPattern(STARTER_PATTERNS.find((p) => p.id === 'review-a-list')!, PAGE_DATA['review-a-list'], STARTER_SLOTS)
  const areas = pageAreas(pattern.slots)
  assert.deepEqual(areas.header.map((n) => n.slot), ['page-title-region'])
  assert.deepEqual(areas.aside.map((n) => n.slot), ['filter-rail'])
  assert.deepEqual(areas.main.map((n) => n.slot), ['page-banner', 'key-figures', 'bulk-action-table', 'detail-panel', 'confirm-dialog'])
  const state = (id: string) => stateInPage(pattern.slots.find((n) => n.slot === id)!)
  assert.equal(state('detail-panel'), 'open')
  assert.equal(state('confirm-dialog'), 'closed')
  assert.equal(state('bulk-action-table'), 'default')
})

test('the frame refuses a page that is the wrong shape', () => {
  const page = (p: unknown) => readRender({ harmonic: 1, type: 'render', page: p })
  assert.ok(page([{ slot: 'page-banner', props: { kind: 'info', title: 'T', message: 'M' } }]))
  assert.equal(page({}), null)
  assert.equal(page([{ slot: 'hero' }]), null)
  assert.equal(page([{ slot: 'page-banner', area: 'footer' }]), null)
  assert.equal(page([{ slot: 'page-banner', props: [] }]), null)
  assert.equal(page(Array.from({ length: 41 }, () => ({ slot: 'page-banner' }))), null)
  assert.equal(page([{ slot: 'detail-panel', children: [{ slot: 'detail-panel', children: [{ slot: 'page-banner' }] }] }]), null)
})

test('both preview bundles can draw a whole page', () => {
  for (const system of ['carbon', 'shadcn']) {
    const main = read(`src/previews/${system}/main.tsx`)
    assert.match(main, /m\.page \? <Page page=\{m\.page\} \/>/, system)
    assert.match(main, /render\(n, stateInPage\(n\), true\)/, system)
  }
})

test('gate: monitor-performance is one header with its time range, then figures, three charts and the rows to act on', () => {
  const { pattern } = bindPattern(STARTER_PATTERNS.find((p) => p.id === 'monitor-performance')!, PAGE_DATA['monitor-performance'], STARTER_SLOTS)
  const areas = pageAreas(pattern.slots)
  assert.deepEqual(areas.header.map((n) => n.slot), ['page-title-region'])
  assert.equal((areas.header[0].props?.ranges as unknown[]).length, 3)
  assert.deepEqual(areas.aside, [])
  assert.deepEqual(areas.main.map((n) => n.slot), ['key-figures', 'trend-over-time', 'compare-categories', 'part-of-whole', 'data-table'])
  for (const n of pattern.slots) assert.equal(stateInPage(n), 'default', n.slot)
})

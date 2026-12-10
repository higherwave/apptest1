// The slot previews: every starter slot has sample data that passes its props contract, a mapping in both systems' pinned packs, and a renderer
// in both preview bundles; the frame accepts only well-formed render messages; and the preview pages may be framed by this site only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { STARTER_SLOTS, checkMappings, validatePattern, type SlotMapping } from '@higherwave/design-rules'
import { FIXTURES } from './fixtures'
import { readFrame, readRender } from './protocol'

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
  const values = readRender({ ...good, values: { primary: '#7c3aed', radius: '8px', 'font-sans': "'Inter', sans-serif", ring: 'url(https://x)', 'Bad Key': '1', foreground: 'red;}body{display:none' } })!.values
  assert.deepEqual(values, { primary: '#7c3aed', radius: '8px', 'font-sans': "'Inter', sans-serif" })
  assert.deepEqual(readFrame({ harmonic: 1, type: 'height', h: 420 }), { harmonic: 1, type: 'height', h: 420 })
  assert.equal(readFrame({ harmonic: 1, type: 'height', h: -1 }), null)
  assert.equal(readFrame({ harmonic: 1, type: 'height', h: 99999 })?.type, 'height')
})

test('the slot frame is sandboxed without same-origin outside development', () => {
  const frame = read('src/pages/timbre/SlotFrame.tsx')
  assert.match(frame, /const SANDBOX = import\.meta\.env\.DEV \? 'allow-scripts allow-same-origin' : 'allow-scripts'/)
  assert.match(frame, /sandbox=\{SANDBOX\}/)
})

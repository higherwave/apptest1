import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boxOf, placeLabels, type Box } from './mapLabels'

const area: Box = { left: 0, right: 800, top: 0, bottom: 600 }
const touches = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

test('names of bubbles that sit close together do not overlap, and stay on the map', () => {
  const bubbles = [0, 1, 2, 3].map((i) => ({ id: `t${i}`, x: 300 + i * 6, y: 300 + i * 4, r: 14, label: 'Handoffs lose context' }))
  const placed = placeLabels(bubbles, area)
  const boxes = bubbles.map((b) => boxOf(placed.get(b.id)!, b.label))
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.equal(touches(a, b), false)))
  boxes.forEach((a) => assert.ok(a.left >= area.left && a.right <= area.right && a.top >= area.top && a.bottom <= area.bottom))
})

test('a lone name sits level with its bubble, to the right unless the bubble is near the right edge', () => {
  const placed = placeLabels([{ id: 'a', x: 100, y: 100, r: 14, label: 'Exports' }, { id: 'b', x: 760, y: 400, r: 14, label: 'Exports' }], area)
  assert.deepEqual([placed.get('a')!.anchor, placed.get('a')!.moved, placed.get('b')!.anchor], ['start', false, 'end'])
})

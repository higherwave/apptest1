import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pinNotice } from './workPin'

test('a pin is warned when a newer design system version is released, in review or in the draft, in that order', () => {
  const ds = (released: number | null, inReview: number | null = null, draftChanged = false) => ({ released, inReview, draftChanged })
  assert.equal(pinNotice(3, ds(3)), null)
  assert.equal(pinNotice(null, ds(null)), null)
  assert.equal(pinNotice(null, ds(2))?.title, 'Not pinned')
  assert.equal(pinNotice(3, ds(4, 5, true))?.text, 'Built on version 3; version 4 is released.')
  assert.equal(pinNotice(3, ds(3, 4, true))?.text, 'Built on version 3; version 4 is in review.')
  assert.deepEqual(pinNotice(3, ds(3, null, true)), { kind: 'info', title: 'Draft changes', text: 'Built on version 3; the design system draft has changes that are not released yet.' })
})

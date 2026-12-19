import { test } from 'node:test'
import assert from 'node:assert/strict'
import { railAppFor } from './railNav'

test('the rail experiment: one Pulse for Topics and Projects, Platform Insights has no pages, account pages belong to no app', () => {
  const at = (p: string) => railAppFor(p)?.key ?? null
  assert.equal(at('/pulse'), 'pulse')
  assert.equal(at('/pulse/topics/abc'), 'pulse')
  assert.equal(at('/projects'), 'pulse')
  assert.equal(at('/projects/p1/themes'), 'pulse')
  assert.equal(at('/launches/l1'), 'pulse')
  assert.equal(at('/insights/themes'), 'insights')
  assert.deepEqual(railAppFor('/insights/themes')?.pages, [])
  assert.equal(at('/measure/personas'), 'resonance')
  assert.equal(at('/timbre/gaps'), 'timbre')
  assert.equal(at('/settings/usage'), null)
  assert.equal(at('/my-notifications'), null)
})

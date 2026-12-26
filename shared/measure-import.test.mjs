import assert from 'node:assert/strict'
import { test } from 'node:test'
import { meetsTarget, numberIn, parseCsv, planImport, suggestedStatus, templateCsv } from './measure-import.mjs'

const m = (over = {}) => ({ id: 'a', code: 'M-1001', metricKind: 'tickets', detail: null, comparison: 'below', valueA: '10', valueB: null, unit: 'a month', checkins: [], ...over })

test('a CSV with quotes, commas, line breaks, CRLF and a byte-order mark', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n'), [['a', 'b'], ['x, "y"', '1\n2']])
})

test('numbers at the start of a value or target', () => {
  assert.deepEqual(['48%', '8 a month', '$1,200', '-3', 'about 5', '', '1,2'].map(numberIn), [48, 8, 1200, -3, null, null, null])
})

test('success is never called early', () => {
  assert.equal(suggestedStatus(m(), '8', 29), 'too_early')
  assert.equal(suggestedStatus(m(), '8', 30), 'on_target')
  assert.equal(suggestedStatus(m(), '8', 89), 'on_target')
  assert.equal(suggestedStatus(m(), '8', 90), 'worked')
  assert.equal(suggestedStatus(m(), '12', 60), 'too_early')
  assert.equal(suggestedStatus(m(), '12', 90), 'needs_attention')
  assert.equal(suggestedStatus(m({ comparison: 'change' }), '8', 120), null)
  assert.equal(suggestedStatus(m(), 'fewer', 120), null)
  assert.equal(meetsTarget(m({ comparison: 'between', valueA: '5', valueB: '9' }), '9'), true)
  assert.equal(meetsTarget(m({ comparison: 'above' }), '10'), false)
})

test('each row is new, replaces, or is skipped with the reason', () => {
  const measures = [m({ checkins: [{ on: '2027-01-12', value: '9' }] })]
  const csv = ['Measure,Date,Value,note', 'm-1001,2027-01-05,11,x', 'M-1001,2027-01-12,7', 'M-1001,2027-01-12,8', 'M-2000,2027-01-12,1', 'M-1001,13/01/2027,3', 'M-1001,2026-12-01,3', 'M-1001,2027-03-01,3', 'M-1001,2027-02-30,3', 'M-1001,,'].join('\n')
  const plan = planImport(csv, measures, '2026-12-13', '2027-01-20')
  assert.deepEqual(plan.rows.map((r) => [r.outcome, r.reason]), [['new', null], ['skipped', 'Repeated later in the file'], ['replaces', null], ['skipped', 'Not in this launch'], ['skipped', 'Date not readable'], ['skipped', 'Before the launch'], ['skipped', 'In the future'], ['skipped', 'Date not readable']])
  assert.deepEqual(plan.suggestions, [{ measureId: 'a', code: 'M-1001', status: 'on_target', value: '8', day: 30 }])
})

test('no suggestion when a newer reading is already there, and a file without the columns is refused', () => {
  assert.deepEqual(planImport('measure,date,value\nM-1001,2027-01-05,8', [m({ checkins: [{ on: '2027-01-12', value: '9' }] })], '2026-12-13', '2027-01-20').suggestions, [])
  assert.match(planImport('measure,day,value\n', [m()], '2026-12-13', '2027-01-20').error, /Missing: date/)
  assert.match(planImport('', [m()], '2026-12-13', '2027-01-20').error, /empty/)
})

test('the template lists each measure, comes back as an empty import, and runs no formula', () => {
  const csv = templateCsv([m({ detail: 'about the health score' })])
  assert.match(csv, /^measure,date,value,what it means\r\nM-1001,,,/)
  assert.deepEqual(planImport(csv, [m()], '2026-12-13', '2027-01-20').rows, [])
  assert.match(templateCsv([m({ code: '=cmd' })]), /'=cmd/)
})

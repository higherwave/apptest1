import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkLine, flagLines } from './workCheckText'

test('the scan reads as counted kinds of data in named files', () => {
  assert.deepEqual(flagLines(null), [])
  assert.deepEqual(flagLines([{ kind: 'email', path: 'index.html', count: 1 }, { kind: 'card-number', path: 'js/app.js', count: 2 }, { kind: 'secret', path: 'a.js', count: 1 }]), [
    '1 email address in index.html',
    '2 card numbers in js/app.js',
    '1 key or secret in a.js',
  ])
})

test('a check reads as its score and counts, or as not checked', () => {
  assert.equal(checkLine(null), 'Not checked')
  assert.equal(checkLine({ score: 80, errors: 1, warnings: 2 }), 'Score 80, 1 error, 2 warnings')
  assert.equal(checkLine({ score: 100, errors: 0, warnings: 0 }), 'Score 100, 0 errors, 0 warnings')
})

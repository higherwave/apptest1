// The days a scheduled read happens, and what it leaves waiting. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextReadOn } from './snowflake-schedule.js'

test('reads fall on Mondays and on days 30, 60 and 90, and stop after day 180', () => {
  const go = '2026-11-16' // a Monday
  assert.equal(nextReadOn(go, '2026-11-16'), '2026-11-23')
  assert.equal(nextReadOn(go, '2026-12-14'), '2026-12-16', 'day 30 comes before Monday the 21st')
  assert.equal(nextReadOn(go, '2026-12-16'), '2026-12-21')
  assert.equal(nextReadOn(go, '2026-12-27'), '2026-12-28', 'from a Sunday, the next day')
  assert.equal(nextReadOn(go, '2027-05-10'), null, 'the Monday after is day 182')
})

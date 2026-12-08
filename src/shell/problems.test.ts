import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { dismissProblems, getProblems, levelOf, problemsText, reportProblem, subscribeProblems, summaryOf } from './problems.js'

beforeEach(() => dismissProblems())

test('a problem is listed once with a count when it repeats, and listeners hear about each change', () => {
  let heard = 0
  const off = subscribeProblems(() => heard++)
  reportProblem('script', 'Maximum update depth exceeded', 'at Foo', 1000)
  reportProblem('script', 'Maximum update depth exceeded', 'at Foo', 2000)
  off()
  assert.equal(getProblems().length, 1)
  assert.equal(getProblems()[0].count, 2)
  assert.equal(getProblems()[0].at, 2000)
  assert.equal(heard, 2)
})

test('the bar is red when anything is a script error and yellow when there are only failed requests', () => {
  reportProblem('request', 'GET /projects answered 503')
  assert.equal(levelOf(getProblems()), 'request')
  reportProblem('script', 'x is not a function')
  assert.equal(levelOf(getProblems()), 'script')
})

test('noise that is not a problem is left out: ResizeObserver loops and aborted requests', () => {
  reportProblem('script', 'ResizeObserver loop completed with undelivered notifications.')
  reportProblem('script', 'AbortError: The user aborted a request.')
  assert.equal(getProblems().length, 0)
})

test('dismissing clears the list, and the copied text says when, what and where', () => {
  reportProblem('request', 'Sign out did not work: Invalid origin', '{"code":"INVALID_ORIGIN"}', Date.UTC(2026, 10, 22, 12, 0, 0))
  const text = problemsText(getProblems(), '/projects')
  assert.match(text, /Page: \/projects/)
  assert.match(text, /\[2026-11-22T12:00:00.000Z\] request x1: Sign out did not work: Invalid origin/)
  assert.match(text, /INVALID_ORIGIN/)
  dismissProblems()
  assert.equal(getProblems().length, 0)
})

test('the bar speaks plainly: what happened and what to do, never the technical message, which stays in the copied details', () => {
  const said = (kind: 'script' | 'request', message: string) => { const x = summaryOf({ kind, message }); return `${x.headline} ${x.advice}` }
  assert.equal(said('script', "Cannot read properties of undefined (reading 'startsWith')"), 'Part of this page did not work as expected. If something looks wrong, reload the page. Copy details helps us fix it.')
  assert.match(said('request', 'POST /projects could not reach the server'), /^Your change could not be sent\. Signal Flow could not be reached/)
  assert.match(said('request', 'GET /projects could not reach the server'), /^This could not be loaded\./)
  assert.match(said('request', 'PUT /launches/1/steps/legal answered 503'), /^Your change was not saved\. Signal Flow is briefly unavailable/)
  assert.match(said('request', 'GET /measure/results answered 500 (internal)'), /^This could not be loaded\. Signal Flow had a problem on its side/)
  assert.match(said('request', 'Sign out did not work: Invalid origin'), /^Signing out did not work\./)
  for (const m of ["Cannot read properties of undefined (reading 'startsWith')", 'GET /measure/results answered 500 (internal)']) assert.ok(!said(m.startsWith('GET') ? 'request' : 'script', m).includes(m))
})

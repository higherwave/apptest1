// Shared approvals, the pure rules: validating a workflow, who reviews a stage for a team, and where stages and requests stand. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { T } from '../shared/terms.mjs'
import { activeFor, decideProblem, openItems, reviewersFor, standing, workflowProblem, type Assignment, type Decision, type RequestRules, type StageRule, type WorkflowInput } from './approval-rules.js'

const yesNo = [
  { outcome: 'approve' as const, label: 'Approve', needsReason: false },
  { outcome: 'request_changes' as const, label: 'Request changes', needsReason: true },
  { outcome: 'reject' as const, label: 'Reject', needsReason: true },
]
const stage = (key: string, over: Partial<StageRule> = {}): StageRule => ({ key, name: key[0].toUpperCase() + key.slice(1), needs: 'any', isFinal: false, answers: yesNo, ...over })
const rules = (stages: StageRule[], over: Partial<RequestRules> = {}): RequestRules => ({ decidedBy: 'every_stage', inOrder: false, workflowVersion: 1, stages, ...over })
const assign = (userId: string, stageKey: string, over: Partial<Assignment> = {}): Assignment => ({ userId, stageKey, teamId: null, role: 'primary', unavailable: false, ...over })
let clock = 0
const said = (userId: string, stageKey: string, outcome: Decision['outcome'], version = 'v1', reason = ''): Decision => ({
  id: `d${++clock}`, stageKey, userId, userName: userId, outcome, reason, subjectVersion: version, createdAt: new Date(Date.UTC(2026, 11, 7, 9, 0, clock)).toISOString(),
})

test('a workflow is refused with the reason: names, keys, final stage placement, and answers that can both pass and hold', () => {
  const ok: WorkflowInput = { name: 'Design system version', decidedBy: 'every_stage', inOrder: false, stages: [stage('design'), stage('engineering')] }
  assert.equal(workflowProblem(ok), null)
  assert.match(workflowProblem({ ...ok, name: ' ' })!, /name/)
  assert.match(workflowProblem({ ...ok, stages: [] })!, /1 to 12 stages/)
  assert.match(workflowProblem({ ...ok, stages: [stage('design'), stage('design')] })!, /Two stages/)
  assert.match(workflowProblem({ ...ok, stages: [stage('Design')] })!, /cannot be a stage key/)
  assert.match(workflowProblem({ ...ok, stages: [stage('design', { isFinal: true })] })!, /no final stage/)
  const final: WorkflowInput = { ...ok, decidedBy: 'final_stage', stages: [stage('legal'), stage('final', { isFinal: true })] }
  assert.equal(workflowProblem(final), null)
  assert.match(workflowProblem({ ...final, stages: [stage('final', { isFinal: true }), stage('legal')] })!, /comes last/)
  assert.match(workflowProblem({ ...final, stages: [stage('legal')] })!, /exactly one final stage/)
  const onlyYes = [{ outcome: 'approve' as const, label: 'Yes', needsReason: false }, { outcome: 'not_applicable' as const, label: 'N/A', needsReason: false }]
  assert.match(workflowProblem({ ...ok, stages: [stage('design', { answers: onlyYes })] })!, /holds the item back/)
  assert.match(workflowProblem({ ...ok, stages: [stage('design', { answers: [yesNo[1], yesNo[2]] })] })!, /lets the item through/)
  assert.match(workflowProblem({ ...ok, stages: [stage('design', { answers: [yesNo[0], { ...yesNo[0], label: 'Again' }] })] })!, /same answer twice/)
})

test(`a team's own ${T.approver} beats the workspace's, a team ${T.backup} alone does not, and ${T.backups} answer only while every ${T.approver} is away`, () => {
  const all = [assign('wsA', 'legal'), assign('wsB', 'legal', { role: 'alternate' })]
  assert.deepEqual(reviewersFor(all, 'payments', 'legal'), { scope: 'all', primary: ['wsA'], alternate: ['wsB'] })
  const backupOnly = [...all, assign('teamB', 'legal', { teamId: 'payments', role: 'alternate' })]
  assert.deepEqual(reviewersFor(backupOnly, 'payments', 'legal').primary, ['wsA'], `a team ${T.backup} alone does not replace the workspace`)
  const own = [...backupOnly, assign('teamA', 'legal', { teamId: 'payments' })]
  assert.deepEqual(reviewersFor(own, 'payments', 'legal'), { scope: 'team', primary: ['teamA'], alternate: ['teamB'] })
  assert.deepEqual(reviewersFor(own, 'other', 'legal').primary, ['wsA'], 'another team still gets the workspace')
  assert.deepEqual(reviewersFor(own, null, 'legal').primary, ['wsA'], 'no team: the workspace')
  assert.deepEqual(reviewersFor(own, 'payments', 'sales'), { scope: null, primary: [], alternate: [] })
  assert.deepEqual(activeFor(all, null, 'legal'), ['wsA'])
  const away = [assign('wsA', 'legal', { unavailable: true }), assign('wsB', 'legal', { role: 'alternate' })]
  assert.deepEqual(activeFor(away, null, 'legal'), ['wsB'])
  assert.deepEqual(activeFor([assign('wsA', 'legal', { unavailable: true })], null, 'legal'), ['wsA'], `nobody free: the ${T.approver} is still asked`)
})

test('a stage that needs one answer is settled by the latest answer from anyone in its pool; with nobody, it is unassigned', () => {
  const r = rules([stage('design')])
  const people = [assign('ana', 'design'), assign('ben', 'design', { role: 'alternate' })]
  assert.equal(standing(r, people, null, [], 'v1').stages[0].state, 'open')
  assert.equal(standing(r, [], null, [], 'v1').stages[0].state, 'unassigned')
  const changes = [said('ana', 'design', 'request_changes')]
  assert.equal(standing(r, people, null, changes, 'v1').stages[0].state, 'changes_requested')
  const st = standing(r, people, null, [...changes, said('ben', 'design', 'approve')], 'v1')
  assert.equal(st.stages[0].state, 'approved', `the ${T.backup}'s later answer settles it`)
  assert.equal(st.outcome, 'approved')
})

test(`a stage that needs everyone waits for each active ${T.approver}, covers an away ${T.approver} with the ${T.backup}, and any rejection rejects it`, () => {
  const r = rules([stage('review', { needs: 'all' })])
  const people = [assign('ana', 'review'), assign('cy', 'review'), assign('ben', 'review', { role: 'alternate' })]
  let st = standing(r, people, null, [said('ana', 'review', 'approve')], 'v1')
  assert.equal(st.stages[0].state, 'open')
  assert.deepEqual(st.stages[0].waitingOn, ['cy'])
  st = standing(r, people, null, [said('ana', 'review', 'approve'), said('cy', 'review', 'approve')], 'v1')
  assert.equal(st.outcome, 'approved')
  // Everyone away: the backup is asked instead, and their approval is enough.
  const away = people.map((a) => (a.role === 'primary' ? { ...a, unavailable: true } : a))
  st = standing(r, away, null, [said('ben', 'review', 'approve')], 'v1')
  assert.equal(st.stages[0].state, 'approved')
  st = standing(r, people, null, [said('ana', 'review', 'approve'), said('ben', 'review', 'reject')], 'v1')
  assert.equal(st.stages[0].state, 'rejected', `${T.A('backup')} can still reject`)
  assert.equal(st.outcome, 'rejected')
  // Someone outside the pool does not count, whatever they said.
  st = standing(r, people, null, [said('ana', 'review', 'approve'), said('cy', 'review', 'approve'), said('zed', 'review', 'reject')], 'v1')
  assert.equal(st.outcome, 'approved')
})

test('a new version reopens every stage: old answers stay on record but no longer count', () => {
  const r = rules([stage('design'), stage('engineering')])
  const people = [assign('ana', 'design'), assign('eve', 'engineering')]
  const answers = [said('ana', 'design', 'approve', 'v1'), said('eve', 'engineering', 'approve', 'v1')]
  assert.equal(standing(r, people, null, answers, 'v1').outcome, 'approved')
  const st = standing(r, people, null, answers, 'v2')
  assert.equal(st.outcome, 'open')
  assert.deepEqual(st.stages.map((s) => [s.state, s.reopened]), [['open', true], ['open', true]])
  const again = standing(r, people, null, [...answers, said('ana', 'design', 'approve', 'v2')], 'v2')
  assert.deepEqual(again.stages.map((s) => [s.state, s.reopened]), [['approved', false], ['open', true]])
})

test('in order, a stage waits for every stage before it, and cannot be answered while it waits', () => {
  const r = rules([stage('design'), stage('engineering'), stage('product')], { inOrder: true })
  const people = [assign('ana', 'design'), assign('eve', 'engineering'), assign('pat', 'product')]
  let st = standing(r, people, null, [], 'v1')
  assert.deepEqual(st.stages.map((s) => s.state), ['open', 'waiting', 'waiting'])
  assert.equal(decideProblem(r, st, 'engineering', 'eve', 'approve', ''), 'stage_waiting')
  st = standing(r, people, null, [said('ana', 'design', 'approve')], 'v1')
  assert.deepEqual(st.stages.map((s) => s.state), ['approved', 'open', 'waiting'])
})

test('decided by a final stage: the others inform it, the final answer decides, and what it decided past is listed', () => {
  const finalAnswers = [
    { outcome: 'approve' as const, label: 'Go', needsReason: false },
    { outcome: 'approve_with_conditions' as const, label: 'Go with conditions', needsReason: true },
    { outcome: 'reject' as const, label: 'No-go', needsReason: true },
  ]
  const r = rules([stage('legal'), stage('sales'), stage('final_decision', { isFinal: true, answers: finalAnswers })], { decidedBy: 'final_stage' })
  const people = [assign('lee', 'legal'), assign('sal', 'sales'), assign('fin', 'final_decision')]
  let st = standing(r, people, null, [said('lee', 'legal', 'request_changes')], 'v1')
  assert.equal(st.outcome, 'open', 'a held stage does not decide the request')
  assert.equal(st.stages[2].state, 'open', 'the final stage is open from the start')
  assert.deepEqual(openItems(st), [{ key: 'legal', name: 'Legal', state: 'changes_requested' }, { key: 'sales', name: 'Sales', state: 'open' }])
  st = standing(r, people, null, [said('lee', 'legal', 'request_changes'), said('fin', 'final_decision', 'approve_with_conditions', 'v1', 'Fix the terms first')], 'v1')
  assert.equal(st.outcome, 'approved')
  st = standing(r, people, null, [said('fin', 'final_decision', 'reject', 'v1', 'Not yet')], 'v1')
  assert.equal(st.outcome, 'rejected')
})

test('who may answer what: only the pool, only allowed answers, and a reason where the answer needs one', () => {
  const r = rules([stage('design')])
  const people = [assign('ana', 'design'), assign('ben', 'design', { role: 'alternate' })]
  const st = standing(r, people, null, [], 'v1')
  assert.equal(decideProblem(r, st, 'design', 'ana', 'approve', ''), null)
  assert.equal(decideProblem(r, st, 'design', 'ben', 'approve', ''), null, `${T.A('backup')} may answer`)
  assert.equal(decideProblem(r, st, 'design', 'zed', 'approve', ''), 'not_reviewer')
  assert.equal(decideProblem(r, st, 'nope', 'ana', 'approve', ''), 'stage_unknown')
  assert.equal(decideProblem(r, st, 'design', 'ana', 'not_applicable', ''), 'answer_not_allowed')
  assert.equal(decideProblem(r, st, 'design', 'ana', 'reject', '  '), 'reason_needed')
  assert.equal(decideProblem(r, st, 'design', 'ana', 'reject', 'Breaks contrast'), null)
})

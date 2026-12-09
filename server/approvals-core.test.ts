// Shared approvals (slice A1), against the database: workflows and who may change them, reviewers, the stages a team uses, and requests from asking to
// closing, with each app's hook. Every call runs as one workspace (row-level security on), as in production. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDemoDatabase } from './test-utils.js'
import { T } from '../shared/terms.mjs'
import type { Db } from './db.js'
import type { RequestContext } from './context.js'
import type { WorkflowInput } from './approval-rules.js'
import {
  AlreadyOpen,
  BadReviewers,
  BadWorkflow,
  CannotDecide,
  ExternalForTeamOnly,
  FinalStageAlwaysUsed,
  MayNotRequest,
  MayNotWithdraw,
  NotAMember,
  OwnersOnly,
  RequestClosed,
  RequestNotFound,
  UnknownSubjectType,
  WorkflowChanged,
  decideApproval,
  ensureApprovalRequest,
  getApprovalRequest,
  handOverApprovalRoles,
  getApprovalWorkflow,
  latestApprovalRequestFor,
  openApprovalRequest,
  registerApprovalSubject,
  saveApprovalWorkflow,
  setApprovalSubjectVersion,
  setStageReviewers,
  setStageUsed,
  withdrawApprovalRequest,
  approvalsWaitingOn,
  type ApprovalRequestRow,
} from './approvals.js'

// Two kinds of item for the tests. The hook records every closing it sees; `failNext` makes the next one throw.
const closed: { type: string; status: string; id: string }[] = []
let failNext = false
const hook = async (_tx: unknown, _ctx: RequestContext, r: ApprovalRequestRow) => {
  if (failNext) {
    failNext = false
    throw new Error('the app could not finish')
  }
  closed.push({ type: r.subjectType, status: r.status, id: r.id })
}
registerApprovalSubject({ type: 'test_version', label: 'Test version', onClosed: hook })
registerApprovalSubject({ type: 'test_launch', label: 'Test launch', onClosed: hook })
// Launch's way: requests never close on an answer, and follow today's settings.
registerApprovalSubject({ type: 'test_live', label: 'Test live', onClosed: hook, staysOpen: true, followsSettings: true })

const yesNo = [
  { outcome: 'approve' as const, label: 'Approve', needsReason: false },
  { outcome: 'request_changes' as const, label: 'Request changes', needsReason: true },
  { outcome: 'reject' as const, label: 'Reject', needsReason: true },
]
const everyStage: WorkflowInput = {
  name: 'Test version',
  decidedBy: 'every_stage',
  inOrder: false,
  stages: [
    { key: 'design', name: 'Design', needs: 'any', isFinal: false, answers: yesNo },
    { key: 'engineering', name: 'Engineering', needs: 'all', isFinal: false, answers: yesNo },
  ],
}
const finalStage: WorkflowInput = {
  name: 'Test launch',
  decidedBy: 'final_stage',
  inOrder: false,
  stages: [
    { key: 'legal', name: 'Legal', needs: 'any', isFinal: false, answers: [{ outcome: 'approve', label: 'Ready', needsReason: false }, { outcome: 'request_changes', label: 'Changes needed', needsReason: true }] },
    { key: 'sales', name: 'Sales', needs: 'any', isFinal: false, answers: [{ outcome: 'approve', label: 'Ready', needsReason: false }, { outcome: 'request_changes', label: 'Changes needed', needsReason: true }] },
    { key: 'final_decision', name: 'Final decision', needs: 'any', isFinal: true, answers: [{ outcome: 'approve', label: 'Go', needsReason: false }, { outcome: 'reject', label: 'No-go', needsReason: true }] },
  ],
}

async function fixture() {
  const { pglite, db: root } = await createDemoDatabase()
  const ws = (await root.query(`select id from core.workspaces order by created_at limit 1`)).rows[0].id as string
  const db: Db = root.inWorkspace(ws)
  const person = async (key: string, role: 'owner' | 'editor' | 'viewer', external = false) => {
    const email = `${key}@demo.signalflow.example`
    let id = (await root.query(`select id from core.users where lower(email) = $1`, [email])).rows[0]?.id as string | undefined
    if (!id) {
      id = (await root.query(`insert into core.users (email, display_name) values ($1, $2) returning id`, [email, key[0].toUpperCase() + key.slice(1)])).rows[0].id as string
      await root.query(`insert into core.memberships (workspace_id, user_id, role, is_external) values ($1, $2, $3, $4)`, [ws, id, role, external])
    }
    const ctx: RequestContext = {
      anonymous: false, userId: id, workspaceId: ws, role, teams: {}, email, displayName: key[0].toUpperCase() + key.slice(1), avatarUrl: null, workspaceName: 'Demo', via: 'token', external,
    }
    return ctx
  }
  const david = await person('david', 'owner')
  const alex = await person('alex', 'editor')
  const sam = await person('sam', 'viewer')
  const eve = await person('eve', 'editor')
  const finn = await person('finn', 'editor')
  const counsel = await person('counsel', 'viewer', true)
  const team = async (name: string) => (await root.query(`insert into core.teams (workspace_id, name) values ($1, $2) returning id`, [ws, name])).rows[0].id as string
  const audits = async (entity: string) => (await root.query(`select verb from core.audit_log where workspace_id = $1 and entity = $2 order by created_at, id`, [ws, entity])).rows.map((r) => r.verb as string)
  return { pglite, root, db, ws, david, alex, sam, eve, finn, counsel, team, audits }
}
let item = 0
const ask = (f: Awaited<ReturnType<typeof fixture>>, who: RequestContext, type: string, teamId: string | null = null, version = 'v1') =>
  openApprovalRequest(f.db, who, { subjectType: type, subjectId: `item-${++item}`, subjectVersion: version, title: `Item ${item}`, teamId })

test('only owners change a workflow; a bad one is refused with the reason; a stale save is refused; stages keep their reviewers across renames and moves', async () => {
  const f = await fixture()
  await assert.rejects(saveApprovalWorkflow(f.db, f.alex, 'test_version', everyStage), OwnersOnly)
  await assert.rejects(saveApprovalWorkflow(f.db, f.david, 'nothing_like_it', everyStage), UnknownSubjectType)
  await assert.rejects(saveApprovalWorkflow(f.db, f.david, 'test_version', { ...everyStage, stages: [] }), (e: Error) => e instanceof BadWorkflow && /1 to 12 stages/.test(e.message))
  const first = await saveApprovalWorkflow(f.db, f.david, 'test_version', everyStage)
  assert.equal(first.version, 1)
  assert.deepEqual(first.stages.map((s) => s.key), ['design', 'engineering'])
  await setStageReviewers(f.db, f.david, 'test_version', 'engineering', { teamId: null, primary: [f.eve.userId], alternate: [] })
  // Rename and move a stage: it keeps its reviewer. A save against an old version is refused.
  const moved = { ...everyStage, stages: [{ ...everyStage.stages[1], name: 'Front-end engineering' }, everyStage.stages[0]] }
  await assert.rejects(saveApprovalWorkflow(f.db, f.david, 'test_version', moved, 0), WorkflowChanged)
  const second = await saveApprovalWorkflow(f.db, f.david, 'test_version', moved, 1)
  assert.equal(second.version, 2)
  assert.deepEqual(second.stages.map((s) => s.name), ['Front-end engineering', 'Design'])
  const id = await ask(f, f.alex, 'test_version')
  const v = await getApprovalRequest(f.db, f.alex, id)
  assert.deepEqual(v.standing.stages.find((s) => s.key === 'engineering')!.reviewers.primary, [f.eve.userId])
  // Remove the stage: its reviewers go with it.
  await saveApprovalWorkflow(f.db, f.david, 'test_version', { ...everyStage, stages: [everyStage.stages[0]] })
  assert.equal((await f.root.query(`select count(*)::int n from core.approval_reviewers`)).rows[0].n, 0)
  // Anyone signed in may read the workflow.
  assert.equal((await getApprovalWorkflow(f.db, f.sam, 'test_version'))!.version, 3)
  assert.deepEqual(await f.audits('core.approval_workflows'), ['created', 'updated', 'updated'])
})

test(`reviewers must be members; an external member reviews for a named team only; ${T.a('backup')} needs ${T.a('approver')} and is someone else`, async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_launch', finalStage)
  const payments = await f.team('Payments')
  await assert.rejects(setStageReviewers(f.db, f.alex, 'test_launch', 'legal', { teamId: null, primary: [f.alex.userId], alternate: [] }), OwnersOnly)
  const stranger = (await f.root.query(`insert into core.users (email, display_name) values ('nobody@example.com', 'Nobody') returning id`)).rows[0].id as string
  await assert.rejects(setStageReviewers(f.db, f.david, 'test_launch', 'legal', { teamId: null, primary: [stranger], alternate: [] }), NotAMember)
  await assert.rejects(setStageReviewers(f.db, f.david, 'test_launch', 'legal', { teamId: null, primary: [f.counsel.userId], alternate: [] }), ExternalForTeamOnly)
  await setStageReviewers(f.db, f.david, 'test_launch', 'legal', { teamId: payments, primary: [f.counsel.userId], alternate: [] })
  await assert.rejects(setStageReviewers(f.db, f.david, 'test_launch', 'legal', { teamId: null, primary: [], alternate: [f.alex.userId] }), BadReviewers)
  await assert.rejects(setStageReviewers(f.db, f.david, 'test_launch', 'legal', { teamId: null, primary: [f.alex.userId], alternate: [f.alex.userId] }), BadReviewers)
  await assert.rejects(setStageUsed(f.db, f.david, 'test_launch', 'final_decision', payments, false), FinalStageAlwaysUsed)
})

test("every stage: a request copies the workflow, waits for each stage, closes approved on the last answer, and runs the app's hook once", async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_version', everyStage)
  await setStageReviewers(f.db, f.david, 'test_version', 'design', { teamId: null, primary: [f.alex.userId], alternate: [] })
  await setStageReviewers(f.db, f.david, 'test_version', 'engineering', { teamId: null, primary: [f.eve.userId, f.finn.userId], alternate: [] })
  await assert.rejects(ask(f, f.sam, 'test_version'), MayNotRequest)
  const id = await openApprovalRequest(f.db, f.david, { subjectType: 'test_version', subjectId: 'ds-1', subjectVersion: '1.4', title: 'Design system 1.4', teamId: null })
  await assert.rejects(openApprovalRequest(f.db, f.alex, { subjectType: 'test_version', subjectId: 'ds-1', subjectVersion: '1.4', title: 'Again', teamId: null }), AlreadyOpen)
  // A change to the workflow after asking does not change the request.
  await saveApprovalWorkflow(f.db, f.david, 'test_version', { ...everyStage, stages: [everyStage.stages[0]] })
  await setStageReviewers(f.db, f.david, 'test_version', 'design', { teamId: null, primary: [f.alex.userId], alternate: [] })
  let v = await getApprovalRequest(f.db, f.david, id)
  assert.deepEqual(v.rules.stages.map((s) => s.key), ['design', 'engineering'])
  assert.deepEqual(v.canAnswer, [], 'the owner reviews nothing here')
  await assert.rejects(decideApproval(f.db, f.david, id, 'design', { outcome: 'approve', reason: '' }), (e: Error) => e instanceof CannotDecide && e.problem === 'not_reviewer')
  await assert.rejects(decideApproval(f.db, f.alex, id, 'design', { outcome: 'reject', reason: ' ' }), (e: Error) => e instanceof CannotDecide && e.problem === 'reason_needed')
  v = await decideApproval(f.db, f.alex, id, 'design', { outcome: 'approve', reason: '' })
  assert.equal(v.status, 'open')
  assert.deepEqual(v.canAnswer, ['design'], 'Alex may still change their answer')
  assert.equal(closed.filter((c) => c.id === id).length, 0)
  const before = closed.length
  // The engineering stage was removed from the workflow, so its reviewers went too: on this request it is unassigned and cannot be settled.
  v = await getApprovalRequest(f.db, f.alex, id)
  assert.equal(v.standing.stages[1].state, 'unassigned')
  // Put the stage back with both engineers; each must approve.
  await saveApprovalWorkflow(f.db, f.david, 'test_version', everyStage)
  await setStageReviewers(f.db, f.david, 'test_version', 'engineering', { teamId: null, primary: [f.eve.userId, f.finn.userId], alternate: [] })
  v = await decideApproval(f.db, f.eve, id, 'engineering', { outcome: 'approve', reason: '' })
  assert.equal(v.status, 'open')
  assert.deepEqual(v.standing.stages[1].waitingOn, [f.finn.userId])
  v = await decideApproval(f.db, f.finn, id, 'engineering', { outcome: 'approve', reason: '' })
  assert.equal(v.status, 'approved')
  assert.ok(v.closedAt)
  assert.deepEqual(closed.slice(before), [{ type: 'test_version', status: 'approved', id }])
  await assert.rejects(decideApproval(f.db, f.alex, id, 'design', { outcome: 'approve', reason: '' }), RequestClosed)
  assert.deepEqual((await getApprovalRequest(f.db, f.sam, id)).people[f.finn.userId], 'Finn', 'names are given for the people in it')
  assert.deepEqual(await f.audits('core.approval_requests'), ['requested', 'approved'])
  assert.equal((await f.audits('core.approval_decisions')).length, 3)
})

test(`a team's own ${T.approver} beats the workspace's, a stage the team turned off is left out of its requests, and the request names who may answer`, async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_launch', finalStage)
  const payments = await f.team('Payments')
  await setStageReviewers(f.db, f.david, 'test_launch', 'legal', { teamId: null, primary: [f.alex.userId], alternate: [] })
  await setStageReviewers(f.db, f.david, 'test_launch', 'legal', { teamId: payments, primary: [f.counsel.userId], alternate: [] })
  await setStageReviewers(f.db, f.david, 'test_launch', 'final_decision', { teamId: null, primary: [f.david.userId], alternate: [] })
  await setStageUsed(f.db, f.david, 'test_launch', 'sales', payments, false)
  const forPayments = await ask(f, f.alex, 'test_launch', payments)
  const forOthers = await ask(f, f.alex, 'test_launch', null)
  const p = await getApprovalRequest(f.db, f.alex, forPayments)
  assert.deepEqual(p.rules.stages.map((s) => s.key), ['legal', 'final_decision'], 'sales is off for Payments')
  assert.deepEqual(p.standing.stages[0].reviewers.primary, [f.counsel.userId])
  assert.deepEqual((await getApprovalRequest(f.db, f.alex, forOthers)).rules.stages.map((s) => s.key), ['legal', 'sales', 'final_decision'])
  // The external counsel sees and answers only the request they review.
  assert.deepEqual((await getApprovalRequest(f.db, f.counsel, forPayments)).canAnswer, ['legal'])
  await assert.rejects(decideApproval(f.db, f.alex, forPayments, 'legal', { outcome: 'approve', reason: '' }), (e: Error) => e instanceof CannotDecide && e.problem === 'not_reviewer')
  await decideApproval(f.db, f.counsel, forPayments, 'legal', { outcome: 'approve', reason: '' })
  // Turning the stage back on affects only later requests.
  await setStageUsed(f.db, f.david, 'test_launch', 'sales', payments, true)
  assert.deepEqual((await getApprovalRequest(f.db, f.alex, forPayments)).rules.stages.map((s) => s.key), ['legal', 'final_decision'])
})

test('a final stage decides past open items and records them; a rejection closes the request and runs the hook', async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_launch', finalStage)
  await setStageReviewers(f.db, f.david, 'test_launch', 'legal', { teamId: null, primary: [f.alex.userId], alternate: [] })
  await setStageReviewers(f.db, f.david, 'test_launch', 'final_decision', { teamId: null, primary: [f.david.userId], alternate: [] })
  const id = await ask(f, f.alex, 'test_launch')
  await decideApproval(f.db, f.alex, id, 'legal', { outcome: 'request_changes', reason: 'Terms need a review' })
  const v = await decideApproval(f.db, f.david, id, 'final_decision', { outcome: 'approve', reason: '' })
  assert.equal(v.status, 'approved')
  const final = v.history.find((d) => d.stageKey === 'final_decision')!
  assert.deepEqual(final.openItems, [{ key: 'legal', name: 'Legal', state: 'changes_requested' }, { key: 'sales', name: 'Sales', state: 'unassigned' }])
  const other = await ask(f, f.alex, 'test_launch')
  const no = await decideApproval(f.db, f.david, other, 'final_decision', { outcome: 'reject', reason: 'Not this quarter' })
  assert.equal(no.status, 'rejected')
  assert.deepEqual(closed.at(-1), { type: 'test_launch', status: 'rejected', id: other })
})

test('a new version reopens every stage, keeps the old answers on record, and does nothing when the version is the same or nothing is open', async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_version', everyStage)
  await setStageReviewers(f.db, f.david, 'test_version', 'design', { teamId: null, primary: [f.alex.userId], alternate: [] })
  await setStageReviewers(f.db, f.david, 'test_version', 'engineering', { teamId: null, primary: [f.eve.userId], alternate: [] })
  const id = await openApprovalRequest(f.db, f.alex, { subjectType: 'test_version', subjectId: 'ds-9', subjectVersion: '1', title: 'DS', teamId: null })
  await decideApproval(f.db, f.alex, id, 'design', { outcome: 'approve', reason: '' })
  assert.equal(await setApprovalSubjectVersion(f.db, f.alex, 'test_version', 'ds-9', '1'), false)
  assert.equal(await setApprovalSubjectVersion(f.db, f.alex, 'test_version', 'ds-9', '2'), true)
  const v = await getApprovalRequest(f.db, f.alex, id)
  assert.equal(v.subjectVersion, '2')
  assert.deepEqual(v.standing.stages.map((s) => [s.key, s.state, s.reopened]), [['design', 'open', true], ['engineering', 'open', false]])
  assert.deepEqual(v.history.map((d) => d.stale), [true])
  assert.equal(await setApprovalSubjectVersion(f.db, f.alex, 'test_version', 'never-asked', '2'), false)
  assert.equal((await latestApprovalRequestFor(f.db, f.alex, 'test_version', 'ds-9'))!.id, id)
  assert.equal(await latestApprovalRequestFor(f.db, f.alex, 'test_version', 'never-asked'), null)
})

test('withdrawing: the person who asked or an owner; the hook runs; a failing hook undoes the answer that would have closed the request', async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_version', { ...everyStage, stages: [everyStage.stages[0]] })
  await setStageReviewers(f.db, f.david, 'test_version', 'design', { teamId: null, primary: [f.eve.userId], alternate: [] })
  const id = await ask(f, f.alex, 'test_version')
  await assert.rejects(withdrawApprovalRequest(f.db, f.eve, id), MayNotWithdraw)
  await withdrawApprovalRequest(f.db, f.alex, id)
  assert.equal((await getApprovalRequest(f.db, f.alex, id)).status, 'withdrawn')
  assert.deepEqual(closed.at(-1), { type: 'test_version', status: 'withdrawn', id })
  const next = await ask(f, f.alex, 'test_version')
  await withdrawApprovalRequest(f.db, f.david, next)
  const third = await ask(f, f.alex, 'test_version')
  failNext = true
  await assert.rejects(decideApproval(f.db, f.eve, third, 'design', { outcome: 'approve', reason: '' }), /could not finish/)
  const v = await getApprovalRequest(f.db, f.alex, third)
  assert.equal(v.status, 'open')
  assert.equal(v.history.length, 0, 'the answer was rolled back with the closing')
})

test("another workspace cannot see a request, even by its id", async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_version', everyStage)
  const id = await ask(f, f.alex, 'test_version')
  const other = (await f.root.query(`insert into core.workspaces (name, slug) values ('Other', 'other-workspace') returning id`)).rows[0].id as string
  const outsider: RequestContext = { ...f.david, workspaceId: other, workspaceName: 'Other' }
  await assert.rejects(getApprovalRequest(f.root.inWorkspace(other), outsider, id), RequestNotFound)
  assert.equal((await f.root.inWorkspace(other).query(`select count(*)::int n from core.approval_requests`)).rows[0].n, 0)
})

test('a kind of item that stays open and follows settings: the latest final answer stands, nothing closes, and a stage turned off leaves open requests at once', async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_live', finalStage)
  const payments = await f.team('Payments')
  await setStageReviewers(f.db, f.david, 'test_live', 'legal', { teamId: null, primary: [f.alex.userId], alternate: [] })
  await setStageReviewers(f.db, f.david, 'test_live', 'final_decision', { teamId: null, primary: [f.david.userId], alternate: [] })
  const id = await ask(f, f.alex, 'test_live', payments)
  const before = closed.length
  let v = await decideApproval(f.db, f.david, id, 'final_decision', { outcome: 'approve', reason: '' })
  assert.equal(v.status, 'open')
  assert.equal(v.standing.outcome, 'approved')
  v = await decideApproval(f.db, f.david, id, 'final_decision', { outcome: 'reject', reason: 'A problem came up' })
  assert.equal(v.standing.outcome, 'rejected', 'a later No-go replaces the Go')
  assert.equal(closed.length, before, 'nothing closed, so no hook ran')
  // Settings apply to the request already under way.
  await setStageUsed(f.db, f.david, 'test_live', 'legal', payments, false)
  assert.deepEqual((await getApprovalRequest(f.db, f.alex, id)).standing.stages.map((s) => s.key), ['sales', 'final_decision'])
  await assert.rejects(decideApproval(f.db, f.alex, id, 'legal', { outcome: 'approve', reason: '' }), (e: Error) => e instanceof CannotDecide && e.problem === 'stage_unknown')
  await setStageUsed(f.db, f.david, 'test_live', 'legal', payments, true)
  assert.deepEqual((await getApprovalRequest(f.db, f.alex, id)).standing.stages.map((s) => s.key), ['legal', 'sales', 'final_decision'])
  // Withdrawing still closes.
  await withdrawApprovalRequest(f.db, f.alex, id)
  assert.equal((await getApprovalRequest(f.db, f.alex, id)).status, 'withdrawn')
})

test("the app's own version on read changes nothing stored; on an answer it moves the request first; the app may give the answer's id and its own open items", async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_live', finalStage)
  await setStageReviewers(f.db, f.david, 'test_live', 'legal', { teamId: null, primary: [f.alex.userId], alternate: [] })
  await setStageReviewers(f.db, f.david, 'test_live', 'final_decision', { teamId: null, primary: [f.david.userId], alternate: [] })
  const id = await ask(f, f.alex, 'test_live', null, 'brief-1')
  await decideApproval(f.db, f.alex, id, 'legal', { outcome: 'approve', reason: '' })
  const read = await getApprovalRequest(f.db, f.alex, id, { version: 'brief-2' })
  assert.equal(read.subjectVersion, 'brief-2')
  assert.deepEqual([read.standing.stages[0].state, read.standing.stages[0].reopened], ['open', true])
  assert.equal((await getApprovalRequest(f.db, f.alex, id)).subjectVersion, 'brief-1', 'reading wrote nothing')
  const answerId = '6f1c2a90-1d2e-4b3c-8a4d-5e6f7a8b9c0d'
  const mine = [{ step: 'legal', label: 'Legal', state: 'reopened', rationale: null }]
  const v = await decideApproval(f.db, f.david, id, 'final_decision', { outcome: 'approve', reason: '', version: 'brief-2', openItems: mine, decisionId: answerId })
  assert.equal(v.subjectVersion, 'brief-2')
  const final = v.history.find((d) => d.stageKey === 'final_decision')!
  assert.equal(final.id, answerId)
  assert.deepEqual(final.openItems, mine)
  assert.deepEqual(v.history.map((d) => d.stale), [true, false])
  assert.deepEqual(await f.audits('core.approval_requests'), ['requested', 'new version'])
})

test('ensuring a request opens one only when none is open, without a request permission (the app decides who acts)', async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_live', finalStage)
  const input = { subjectType: 'test_live', subjectId: 'launch-7', subjectVersion: 'b1', title: 'Launch 7', teamId: null }
  const first = await ensureApprovalRequest(f.db, f.counsel, input)
  assert.equal(await ensureApprovalRequest(f.db, f.alex, input), first)
  await withdrawApprovalRequest(f.db, f.david, first)
  assert.notEqual(await ensureApprovalRequest(f.db, f.alex, input), first, 'a closed request is not reused')
})

test(`a person who leaves hands over: the workspace ${T.approver}'s stage passes to its ${T.backup}, a team's own ${T.approver} goes with the team's ${T.backup}`, async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_live', finalStage)
  await saveApprovalWorkflow(f.db, f.david, 'test_version', everyStage)
  const payments = await f.team('Payments')
  await setStageReviewers(f.db, f.david, 'test_live', 'legal', { teamId: null, primary: [f.alex.userId], alternate: [f.eve.userId] })
  await setStageReviewers(f.db, f.david, 'test_live', 'legal', { teamId: payments, primary: [f.alex.userId], alternate: [f.finn.userId] })
  await setStageReviewers(f.db, f.david, 'test_version', 'design', { teamId: null, primary: [f.alex.userId], alternate: [] })
  const counts = await f.db.transaction((tx) => handOverApprovalRoles(tx, f.ws, f.alex.userId))
  assert.deepEqual(counts, { promoted: 1, ended: 3 })
  const left = (await f.root.query(`select s.key, r.team_id, r.role, r.user_id from core.approval_reviewers r join core.approval_workflow_stages s on s.id = r.stage_id order by s.key, r.role`)).rows
  assert.deepEqual(left.map((r) => [r.key, r.team_id, r.role, r.user_id]), [['legal', null, 'primary', f.eve.userId]])
})

test(`what waits on a person (A3a): stages in order wait their turn, a stage that needs everyone waits on each until they answer, ${T.a('backup')} is listed and marked covering when the ${T.approver} is away`, async () => {
  const f = await fixture()
  await saveApprovalWorkflow(f.db, f.david, 'test_version', { ...everyStage, inOrder: true })
  await setStageReviewers(f.db, f.david, 'test_version', 'design', { teamId: null, primary: [f.alex.userId], alternate: [f.finn.userId] })
  await setStageReviewers(f.db, f.david, 'test_version', 'engineering', { teamId: null, primary: [f.eve.userId, f.finn.userId], alternate: [] })
  const on = async (who: RequestContext) => (await approvalsWaitingOn(f.db, who)).map((w) => `${w.title}|${w.stageKey}|${w.role}${w.covering ? '|covering' : ''}`)
  const id = await ask(f, f.david, 'test_version')
  const title = `Item ${item}`
  assert.deepEqual(await on(f.alex), [`${title}|design|approver`])
  assert.deepEqual(await on(f.finn), [`${title}|design|backup`], `the ${T.backup} may answer too, so it is listed, not covering`)
  assert.deepEqual(await on(f.eve), [], 'engineering waits for design')
  const first = (await approvalsWaitingOn(f.db, f.alex))[0]
  assert.deepEqual([first.subjectLabel, first.path, first.reopened, first.requestId], ['Test version', null, false, id])
  await decideApproval(f.db, f.alex, id, 'design', { outcome: 'approve', reason: '' })
  assert.deepEqual(await on(f.alex), [])
  assert.deepEqual(await on(f.eve), [`${title}|engineering|approver`])
  assert.deepEqual(await on(f.finn), [`${title}|engineering|approver`])
  await decideApproval(f.db, f.eve, id, 'engineering', { outcome: 'approve', reason: '' })
  assert.deepEqual(await on(f.eve), [], 'answered')
  assert.deepEqual(await on(f.finn), [`${title}|engineering|approver`], 'everyone must answer: still waiting on Finn')
  await decideApproval(f.db, f.finn, id, 'engineering', { outcome: 'approve', reason: '' })
  assert.deepEqual(await on(f.finn), [], 'approved and closed')
  // The approver is away: the backup is asked now.
  await f.root.query(`update core.memberships set reviewing_unavailable = true where user_id = $1`, [f.alex.userId])
  const next = await ask(f, f.david, 'test_version')
  assert.deepEqual(await on(f.finn), [`Item ${item}|design|backup|covering`])
  // Withdrawn: nothing waits. The read-only visitor: nothing.
  await withdrawApprovalRequest(f.db, f.david, next)
  assert.deepEqual(await on(f.finn), [])
  assert.deepEqual(await approvalsWaitingOn(f.db, { ...f.alex, anonymous: true }), [])
})

// A kind whose workflow is defined in code (as Harmonic's is). The object is changed below, as a new release of the app would.
const codeFlow: WorkflowInput = JSON.parse(JSON.stringify(everyStage))
registerApprovalSubject({ type: 'test_coded', label: 'Test coded', onClosed: hook, workflow: codeFlow })

test("a workflow defined in code reaches the saved copy: a kept stage keeps its reviewers, a removed one goes, requests already asked keep their rules", async () => {
  const f = await fixture()
  await setStageReviewers(f.db, f.david, 'test_coded', 'engineering', { teamId: null, primary: [f.eve.userId], alternate: [] })
  await setStageReviewers(f.db, f.david, 'test_coded', 'design', { teamId: null, primary: [f.alex.userId], alternate: [] })
  const before = await ask(f, f.alex, 'test_coded')
  // The app's next release renames one stage, drops another and adds one.
  codeFlow.stages = [{ ...everyStage.stages[1], name: 'Engineering review' }, { key: 'legal', name: 'Legal', needs: 'any', isFinal: false, answers: yesNo }]
  try {
    const after = await ask(f, f.alex, 'test_coded')
    const v = await getApprovalRequest(f.db, f.alex, after)
    assert.deepEqual(v.standing.stages.map((s) => s.key), ['engineering', 'legal'])
    assert.deepEqual(v.standing.stages.find((s) => s.key === 'engineering')!.reviewers.primary, [f.eve.userId])
    const old = await getApprovalRequest(f.db, f.alex, before)
    assert.deepEqual(old.standing.stages.map((s) => s.key), ['design', 'engineering'])
    const saved = (await getApprovalWorkflow(f.db, f.sam, 'test_coded'))!
    assert.deepEqual(saved.stages.map((s) => s.name), ['Engineering review', 'Legal'])
    // Asking again with nothing changed writes nothing.
    await ask(f, f.alex, 'test_coded')
    assert.deepEqual(await f.audits('core.approval_workflows'), ['created', 'updated from the app'])
  } finally {
    codeFlow.stages = JSON.parse(JSON.stringify(everyStage.stages))
  }
})

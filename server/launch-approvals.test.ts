// Shared approvals, slice A2b: Launch's approvals are copied into the shared tables after every change, and the shared service works out the same thing
// Launch shows: which steps a team uses, who covers each, each step's state (ready, changes needed, reopened, waiting, missing), the final decision, and
// the very same answers (same ids). Launch still reads its own tables; this is the proof that slice A2c can switch the reads. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { T } from '../shared/terms.mjs'
import { createApp } from './app.js'
import { createDemoDatabase, setApprovers } from './test-utils.js'
import { launchBriefKey, launchForSystem } from './launches.js'
import { latestApprovalRequestFor } from './approvals.js'
import { LAUNCH_SUBJECT, launchAnswerFor, launchStatesFrom, outcomeForLaunchAnswer } from './launch-approvals.js'
import type { Db } from './db.js'
import type { RequestContext } from './context.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const TOKEN = { DEV_TOKEN: 's3cret' }
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

async function fixture(options: { anchor?: boolean } = {}) {
  const { pglite: pg, db: root } = await createDemoDatabase(options)
  const as = (who?: string) => createApp({ env: { ...TOKEN, ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => root })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) =>
    app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const owner = as()
  const ws = (await root.query(`select id from core.workspaces where slug = 'demo'`)).rows[0]?.id ?? (await root.query(`select id from core.workspaces order by created_at limit 1`)).rows[0].id
  const db: Db = root.inWorkspace(ws)
  const david = (await root.query(`select u.id, u.display_name, u.email from core.users u join core.memberships m on m.user_id = u.id where m.workspace_id = $1 and m.role = 'owner' order by m.created_at limit 1`, [ws])).rows[0]
  const system: RequestContext = { anonymous: false, userId: david.id, workspaceId: ws, role: 'owner', teams: {}, email: david.email, displayName: david.display_name, avatarUrl: null, workspaceName: 'Demo', via: 'token', external: false }
  const reviewer = (who: string, steps: string[], teams: 'all' | string[] = 'all', role: 'primary' | 'alternate' = 'primary') => setApprovers((m, p, b) => call(owner, m, p, b), who, steps, role, teams)
  return { pg, root, db, ws, as, call, owner, system, reviewer }
}

/** Launch's own view and the shared service's view of one launch agree on everything the switch in A2c depends on. */
async function agree(f: Awaited<ReturnType<typeof fixture>>, launchId: string, note: string): Promise<boolean> {
  const old = (await launchForSystem(f.db, f.ws, launchId))!
  const answers = (await f.db.query(`select id from delivery.launch_answers where launch_id = $1 order by id`, [launchId])).rows.map((r) => r.id as string)
  const view = await latestApprovalRequestFor(f.db, f.system, LAUNCH_SUBJECT, launchId, { version: (await launchBriefKey(f.db, f.ws, launchId))! })
  if (!answers.length) {
    assert.equal(view, null, `${note}: no answers, no request`)
    return false
  }
  assert.ok(view, `${note}: a launch with answers has a request`)
  assert.equal(view.status, 'open', `${note}: a launch's request never closes`)
  const used = old.steps.filter((s) => s.used)
  assert.deepEqual(view.standing.stages.map((s) => s.key), used.map((s) => s.step), `${note}: the steps the team uses`)
  assert.deepEqual(launchStatesFrom(view), Object.fromEntries(used.map((s) => [s.step, s.state])), `${note}: each step's state`)
  const stages = view.standing.stages
  for (const s of used) {
    const stage = stages.find((x) => x.key === s.step)!
    assert.deepEqual(stage.reviewers.primary, s.reviewers.primary.map((p) => p.userId), `${note}: ${s.step} ${T.approvers}`)
    assert.deepEqual(stage.reviewers.alternate, s.reviewers.alternate.map((p) => p.userId), `${note}: ${s.step} ${T.backups}`)
  }
  const final = launchStatesFrom(view).final_decision
  const summary = final === 'reopened' ? 'reopened' : ['go', 'go_with_conditions', 'no_go'].includes(final) ? final : 'preparing'
  assert.equal(summary, old.summary.state, `${note}: the launch's decision`)
  assert.deepEqual(view.history.map((d) => d.id).sort(), answers, `${note}: the same answers, by id`)
  for (const d of view.history) {
    const a = (await f.db.query(`select step, answer, rationale, brief_key from delivery.launch_answers where id = $1`, [d.id])).rows[0]
    assert.deepEqual([d.stageKey, launchAnswerFor(d.stageKey, d.outcome), d.reason, d.subjectVersion], [a.step, a.answer, a.rationale, a.brief_key], `${note}: answer ${d.id}`)
  }
  return true
}

test('the words map both ways: every Launch answer has one outcome and comes back as itself', () => {
  for (const [step, answer] of [['legal', 'ready'], ['legal', 'ready_with_conditions'], ['legal', 'changes_needed'], ['legal', 'not_applicable'], ['final_decision', 'go'], ['final_decision', 'go_with_conditions'], ['final_decision', 'no_go']]) {
    assert.equal(launchAnswerFor(step, outcomeForLaunchAnswer(answer)), answer)
  }
})

test('through a whole launch (answers, a changed mind, a step turned off, Go then No-go, a new brief, someone leaving) the shared copy agrees with Launch', async () => {
  const f = await fixture()
  const alex = f.as('alex')
  const sam = f.as('sam')
  const david = f.as()
  const project = (await f.root.query(`select id from core.projects where name = 'Clinic booking, usability round 1'`)).rows[0].id
  const general = (await f.root.query(`select id from core.teams where is_default`)).rows[0].id
  const launch = await (await f.call(alex, 'POST', `/projects/${project}/launch`, {})).json()
  await agree(f, launch.id, 'new launch')
  await f.reviewer('alex', ['legal'])
  await f.reviewer('david', ['final_decision', 'product_leadership'])
  await f.reviewer('sam', ['marketing'])
  await f.reviewer('alex', ['marketing'], 'all', 'alternate')
  assert.equal((await f.call(alex, 'PUT', `/launches/${launch.id}/steps/legal`, { answer: 'ready' })).status, 200)
  await agree(f, launch.id, 'first answer')
  await f.call(alex, 'PUT', `/launches/${launch.id}/steps/legal`, { answer: 'changes_needed', rationale: 'The consent wording is missing.' })
  await f.call(sam, 'PUT', `/launches/${launch.id}/steps/marketing`, { answer: 'ready_with_conditions', rationale: 'Needs the press page first.' })
  await agree(f, launch.id, 'a changed mind')
  // The team turns sales off: it leaves the launch at once.
  assert.equal((await f.call(f.owner, 'PUT', `/approvals/steps/sales`, { approver: null, backup: null, teams: { [general]: { mode: 'off' } } })).status, 200)
  await agree(f, launch.id, 'sales turned off')
  await f.call(david, 'PUT', `/launches/${launch.id}/steps/final_decision`, { answer: 'go_with_conditions', rationale: 'Docs follow within a week.' })
  await agree(f, launch.id, 'go with conditions')
  await f.call(david, 'PUT', `/launches/${launch.id}/steps/final_decision`, { answer: 'no_go', rationale: 'A safety issue came up.' })
  await agree(f, launch.id, 'then no-go')
  // A new brief reopens every answer; a new answer counts again.
  assert.equal((await f.call(alex, 'PATCH', `/launches/${launch.id}`, { briefNotes: 'Now includes the reminder emails.' })).status, 200)
  await agree(f, launch.id, 'new brief')
  await f.call(alex, 'PUT', `/launches/${launch.id}/steps/legal`, { answer: 'ready' })
  await agree(f, launch.id, 'answered on the new brief')
  // Sam leaves: marketing passes to its backup.
  const members = (await (await f.call(f.owner, 'GET', '/members')).json()).data as { id: string; email: string }[]
  assert.equal((await f.call(f.owner, 'DELETE', `/members/${members.find((m) => m.email.startsWith('sam@'))!.id}`)).status, 204)
  await agree(f, launch.id, 'a reviewer left')
})

test('the Anchor CX demo, as loaded, agrees for every launch', async () => {
  const f = await fixture({ anchor: true })
  const launches = (await f.db.query(`select id from delivery.launches order by created_at`)).rows
  assert.ok(launches.length >= 1)
  let answered = 0
  for (const l of launches) if (await agree(f, l.id, `launch ${l.id}`)) answered += 1
  assert.ok(answered >= 1, 'the demo has an answered launch to compare')
})

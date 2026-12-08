// Shared approvals, slice A4: owners set who reviews each stage of a kind of item, and which stages a team uses, through the API. The stages and answers
// come from the app (registered in code); the workspace gets its own copy on the first change. Launch is set on its own screen and is refused here.
// Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { T } from '../shared/terms.mjs'
import { approvalsWaitingOn, openApprovalRequest, registerApprovalSubject } from './approvals.js'
import type { RequestContext } from './context.js'
import type { Db } from './db.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}

const yesNo = [
  { outcome: 'approve' as const, label: 'Approve', needsReason: false },
  { outcome: 'reject' as const, label: 'Reject', needsReason: true },
]
registerApprovalSubject({
  type: 'settings_version',
  label: 'Design system version',
  workflow: {
    name: 'Design system version',
    decidedBy: 'final_stage',
    inOrder: true,
    stages: [
      { key: 'design', name: 'Design', needs: 'any', isFinal: false, answers: yesNo },
      { key: 'engineering', name: 'Engineering', needs: 'all', isFinal: false, answers: yesNo },
      { key: 'release', name: 'Release', needs: 'any', isFinal: true, answers: yesNo },
    ],
  },
})

const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

async function fixture() {
  const { db: root } = await createDemoDatabase()
  const as = (who?: string) => createApp({ env: { DEV_TOKEN: 's3cret', ...(who ? { DEV_USER_EMAIL: `${who}@demo.signalflow.example` } : {}) }, getDb: () => root })
  const call = async (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: res.status === 204 ? null : await res.json() }
  }
  const owner = as()
  const editor = as('alex')
  const ws = (await root.query(`select id from core.workspaces order by created_at limit 1`)).rows[0].id as string
  const idOf = async (who: string) => (await root.query(`select id from core.users where email = $1`, [`${who}@demo.signalflow.example`])).rows[0].id as string
  const db: Db = root.inWorkspace(ws)
  return { root, db, ws, owner, editor, call, idOf }
}

test('owners list the kinds of item; Launch says its settings are on its own screen; nobody else may look', async () => {
  const f = await fixture()
  const kinds = await f.call(f.owner, 'GET', '/approval-workflows')
  assert.equal(kinds.status, 200)
  const by = Object.fromEntries(kinds.body.data.map((k: any) => [k.subjectType, k]))
  assert.deepEqual([by.launch?.settingsHere, by.settings_version?.settingsHere, by.settings_version?.label], [false, true, 'Design system version'])
  assert.equal((await f.call(f.editor, 'GET', '/approval-workflows')).status, 403)
  assert.equal((await f.call(f.editor, 'GET', '/approval-workflows/settings_version')).status, 403)
})

test(`the app's stages show before anything is saved; the first change saves the workspace's copy; ${T.approvers} and ${T.backups} for every team and for one team; a team turns a stage off`, async () => {
  const f = await fixture()
  const alex = await f.idOf('alex')
  const sam = await f.idOf('sam')
  const first = await f.call(f.owner, 'GET', '/approval-workflows/settings_version')
  assert.equal(first.status, 200)
  assert.deepEqual([first.body.saved, first.body.version, first.body.inOrder, first.body.decidedBy], [false, null, true, 'final_stage'])
  assert.deepEqual(first.body.stages.map((s: any) => [s.key, s.needs, s.isFinal, s.answers.join('/'), s.reviewers.length]), [
    ['design', 'any', false, 'Approve/Reject', 0],
    ['engineering', 'all', false, 'Approve/Reject', 0],
    ['release', 'any', true, 'Approve/Reject', 0],
  ])
  assert.ok(first.body.people.some((p: any) => p.userId === alex) && first.body.teams.length >= 1)
  const count = async () => Number((await f.root.query(`select count(*)::int as n from core.approval_workflows where subject_type = 'settings_version'`)).rows[0].n)
  assert.equal(await count(), 0, 'reading writes nothing')

  const set = await f.call(f.owner, 'PUT', '/approval-workflows/settings_version/stages/design/reviewers', { teamId: null, approvers: [alex], backups: [sam] })
  assert.equal(set.status, 200, JSON.stringify(set.body))
  assert.deepEqual([set.body.saved, set.body.version], [true, 1])
  assert.deepEqual(set.body.stages[0].reviewers, [{ teamId: null, approvers: [alex], backups: [sam] }])
  assert.equal(await count(), 1)
  // One team has its own.
  const made = await f.call(f.owner, 'POST', '/teams', { name: 'Design systems' })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  const team = made.body.id as string
  const own = await f.call(f.owner, 'PUT', '/approval-workflows/settings_version/stages/design/reviewers', { teamId: team, approvers: [sam], backups: [] })
  assert.deepEqual(own.body.stages[0].reviewers, [{ teamId: null, approvers: [alex], backups: [sam] }, { teamId: team, approvers: [sam], backups: [] }])
  // That team does not use engineering; the final stage cannot be turned off.
  const off = await f.call(f.owner, 'PUT', `/approval-workflows/settings_version/stages/engineering/teams/${team}`, { used: false })
  assert.deepEqual(off.body.stages[1].notUsedBy, [team])
  const final = await f.call(f.owner, 'PUT', `/approval-workflows/settings_version/stages/release/teams/${team}`, { used: false })
  assert.deepEqual([final.status, final.body.error.code], [422, 'final_always_used'])
  const back = await f.call(f.owner, 'PUT', `/approval-workflows/settings_version/stages/engineering/teams/${team}`, { used: true })
  assert.deepEqual(back.body.stages[1].notUsedBy, [])
  // Every change is audited.
  const verbs = (await f.root.query(`select entity, verb from core.audit_log where entity like 'core.approval_%' order by created_at, id`)).rows.map((r) => `${r.entity}:${r.verb}`)
  assert.deepEqual(verbs, ['core.approval_workflows:created', 'core.approval_reviewers:set', 'core.approval_reviewers:set', 'core.approval_stage_teams:stage not used', 'core.approval_stage_teams:stage used'])
  // The log names people and the team, and is listed with who reviews in the audit log.
  const named = (await f.root.query(`select after from core.audit_log where entity = 'core.approval_reviewers' order by created_at desc, id desc limit 1`)).rows[0].after
  const samName = (await f.root.query(`select display_name from core.users where id = $1`, [sam])).rows[0].display_name
  assert.deepEqual(typeof named === 'string' ? JSON.parse(named) : named, { kind: 'settings_version', stage: 'design', team: 'Design systems', approvers: [samName], backups: [] })
  const log = await f.call(f.owner, 'GET', '/audit?group=reviewers')
  assert.ok(log.body.data.some((e: any) => e.entity === 'core.approval_reviewers'), JSON.stringify(log.body).slice(0, 300))
  // A request opened now asks the people set here.
  const owner = (await f.root.query(`select u.id, u.email, u.display_name from core.users u join core.memberships m on m.user_id = u.id where m.role = 'owner' order by m.created_at limit 1`)).rows[0]
  const ctx = (userId: string, role: 'owner' | 'editor'): RequestContext => ({ anonymous: false, userId, workspaceId: f.ws, role, teams: {}, email: '', displayName: '', avatarUrl: null, workspaceName: 'Demo', via: 'token', external: false })
  await openApprovalRequest(f.db, ctx(owner.id, 'owner'), { subjectType: 'settings_version', subjectId: 'ds-2.4', subjectVersion: '2.4', title: 'Version 2.4', teamId: null })
  const waiting = (await approvalsWaitingOn(f.db, ctx(alex, 'editor'))).map((w) => [w.title, w.stageKey, w.role])
  // terms:ignore  a stored role value, not a word people read
  assert.deepEqual(waiting, [['Version 2.4', 'design', 'approver']])
})

test(`refusals say why: the same person twice, ${T.a('backup')} with no ${T.approver}, a non-member, an unknown stage, kind or team, an editor, and Launch`, async () => {
  const f = await fixture()
  const alex = await f.idOf('alex')
  const put = (path: string, body: unknown, app = f.owner) => f.call(app, 'PUT', path, body)
  const code = async (p: Promise<{ status: number; body: any }>) => {
    const r = await p
    return `${r.status} ${r.body?.error?.code ?? ''}`
  }
  const reviewers = '/approval-workflows/settings_version/stages/design/reviewers'
  assert.equal(await code(put(reviewers, { teamId: null, approvers: [alex], backups: [alex] })), '422 bad_reviewers')
  assert.equal(await code(put(reviewers, { teamId: null, approvers: [], backups: [alex] })), '422 bad_reviewers')
  assert.equal(await code(put(reviewers, { teamId: null, approvers: ['00000000-0000-4000-8000-000000000009'], backups: [] })), '422 not_a_member')
  assert.equal(await code(put('/approval-workflows/settings_version/stages/nope/reviewers', { teamId: null, approvers: [alex], backups: [] })), '404 not_found')
  assert.equal(await code(put('/approval-workflows/no_such_kind/stages/design/reviewers', { teamId: null, approvers: [alex], backups: [] })), '404 not_found')
  assert.equal(await code(put(reviewers, { teamId: '00000000-0000-4000-8000-000000000009', approvers: [alex], backups: [] })), '404 not_found')
  assert.equal(await code(put(reviewers, { teamId: null, approvers: [alex], backups: [] }, f.editor)), '403 forbidden')
  assert.equal(await code(put(reviewers, { teamId: null, approvers: 'alex', backups: [] })), '422 validation_failed')
  // Launch's settings are on its own screen: the copy here would be undone by the next copy, so it is refused and nothing changes.
  const before = (await f.root.query(`select count(*)::int as n from core.approval_reviewers`)).rows[0].n
  assert.equal(await code(f.call(f.owner, 'GET', '/approval-workflows/launch')), '409 settings_elsewhere')
  assert.equal(await code(put('/approval-workflows/launch/stages/legal/reviewers', { teamId: null, approvers: [alex], backups: [] })), '409 settings_elsewhere')
  assert.equal((await f.root.query(`select count(*)::int as n from core.approval_reviewers`)).rows[0].n, before)
})

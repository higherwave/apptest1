// Shared approvals, slice A5: every Harmonic design system release goes through approval. An owner asks; Design, Engineering and Accessibility are asked
// at once; the version is written by itself on the last approval, as the person who asked. A draft edit reopens every stage; a draft back to the release
// withdraws the request; a restore is asked for the same way. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { createDemoDatabase } from './test-utils.js'
import { recordingMailer } from './mailer.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}

const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
const STAGES = ['design', 'engineering', 'accessibility'] as const

// David owns the demo. Ana approves Design, Ben Engineering and Cy Accessibility; Dee is Ben's backup. Real-looking addresses, so the email goes out.
async function fixture() {
  const { db: root } = await createDemoDatabase()
  const mailer = recordingMailer()
  const ws = (await root.query(`select id from core.workspaces order by created_at limit 1`)).rows[0].id as string
  const person = async (key: string) => {
    const id = (await root.query(`insert into core.users (email, display_name) values ($1, $2) returning id`, [`${key}@acme.co`, `${key[0].toUpperCase()}${key.slice(1)} Lee`])).rows[0].id as string
    await root.query(`insert into core.memberships (workspace_id, user_id, role) values ($1, $2, 'editor')`, [ws, id])
    return id
  }
  const ids = { ana: await person('ana'), ben: await person('ben'), cy: await person('cy'), dee: await person('dee') }
  const as = (email?: string) => createApp({ env: { DEV_TOKEN: 's3cret', APP_URL: 'https://sf.test', ...(email ? { DEV_USER_EMAIL: email } : {}) }, getDb: () => root, mailer })
  const apps = { owner: as(), alex: as('alex@demo.signalflow.example'), ana: as('ana@acme.co'), ben: as('ben@acme.co'), cy: as('cy@acme.co'), dee: as('dee@acme.co') }
  type Who = keyof typeof apps
  const call = async (who: Who, method: string, path: string, body?: unknown) => {
    const res = await apps[who].request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: res.status === 204 ? null : await res.json() }
  }
  assert.equal((await call('owner', 'PUT', '/timbre/preview', { enabled: true })).status, 200)
  const assign = async (stage: string, approvers: string[], backups: string[] = []) =>
    assert.equal((await call('owner', 'PUT', `/approval-workflows/design_system_version/stages/${stage}/reviewers`, { teamId: null, approvers, backups })).status, 200)
  const assignAll = async () => {
    await assign('design', [ids.ana])
    await assign('engineering', [ids.ben], [ids.dee])
    await assign('accessibility', [ids.cy])
  }
  const set = (id: string, value: string) => call('owner', 'PUT', `/timbre/design-system/items/${id}`, { value })
  const latest = async () => (await call('owner', 'GET', '/timbre/design-system')).body.latest as number | null
  return { root, ws, ids, mailer, call, assign, assignAll, set, latest }
}

test('asking is refused while a stage has nobody; only owners may ask; nothing is written until the last stage approves', async () => {
  const f = await fixture()
  await f.set('primary', '#1d4ed8')
  const none = await f.call('owner', 'POST', '/timbre/design-system/release', { note: 'Brand blue' })
  assert.equal(none.status, 409)
  assert.equal(none.body.error.code, 'reviewers_missing')
  assert.match(none.body.error.message, /Design, Engineering, Accessibility/)

  await f.assign('design', [f.ids.ana])
  const some = await f.call('owner', 'POST', '/timbre/design-system/release', {})
  assert.match(some.body.error.message, /Engineering, Accessibility/)
  assert.doesNotMatch(some.body.error.message, /Design,/)

  await f.assignAll()
  assert.equal((await f.call('alex', 'POST', '/timbre/design-system/release', {})).status, 403)
  const asked = await f.call('owner', 'POST', '/timbre/design-system/release', { note: 'Brand blue' })
  assert.equal(asked.status, 202)
  assert.equal(asked.body.approval.status, 'open')
  assert.equal(asked.body.approval.title, 'Version 1')
  assert.equal(asked.body.approval.note, 'Brand blue')
  assert.equal(asked.body.approval.changes, 1)
  assert.deepEqual(asked.body.approval.stages.map((s: any) => [s.name, s.state, s.approvers, s.backups]), [
    ['Design', 'open', ['Ana Lee'], []],
    ['Engineering', 'open', ['Ben Lee'], ['Dee Lee']],
    ['Accessibility', 'open', ['Cy Lee'], []],
  ])
  assert.equal(asked.body.approval.canWithdraw, true)
  assert.equal((await f.call('owner', 'POST', '/timbre/design-system/release', {})).body.error.code, 'already_asked')

  // Each approver is asked, by email, once; a backup is asked only when every approver of the stage is away.
  const to = f.mailer.sent.map((m) => m.to).sort()
  assert.deepEqual(to, ['ana@acme.co', 'ben@acme.co', 'cy@acme.co'])

  // Each sees only their own stage to answer.
  assert.deepEqual((await f.call('ana', 'GET', '/timbre/approval')).body.approval.canAnswer, ['design'])
  assert.deepEqual((await f.call('dee', 'GET', '/timbre/approval')).body.approval.canAnswer, ['engineering'])
  assert.equal((await f.call('ana', 'POST', '/timbre/approval/answers', { stage: 'engineering', outcome: 'approve' })).status, 403)
  const noReason = await f.call('ben', 'POST', '/timbre/approval/answers', { stage: 'engineering', outcome: 'request_changes' })
  assert.equal([noReason.status, noReason.body.error.code].join(' '), '422 reason_needed')

  assert.equal((await f.call('ana', 'POST', '/timbre/approval/answers', { stage: 'design', outcome: 'approve' })).status, 200)
  assert.equal((await f.call('dee', 'POST', '/timbre/approval/answers', { stage: 'engineering', outcome: 'approve' })).status, 200)
  assert.equal(await f.latest(), null, 'nothing is released before the last stage')
  // Asking for changes keeps it open; the same stage can approve later.
  const changes = await f.call('cy', 'POST', '/timbre/approval/answers', { stage: 'accessibility', outcome: 'request_changes', reason: 'Check the focus ring' })
  assert.equal(changes.body.approval.status, 'open')
  assert.equal(changes.body.approval.stages[2].state, 'changes_requested')
  assert.deepEqual(changes.body.approval.canAnswer, ['accessibility'])
  const last = await f.call('cy', 'POST', '/timbre/approval/answers', { stage: 'accessibility', outcome: 'approve' })
  assert.equal(last.status, 200)
  assert.equal(last.body.approval.status, 'approved')
  assert.equal(last.body.approval.releasedNumber, 1)
  assert.equal(last.body.latest, 1)
  assert.equal(last.body.unreleased, false)
  assert.deepEqual(last.body.approval.history.map((h: any) => [h.stage, h.by, h.answer]), [
    ['Design', 'Ana Lee', 'Approve'],
    ['Engineering', 'Dee Lee', 'Approve'],
    ['Accessibility', 'Cy Lee', 'Request changes'],
    ['Accessibility', 'Cy Lee', 'Approve'],
  ])

  // The version is published as the person who asked, with the note, and the versions list says who approved each stage.
  const versions = (await f.call('owner', 'GET', '/timbre/versions')).body.versions
  assert.equal(versions[0].number, 1)
  assert.equal(versions[0].note, 'Brand blue')
  assert.match(versions[0].publishedBy, /David/)
  assert.deepEqual(versions[0].approvals.map((a: any) => [a.stage, a.by]), [['Design', 'Ana Lee'], ['Engineering', 'Dee Lee'], ['Accessibility', 'Cy Lee']])
  const audit = (await f.root.query(`select verb from core.audit_log where entity = 'core.timbre_versions'`)).rows.map((r: any) => r.verb)
  assert.deepEqual(audit, ['released'])
})

test('a draft edit reopens every stage on the new layer; a draft back to the release withdraws the request; a rejection releases nothing', async () => {
  const f = await fixture()
  await f.assignAll()
  await f.set('primary', '#1d4ed8')
  assert.equal((await f.call('owner', 'POST', '/timbre/design-system/release', {})).status, 202)
  await f.call('ana', 'POST', '/timbre/approval/answers', { stage: 'design', outcome: 'approve' })
  await f.call('ben', 'POST', '/timbre/approval/answers', { stage: 'engineering', outcome: 'approve' })

  // An edit while waiting: the proposal follows the draft, and the earlier answers no longer count.
  await f.set('radius', '4')
  const after = (await f.call('owner', 'GET', '/timbre/approval')).body.approval
  assert.equal(after.status, 'open')
  assert.equal(after.changes, 2, JSON.stringify(after))
  assert.deepEqual(after.stages.map((s: any) => [s.key, s.state, s.reopened]), [
    ['design', 'open', true],
    ['engineering', 'open', true],
    ['accessibility', 'open', false],
  ])
  assert.deepEqual(after.history.map((h: any) => h.stale), [true, true])
  await f.call('cy', 'POST', '/timbre/approval/answers', { stage: 'accessibility', outcome: 'approve' })
  assert.equal(await f.latest(), null, 'the stale answers do not release it')

  // Putting the draft back where the release is (nothing released yet: no changes) withdraws it.
  assert.equal((await f.call('owner', 'POST', '/timbre/design-system/discard')).status, 200)
  assert.equal((await f.call('owner', 'GET', '/timbre/approval')).body.approval.status, 'withdrawn')

  // A rejection, with a reason, closes it with nothing released.
  await f.set('primary', '#1d4ed8')
  assert.equal((await f.call('owner', 'POST', '/timbre/design-system/release', {})).status, 202)
  const no = await f.call('cy', 'POST', '/timbre/approval/answers', { stage: 'accessibility', outcome: 'reject', reason: 'Focus ring too faint' })
  assert.equal(no.status, 200)
  assert.equal(no.body.approval.status, 'rejected')
  assert.equal(no.body.approval.history.at(-1).reason, 'Focus ring too faint')
  assert.equal(await f.latest(), null)
  assert.equal((await f.call('cy', 'POST', '/timbre/approval/answers', { stage: 'design', outcome: 'approve' })).body.error.code, 'not_open')

  // An owner may withdraw; an editor may not.
  assert.equal((await f.call('owner', 'POST', '/timbre/design-system/release', {})).status, 202)
  assert.equal((await f.call('alex', 'POST', '/timbre/approval/withdraw')).status, 403)
  assert.equal((await f.call('owner', 'POST', '/timbre/approval/withdraw')).body.approval.status, 'withdrawn')
  assert.equal((await f.call('owner', 'POST', '/timbre/approval/withdraw')).status, 409)
})

test('a restore is asked for too, ignores draft edits while waiting, and on approval writes the copy and resets the draft', async () => {
  const f = await fixture()
  await f.assignAll()
  const approveAll = async () => {
    for (const [stage, who] of [['design', 'ana'], ['engineering', 'ben'], ['accessibility', 'cy']] as const) {
      assert.equal((await f.call(who, 'POST', '/timbre/approval/answers', { stage, outcome: 'approve' })).status, 200)
    }
  }
  await f.set('primary', '#1d4ed8')
  await f.call('owner', 'POST', '/timbre/design-system/release', {})
  await approveAll()
  await f.set('radius', '4')
  await f.call('owner', 'POST', '/timbre/design-system/release', {})
  await approveAll()
  assert.equal(await f.latest(), 2)

  const r = await f.call('owner', 'POST', '/timbre/versions/1/restore')
  assert.equal(r.status, 202)
  assert.equal(r.body.approval.title, 'Version 3 (restores version 1)')
  assert.equal(r.body.approval.restoredFrom, 1)
  // A draft edit does not change what a restore brings back.
  await f.set('radius', '8')
  assert.deepEqual((await f.call('owner', 'GET', '/timbre/approval')).body.approval.stages.map((s: any) => s.reopened), [false, false, false])
  await approveAll()
  assert.equal(await f.latest(), 3)
  const v3 = (await f.root.query(`select overrides, restored_from from core.timbre_versions where workspace_id = $1 and number = 3`, [f.ws])).rows[0]
  assert.deepEqual([v3.overrides, v3.restored_from], [{ primary: '#1d4ed8' }, 1])
  const draft = (await f.root.query(`select item, value from core.timbre_overrides where workspace_id = $1`, [f.ws])).rows
  assert.deepEqual(draft, [{ item: 'primary', value: '#1d4ed8' }])
  assert.equal((await f.call('owner', 'POST', '/timbre/versions/3/restore')).body.error.code, 'nothing_to_release')
})

test('a Harmonic version waiting for an answer shows in the cross-product list of what waits on a person', async () => {
  const f = await fixture()
  await f.assignAll()
  await f.set('primary', '#1d4ed8')
  await f.call('owner', 'POST', '/timbre/design-system/release', {})
  const waiting = await f.call('ana', 'GET', '/approvals/waiting')
  assert.equal(waiting.status, 200)
  const mine = waiting.body.data.filter((w: any) => w.subjectType === 'design_system_version')
  assert.equal(mine.length, 1)
  assert.equal(mine[0].title, 'Version 1')
  assert.match(mine[0].path, /\/timbre\/system\?panel=approval/)
})

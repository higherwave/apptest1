// Shared approvals, slice A3b: the messages the service sends for kinds of item that do not send their own. What is due comes from where a request
// stands, so sending again sends nothing new; the hourly job catches up and retries. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDemoDatabase } from './test-utils.js'
import { recordingMailer } from './mailer.js'
import { T } from '../shared/terms.mjs'
import type { Db } from './db.js'
import type { RequestContext } from './context.js'
import { decideApproval, kindsWithMessages, openApprovalRequest, registerApprovalSubject, saveApprovalWorkflow, setApprovalSubjectVersion, setStageReviewers, withdrawApprovalRequest } from './approvals.js'
import { approvalMessageText, runApprovalMessages, sendApprovalMessages } from './approval-messages.js'
import { listInbox } from './inbox.js'
import type { SlackClient } from './slack.js'
import './launch-approvals.js'

registerApprovalSubject({ type: 'msg_version', label: 'Design system version', path: (r, stage) => `/things/${r.subjectId}?stage=${stage}` })

const yesNo = [
  { outcome: 'approve' as const, label: 'Approve', needsReason: false },
  { outcome: 'request_changes' as const, label: 'Request changes', needsReason: true },
  { outcome: 'reject' as const, label: 'Reject', needsReason: true },
]

async function fixture() {
  const { db: root } = await createDemoDatabase()
  const ws = (await root.query(`select id from core.workspaces order by created_at limit 1`)).rows[0].id as string
  const db: Db = root.inWorkspace(ws)
  // Real-looking addresses, so the email goes out (a .example address is held, as for Launch).
  const person = async (key: string, role: 'owner' | 'editor', domain = 'acme.co'): Promise<RequestContext> => {
    const email = `${key}@${domain}`
    const id = (await root.query(`insert into core.users (email, display_name) values ($1, $2) returning id`, [email, `${key[0].toUpperCase()}${key.slice(1)} Lee`])).rows[0].id as string
    await root.query(`insert into core.memberships (workspace_id, user_id, role) values ($1, $2, $3)`, [ws, id, role])
    return { anonymous: false, userId: id, workspaceId: ws, role, teams: {}, email, displayName: key, avatarUrl: null, workspaceName: 'Demo', via: 'token', external: false }
  }
  const owner = await person('olivia', 'owner')
  const ana = await person('ana', 'editor')
  const ben = await person('ben', 'editor')
  const cy = await person('cy', 'editor')
  const placeholder = await person('pat', 'editor', 'demo.signalflow.example')
  await saveApprovalWorkflow(db, owner, 'msg_version', {
    name: 'Design system version',
    decidedBy: 'every_stage',
    inOrder: true,
    stages: [
      { key: 'design', name: 'Design', needs: 'any', isFinal: false, answers: yesNo },
      { key: 'engineering', name: 'Engineering', needs: 'all', isFinal: false, answers: yesNo },
    ],
  })
  await setStageReviewers(db, owner, 'msg_version', 'design', { teamId: null, primary: [ana.userId], alternate: [ben.userId] })
  await setStageReviewers(db, owner, 'msg_version', 'engineering', { teamId: null, primary: [ben.userId, cy.userId], alternate: [] })
  const mailer = recordingMailer()
  const deps = { db, env: { APP_URL: 'https://app.acme.co' }, mailer }
  let n = 0
  const ask = (title?: string) => {
    n++
    return openApprovalRequest(db, owner, { subjectType: 'msg_version', subjectId: `v${n}`, subjectVersion: '1', title: title ?? `Version ${n}`, teamId: null })
  }
  const send = (id: string) => sendApprovalMessages(deps, ws, id)
  const mails = () => mailer.sent.map((m) => `${m.to.split('@')[0]}: ${m.subject}`)
  return { root, db, ws, owner, ana, ben, cy, placeholder, mailer, deps, ask, send, mails }
}

test('the words of each message, with the kind of item and its title, and nothing of its content', () => {
  const p = { requestId: 'r', subjectType: 'msg_version', subjectLabel: 'Design system version', subjectId: 'v1', title: '2.4', path: '/x', stageName: 'Design' }
  assert.equal(approvalMessageText({ kind: 'approval.requested', payload: p }).subject, 'Signal Flow: Design system version "2.4" needs your answer')
  assert.deepEqual(approvalMessageText({ kind: 'approval.requested', payload: { ...p, reopened: true } }).lines, ['Design system version "2.4" has a new version since your answer.', 'Design: your answer is needed again.'])
  assert.deepEqual(approvalMessageText({ kind: 'approval.changes_requested', payload: { ...p, by: 'Ana Lee' } }).lines, ['Ana Lee asked for changes at Design.'])
  assert.equal(approvalMessageText({ kind: 'approval.decided', payload: { ...p, outcome: 'approved' } }).subject, 'Signal Flow: Design system version "2.4" was approved')
  assert.equal(approvalMessageText({ kind: 'approval.decided', payload: { ...p, outcome: 'rejected' } }).subject, 'Signal Flow: Design system version "2.4" was not approved')
})

test('a request from asking to approved: each person is told once, when their stage is reached; changes and the result go to the person who asked', async () => {
  const f = await fixture()
  const id = await f.ask('2.4')
  assert.deepEqual(await f.send(id), { sent: 1, held: 0, failed: 0 })
  assert.deepEqual(f.mails(), ['ana: Signal Flow: Design system version "2.4" needs your answer'], `the ${T.approver} only: the ${T.backup} is not asked while they are here`)
  assert.match(f.mailer.sent[0].text, /Design: your answer is needed\.\n\nOpen it: https:\/\/app\.acme\.co\/things\/v1\?stage=design/)
  assert.deepEqual(await f.send(id), { sent: 0, held: 0, failed: 0 }, 'sending again sends nothing new')
  // The bell lists it.
  const bell = await listInbox(f.db, f.ana.userId)
  assert.deepEqual(bell.items.map((i) => [i.title, i.detail, i.path]), [['Design system version: 2.4: your answer is needed', 'Design', '/things/v1?stage=design']])
  // Changes asked: the person who asked is told. A new version asks again.
  await decideApproval(f.db, f.ana, id, 'design', { outcome: 'request_changes', reason: 'The spacing scale is off.' })
  await f.send(id)
  assert.equal(f.mails().at(-1), 'olivia: Signal Flow: changes requested on Design system version "2.4"')
  await setApprovalSubjectVersion(f.db, f.owner, 'msg_version', 'v1', '2')
  await f.send(id)
  assert.equal(f.mails().at(-1), 'ana: Signal Flow: Design system version "2.4" changed, please answer again')
  // Design approves: engineering is reached, and everyone there is asked. Ben answers; Cy is not asked twice; the result goes to Olivia.
  await decideApproval(f.db, f.ana, id, 'design', { outcome: 'approve', reason: '' })
  await f.send(id)
  assert.deepEqual(f.mails().slice(-2).sort(), ['ben: Signal Flow: Design system version "2.4" needs your answer', 'cy: Signal Flow: Design system version "2.4" needs your answer'])
  await decideApproval(f.db, f.ben, id, 'engineering', { outcome: 'approve', reason: '' })
  assert.deepEqual(await f.send(id), { sent: 0, held: 0, failed: 0 })
  await decideApproval(f.db, f.cy, id, 'engineering', { outcome: 'approve', reason: '' })
  await f.send(id)
  // The result is awareness: kept for Olivia's Monday email and her bell, not emailed on its own (notifications slice 2).
  assert.equal(f.mails().at(-1), 'cy: Signal Flow: Design system version "2.4" needs your answer')
  assert.equal(f.mailer.sent.length, 5)
  assert.equal((await f.root.query(`select status from core.notifications where kind = 'approval.decided' and recipient_id = $1`, [f.owner.userId])).rows[0]?.status, 'digest')
  assert.ok((await listInbox(f.db, f.owner.userId)).items.some((i) => /was approved|: approved/.test(i.title)))
})

test(`${T.a('backup')} covering for an away ${T.approver} is asked; a placeholder address is held, not sent; a withdrawn request and Launch get nothing from the service`, async () => {
  const f = await fixture()
  await f.root.query(`update core.memberships set reviewing_unavailable = true where user_id = $1`, [f.ana.userId])
  const id = await f.ask()
  await f.send(id)
  assert.deepEqual(f.mails(), [`ben: Signal Flow: Design system version "Version 1" needs your answer`])
  // Pat's address is a placeholder: the message is kept (the bell has it) and held.
  await setStageReviewers(f.db, f.owner, 'msg_version', 'design', { teamId: null, primary: [f.placeholder.userId], alternate: [] })
  const second = await f.ask()
  assert.deepEqual(await f.send(second), { sent: 0, held: 1, failed: 0 })
  assert.equal((await listInbox(f.db, f.placeholder.userId)).unread, 1)
  // Withdrawn: nothing more is said.
  const third = await f.ask()
  await withdrawApprovalRequest(f.db, f.owner, third)
  assert.deepEqual(await f.send(third), { sent: 0, held: 0, failed: 0 })
  assert.ok(!kindsWithMessages().includes('launch'), 'Launch sends its own messages')
  assert.ok(kindsWithMessages().includes('msg_version'))
})

test('the hourly job catches a request nobody sent for, retries a failed email, and tells the asker the result unless they gave the closing answer', async () => {
  const f = await fixture()
  const id = await f.ask()
  f.mailer.failNext = 'the mail service is down'
  const first = await runApprovalMessages(f.deps)
  assert.deepEqual([first.failed, first.sent], [1, 0])
  const again = await runApprovalMessages(f.deps)
  assert.deepEqual([again.sent, again.failed], [1, 0], 'the failed one is sent on the next run, once')
  assert.deepEqual(f.mails(), [`ana: Signal Flow: Design system version "Version 1" needs your answer`])
  assert.equal((await runApprovalMessages(f.deps)).sent, 0)
  // The owner who asked gives every answer themselves: no message about a result they gave.
  await setStageReviewers(f.db, f.owner, 'msg_version', 'design', { teamId: null, primary: [f.owner.userId], alternate: [] })
  await setStageReviewers(f.db, f.owner, 'msg_version', 'engineering', { teamId: null, primary: [f.owner.userId], alternate: [] })
  const mine = await f.ask()
  await decideApproval(f.db, f.owner, mine, 'design', { outcome: 'approve', reason: '' })
  await decideApproval(f.db, f.owner, mine, 'engineering', { outcome: 'reject', reason: 'Not this one.' })
  const before = f.mailer.sent.length
  await f.send(mine)
  assert.equal(f.mailer.sent.length, before)
  assert.ok(id)
})

test('a person who linked Slack also gets each message there, once, as a link into the app; nobody else does, and a Slack failure leaves the email sent', async () => {
  const f = await fixture()
  await f.root.query(`insert into core.slack_links (user_id, workspace_id, slack_team_id, slack_user_id) values ($1, $2, 'T1', 'U_ANA')`, [f.ana.userId, f.ws])
  const posts: { channel: string; text: string; blocks: unknown }[] = []
  let failing = false
  const slack = {
    live: true,
    post: async (channel: string, text: string, _ts?: string, blocks?: unknown) => {
      if (failing) throw new Error('ratelimited')
      posts.push({ channel, text, blocks })
      return { channel, ts: '1' }
    },
  } as unknown as SlackClient
  const deps = { ...f.deps, slackFor: async () => slack }
  const id = await f.ask('Spring <release>')
  assert.equal((await sendApprovalMessages(deps, f.ws, id)).sent, 1)
  assert.equal(posts.length, 1)
  assert.equal(posts[0].channel, 'U_ANA')
  assert.match(posts[0].text, /Spring &lt;release&gt;/)
  assert.match(posts[0].text, /<https:\/\/app\.acme\.co\/things\/v\d+\?stage=design\|Open it>/)
  // Sending again sends nothing, in Slack either.
  await sendApprovalMessages(deps, f.ws, id)
  assert.equal(posts.length, 1)
  // Ben has no link: email only. A Slack failure does not fail the email.
  failing = true
  await decideApproval(f.db, f.ana, id, 'design', { outcome: 'approve', reason: '' })
  const r = await sendApprovalMessages(deps, f.ws, id)
  assert.equal(r.failed, 0)
  assert.ok(r.sent >= 2)
  assert.equal(posts.length, 1)
})

test('the Monday email lists what still waits on a person (a safety net, not a second ask), and stays quiet while that list and their open work are unchanged', async () => {
  const f = await fixture()
  const { runPulseDigest } = await import('./pulse-digest.js')
  const run = (now: string) => runPulseDigest({ db: f.root, env: f.deps.env as any, mailer: f.mailer, now: new Date(now) })
  await f.ask('2.4')
  await f.send((await f.root.query(`select id from core.approval_requests order by created_at desc limit 1`)).rows[0].id)
  const asked = f.mailer.sent.length
  await run('2026-12-07T08:00:00Z')
  const toAna = f.mailer.sent.slice(asked).filter((m) => m.to === 'ana@acme.co')
  assert.equal(toAna.length, 1)
  assert.match(toAna[0].text, /Waiting on you: 1 answer is needed from you/)
  assert.match(toAna[0].text, /2\.4: Design system version, Design/)
  assert.ok(toAna[0].text.indexOf('Waiting on you') < toAna[0].text.indexOf('See it all'), 'first in the email')
  const after = f.mailer.sent.length
  await run('2026-12-14T08:00:00Z')
  assert.equal(f.mailer.sent.slice(after).filter((m) => m.to === 'ana@acme.co').length, 0, 'the same open request the next Monday is a quiet week')
  await f.ask('2.5')
  await run('2026-12-21T08:00:00Z')
  assert.equal(f.mailer.sent.slice(after).filter((m) => m.to === 'ana@acme.co' && /2\.5/.test(m.text)).length, 1, 'a new one makes the week worth an email')
})

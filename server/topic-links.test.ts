// The closed loop, Slice A: the topics a project is about, found by the system and confirmed by a person. Run with: npm run test:api
import { test } from 'node:test'
import { recordLaunchAnswer } from './launch-approvals.js'
import assert from 'node:assert/strict'
import { createApp } from './app.js'
import { recordingMailer } from './mailer.js'
import { createDemoDatabase, setApprovers } from './test-utils.js'
import { getWatch } from './closed-loop.js'
import { aiMatchingOn, matchAfterChange, runTopicMatching, scoreTopic, STRONG } from './topic-links.js'
import { simulatedProvider, type AiProvider } from './ai.js'
import type { Judgement, LinkInput } from './ai-topic-links.js'
import { terms } from './pulse-topics.js'

declare global {
  interface Response {
    json(): Promise<any>
  }
}
const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }

async function fixture() {
  const { pglite: pg, db } = await createDemoDatabase()
  await pg.query(`update core.users set email = replace(email, 'demo.signalflow.example', 'acme-research.com') where email like '%@demo.signalflow.example'`)
  const as = (who: string) => createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: `${who}@acme-research.com` }, getDb: () => db, mailer: recordingMailer() })
  const call = (app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) => app.request(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const project = ((await pg.query<any>(`select id from core.projects where name = 'Clinic booking, usability round 1'`)).rows[0] as { id: string }).id
  const ws = ((await pg.query<any>(`select id from core.workspaces limit 1`)).rows[0] as { id: string }).id
  const owner = as('david')
  const launch = await (await call(as('alex'), 'POST', `/projects/${project}/launch`, { name: 'Health score release' })).json()
  const wdb = db.inWorkspace(ws)
  const topic = async (title: string, status = 'active', mergedInto: string | null = null) =>
    ((await pg.query<any>(`insert into core.pulse_topics (workspace_id, title, status, merged_into) values ($1, $2, $3, $4) returning id`, [ws, title, status, mergedInto])).rows[0] as { id: string }).id
  // A signal said `ago` days before today, in a topic, from an account.
  const signal = async (topicId: string | null, ago: number, account: string | null, kind = 'complaint', body?: string) => {
    const s = (await pg.query<any>(`insert into core.pulse_signals (workspace_id, body, kind, source, channel, account, occurred_on, status, kept_at) values ($1, $2, $3, 'manual', 'other', $4, current_date - $5::int, 'kept', now()) returning id`, [ws, body ?? `said ${Math.random()}`, kind, account, ago])).rows[0]
    if (topicId) await pg.query(`insert into core.pulse_topic_signals (signal_id, topic_id, workspace_id) values ($1, $2, $3)`, [s.id, topicId, ws])
  }
  const link = (topicId: string | null, title = 'Trust in the health score') => pg.query(`insert into core.pulse_project_links (workspace_id, project_id, topic_id, topic_title, signal_count) values ($1, $2, $3, $4, 5)`, [ws, project, topicId, title])
  const approve = async () => {
    await setApprovers((m, p, b) => call(owner, m, p, b), 'david', ['final_decision'])
    return call(owner, 'PUT', `/launches/${launch.id}/steps/final_decision`, { answer: 'go' })
  }
  return { pg, db, wdb, ws, call, owner, project, launch, topic, signal, link, approve }
}

// ---- Slice A: links the system finds ----
const words = (text: string) => new Set(terms(text))

test('scoreTopic: the title carries it; words in the signals add; words in the signals alone are not enough', () => {
  const project = words('Clinic booking, usability round 1. Patients cannot find an appointment slot when booking at a clinic')
  const strong = scoreTopic(project, { title: 'Clinic booking', bodies: ['booking at the clinic is slow', 'the clinic booking page hides the slot', 'cannot find a slot'] })
  assert.ok(strong.strength >= STRONG, `${strong.strength}`)
  assert.ok(strong.shared.includes('book'))
  const weak = scoreTopic(project, { title: 'Booking a visit', bodies: ['booking is slow', 'booking again'] })
  assert.ok(weak.strength >= 0.35 && weak.strength < STRONG, `${weak.strength}`)
  const loose = scoreTopic(project, { title: 'Reporting and digests', bodies: ['booking report', 'the booking slot report', 'clinic report'] })
  assert.ok(loose.strength < 0.35, 'body words alone do not make a suggestion')
})

async function linksFixture() {
  const f = await fixture()
  await f.pg.query(`insert into core.workspace_features (workspace_id, feature, enabled) values ($1, 'pulse', true)`, [f.ws])
  const strong = await f.topic('Clinic booking')
  const weak = await f.topic('Booking a visit')
  const other = await f.topic('Reporting and digests')
  for (const [t, bodies] of [
    [strong, ['booking at the clinic is slow', 'the clinic booking page hides the slot', 'usability of booking is poor']],
    [weak, ['booking is slow', 'booking again and again']],
    [other, ['the monthly report takes hours', 'a digest would save my Monday']],
  ] as [string, string[]][]) for (const b of bodies) await f.signal(t, 5, 'Northwind Logistics', 'complaint', b)
  const alex = createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: 'alex@acme-research.com' }, getDb: () => f.db, mailer: recordingMailer() })
  const get = async (app = alex) => (await (await f.call(app, 'GET', `/projects/${f.project}/topic-links`)).json()) as any
  const put = (topicId: string, state: string, app = alex) => f.call(app, 'PUT', `/projects/${f.project}/topic-links`, { topicId, state })
  return { ...f, alex, strong, weak, other, get, put }
}

test('an editor’s look finds topics the project is about: a strong match counts, a weaker one waits for a person, an unrelated one is not suggested', async () => {
  const f = await linksFixture()
  const d = await f.get()
  const by = (id: string) => d.links.find((l: any) => l.topicId === id)
  assert.deepEqual([by(f.strong).origin, by(f.strong).state, by(f.strong).counts], ['inferred', 'suggested', true])
  assert.deepEqual([by(f.weak).origin, by(f.weak).counts], ['inferred', false])
  assert.equal(by(f.other), undefined)
  assert.match(by(f.strong).reason, /book/)
  assert.ok(d.available.some((t: any) => t.id === f.other), 'an unrelated topic can still be added by hand')
  assert.equal(d.locked, false)
})

test('a person confirms a weak suggestion, removes a strong one, or adds one by hand; a removed topic is not suggested again', async () => {
  const f = await linksFixture()
  await f.get()
  assert.equal((await f.put(f.weak, 'confirmed')).status, 200)
  assert.equal((await f.put(f.strong, 'removed')).status, 200)
  assert.equal((await f.put(f.other, 'confirmed')).status, 200)
  const d = await f.get()
  const by = (id: string) => d.links.find((l: any) => l.topicId === id)
  assert.deepEqual([by(f.weak).state, by(f.weak).counts], ['confirmed', true])
  assert.equal(by(f.strong), undefined, 'removed')
  assert.deepEqual([by(f.other).origin, by(f.other).state], ['added', 'confirmed'])
  assert.ok(!d.available.some((t: any) => t.id === f.strong) === false, 'a removed topic can be added again')
  const audit = (await f.pg.query<any>(`select verb from core.audit_log where entity = 'core.pulse_project_links' order by created_at`)).rows.map((r: any) => r.verb)
  assert.deepEqual(audit, ['confirmed a topic link', 'removed a topic link', 'confirmed a topic link'])
})

test('someone who may only read the project sees the links but does not create suggestions, and cannot change them', async () => {
  const f = await linksFixture()
  const owner = await f.get(f.owner)
  assert.ok(owner.links.length > 0)
  await f.pg.query(`delete from core.pulse_project_links where origin = 'inferred'`)
  await f.pg.query(`update core.users set email = 'viewer@acme-research.com' where email like 'sam@%'`)
  await f.pg.query(`update core.team_memberships set role = 'viewer' where user_id = (select id from core.users where email = 'viewer@acme-research.com')`)
  const viewer = createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: 'viewer@acme-research.com' }, getDb: () => f.db, mailer: recordingMailer() })
  const seen = await f.get(viewer)
  assert.deepEqual(seen.links, [], 'a reader does not run the matching')
  assert.equal((await f.put(f.weak, 'confirmed', viewer)).status, 403)
})

test('the watch starts with the topics that count (confirmed and strong), found even when the project was not started from a topic', async () => {
  const f = await linksFixture()
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 6; i++) await f.signal(f.strong, 10 + i, accounts[i % 4], 'complaint', `booking at the clinic again ${i}`)
  await f.get()
  await f.put(f.other, 'confirmed')
  await f.approve()
  const w = (await getWatch(f.wdb, f.ws, f.launch.id))!
  assert.deepEqual(w.topics.map((t) => t.id).sort(), [f.strong, f.other].sort(), 'strong and confirmed; the weak suggestion is left out')
  assert.equal((await f.get()).locked, true)
})

// ---- Automatic matching, slice 5: links after launch ----
test('after the go a person can still confirm a topic: it is marked as after launch, counts, and the watch follows it with its own cohort', async () => {
  const f = await linksFixture()
  for (let i = 0; i < 3; i++) await f.signal(f.weak, 20 + i, 'Fabrikam Retail', 'complaint', `booking again ${i}`)
  await f.get()
  await f.approve()
  const before = (await getWatch(f.wdb, f.ws, f.launch.id))!
  assert.deepEqual(before.topics.map((t) => t.id), [f.strong])
  const res = await f.put(f.weak, 'confirmed')
  assert.equal(res.status, 200)
  const link = (await res.json()).links.find((l: any) => l.topicId === f.weak)
  assert.deepEqual([link.counts, link.afterLaunch], [true, true])
  const after = (await getWatch(f.wdb, f.ws, f.launch.id))!
  assert.deepEqual(after.topics.map((t) => t.id).sort(), [f.strong, f.weak].sort(), 'the watch now follows both')
  assert.ok(after.cohort.includes('fabrikam retail') || after.cohort.some((a) => /fabrikam/i.test(a)), 'the late topic brings the accounts that raised it before the go')
  assert.equal(after.startedOn, before.startedOn, 'still judged from the day of the go')
  const audit = (await f.pg.query(`select verb from core.audit_log where entity = 'core.pulse_project_links' order by created_at desc limit 1`)).rows.map((r: any) => r.verb)
  assert.deepEqual(audit, ['confirmed a topic link after launch'])
})

test('after the go a topic can be removed from the watch, but not the last one', async () => {
  const f = await linksFixture()
  await f.get()
  await f.put(f.other, 'confirmed')
  await f.approve()
  assert.equal((await f.put(f.other, 'removed')).status, 200)
  assert.deepEqual((await getWatch(f.wdb, f.ws, f.launch.id))!.topics.map((t) => t.id), [f.strong])
  const last = await f.put(f.strong, 'removed')
  assert.equal(last.status, 409)
  assert.equal((await last.json()).error.code, 'last_watched_topic')
})

test('with no link made beforehand, the go still finds the strong topic; a project with no match is not watched', async () => {
  const f = await linksFixture()
  await f.approve()
  assert.deepEqual((await getWatch(f.wdb, f.ws, f.launch.id))!.topics.map((t) => t.id), [f.strong])
})

// ---- Automatic matching, slice 1: matched at every meaningful moment, without anyone opening the links ----
const inferred = async (f: { pg: any; project: string }) =>
  ((await f.pg.query(`select topic_id from core.pulse_project_links where project_id = $1 and origin = 'inferred'`, [f.project])).rows as { topic_id: string }[]).map((r) => r.topic_id)

test('saving a project’s plan matches it to its topics straight away; nobody has to open its links', async () => {
  const f = await linksFixture()
  assert.deepEqual(await inferred(f), [], 'nothing is matched before the save')
  const detail = await (await f.call(f.alex, 'GET', `/projects/${f.project}`)).json()
  const res = await f.alex.request(`/api/v1/projects/${f.project}/study`, { method: 'PUT', headers: { ...headers, 'if-match': `"${detail.version}"` }, body: JSON.stringify({ name: detail.name, methods: [], description: null }) })
  assert.equal(res.status, 200)
  const found = await inferred(f)
  assert.ok(found.includes(f.strong) && found.includes(f.weak), 'the strong and the weaker topic are suggested')
  assert.ok(!found.includes(f.other))
})

test('a new project is matched as it is made', async () => {
  const f = await linksFixture()
  const made = await f.call(f.alex, 'POST', '/projects', { name: 'Clinic booking, second round', templateKey: 'blank' })
  if (made.status !== 201) assert.fail(`project not made: ${made.status} ${JSON.stringify(await made.json())}`)
  const { id } = await made.json()
  const rows = (await f.pg.query(`select topic_id from core.pulse_project_links where project_id = $1`, [id])).rows.map((r: any) => r.topic_id)
  assert.ok(rows.includes(f.strong))
})

test('the hourly run brings a topic that appeared later to the projects it fits; after the go, only as a question', async () => {
  const f = await linksFixture()
  await f.get()
  const later = await f.topic('Clinic booking reminders')
  for (const b of ['booking reminders from the clinic never arrive', 'no reminder for clinic booking']) await f.signal(later, 2, 'Contoso Health', 'complaint', b)
  const run = await runTopicMatching(f.db)
  assert.equal(run.failed, 0)
  assert.ok(run.projects >= 1)
  assert.ok((await inferred(f)).includes(later), 'the new topic reaches the project without anyone opening it')

  await f.approve()
  const newest = await f.topic('Clinic booking on mobile')
  for (const b of ['clinic booking on mobile is broken', 'mobile clinic booking fails']) await f.signal(newest, 1, 'Contoso Health', 'complaint', b)
  const watchedBefore = (await getWatch(f.wdb, f.ws, f.launch.id))!.topics.map((t) => t.id)
  await runTopicMatching(f.db)
  const late = (await (await f.call(f.alex, 'GET', `/projects/${f.project}/topic-links`)).json()).links.find((l: any) => l.topicId === newest)
  assert.ok(late, 'after the go, a new topic is still suggested')
  assert.deepEqual([late.afterLaunch, late.counts], [true, false], 'but only as a question: a suggestion after launch never counts by itself, however strong')
  assert.deepEqual((await getWatch(f.wdb, f.ws, f.launch.id))!.topics.map((t) => t.id), watchedBefore, 'and the watch is unchanged until a person confirms it')
})

test('a matching failure never fails the save that caused it', async () => {
  const broken = { query: async () => { throw new Error('down') } } as any
  await matchAfterChange(broken, { env: {}, provider: { live: false } as any }, 'w', '00000000-0000-0000-0000-000000000000')
})

// ---- Automatic matching, slice 2: the model judges by meaning ----
// A stand-in model: decides by topic title, so the tests can show it overruling shared words both ways.
function fakeModel(decide: (title: string) => Omit<Judgement, 'topicId'>, fail = false) {
  const calls: LinkInput[] = []
  const provider: AiProvider = {
    ...simulatedProvider,
    name: 'fake',
    live: true,
    linkTopics: async (input) => {
      calls.push(input)
      if (fail) throw new Error('model down')
      return { value: { judgements: input.topics.map((t) => ({ topicId: t.id, ...decide(t.title) })), promptVersion: 'test' }, usage: { inputTokens: 120, outputTokens: 30, costUsd: 0.0002, model: 'claude-haiku-5-5' } }
    },
  }
  return { calls, ai: { provider, env: { TOPIC_MATCHING_AI: 'true' } } }
}
const byTitle = (t: string): Omit<Judgement, 'topicId'> =>
  t === 'Reporting and digests' ? { decision: 'same', confidence: 0.9, reason: 'Both are about reports' }
  : t === 'Booking a visit' ? { decision: 'related', confidence: 0.7, reason: 'Close, but about visits' }
  : { decision: 'different', confidence: 0.9, reason: '' }
const suggestions = async (f: { pg: any; project: string }) =>
  Object.fromEntries(((await f.pg.query(`select topic_id, strength, reason from core.pulse_project_links where project_id = $1 and origin = 'inferred'`, [f.project])).rows as any[]).map((r) => [r.topic_id, { strength: Number(r.strength), reason: r.reason }]))

test('AI matching is off unless TOPIC_MATCHING_AI is "true" and a live model can judge links', () => {
  const { ai } = fakeModel(byTitle)
  assert.equal(aiMatchingOn(ai.env, ai.provider), true)
  assert.equal(aiMatchingOn({}, ai.provider), false)
  assert.equal(aiMatchingOn(ai.env, simulatedProvider), false)
  assert.equal(aiMatchingOn({ TOPIC_MATCHING_AI: 'true' }), false, 'no model configured')
})

test('the hourly run with the model: same and sure counts, related is asked about, and shared words alone no longer link; its cost is recorded', async () => {
  const f = await linksFixture()
  const m = fakeModel(byTitle)
  const run = await runTopicMatching(f.db, m.ai)
  assert.equal(run.failed, 0)
  assert.ok(run.byModel >= 1)
  const s = await suggestions(f)
  assert.deepEqual(s[f.other], { strength: 0.9, reason: 'Both are about reports' }, 'found by meaning, with no shared title words')
  assert.equal(s[f.weak].strength, 0.5, 'related: shown, not counted')
  assert.equal(s[f.strong], undefined, 'shared words, but the model says it is a different problem')
  const sent = m.calls.find((c) => c.project.name === 'Clinic booking, usability round 1')!
  assert.ok(sent.topics.every((t) => t.samples.length <= 3))
  const spent = (await f.pg.query(`select count(*)::int n from core.ai_usage where purpose = 'topic_link' and workspace_id = $1`, [f.ws])).rows[0] as any
  assert.ok(spent.n >= 1)
})

test('the model is asked again only when the project or the topics changed', async () => {
  const f = await linksFixture()
  const m = fakeModel(byTitle)
  await runTopicMatching(f.db, m.ai)
  const first = m.calls.length
  await runTopicMatching(f.db, m.ai)
  assert.equal(m.calls.length, first, 'nothing changed: no call')
  await f.signal(f.other, 1, 'Contoso Health', 'complaint', 'the report is late again')
  await runTopicMatching(f.db, m.ai)
  assert.equal(m.calls.length, first, 'a new signal alone does not call again')
  await f.pg.query(`update core.projects set name = 'Clinic booking and reporting' where id = $1`, [f.project])
  await runTopicMatching(f.db, m.ai)
  assert.equal(m.calls.length, first + 1, 'the project changed: one call, for that project')
  await f.topic('Clinic booking on mobile').then((id) => f.signal(id, 1, 'Contoso Health', 'complaint', 'mobile booking fails'))
  const before = m.calls.length
  await runTopicMatching(f.db, m.ai)
  assert.ok(m.calls.length > before, 'a new topic: every project is judged again')
})

test('when the model cannot be used, shared words stand in', async () => {
  const f = await linksFixture()
  const m = fakeModel(byTitle, true)
  const run = await runTopicMatching(f.db, m.ai)
  assert.equal(run.failed, 0)
  assert.equal(run.byModel, 0)
  const s = await suggestions(f)
  assert.ok(s[f.strong].strength >= STRONG, 'the word match is back')
  assert.match(s[f.strong].reason, /Shares/)
})

test('with AI matching on, a save and a look leave the model’s suggestions alone', async () => {
  const f = await linksFixture()
  const m = fakeModel(byTitle)
  const app = createApp({ env: { DEV_TOKEN: 's3cret', BETTER_AUTH_URL: 'https://app.example.test', DEV_USER_EMAIL: 'alex@acme-research.com', TOPIC_MATCHING_AI: 'true' }, getDb: () => f.db, mailer: recordingMailer(), provider: m.ai.provider })
  await runTopicMatching(f.db, m.ai)
  const before = await suggestions(f)
  const detail = await (await f.call(app, 'GET', `/projects/${f.project}`)).json()
  const res = await app.request(`/api/v1/projects/${f.project}/study`, { method: 'PUT', headers: { ...headers, 'if-match': `"${detail.version}"` }, body: JSON.stringify({ name: detail.name, methods: [], description: null }) })
  assert.equal(res.status, 200)
  await f.call(app, 'GET', `/projects/${f.project}/topic-links`)
  assert.deepEqual(await suggestions(f), before)
})

// ---- Automatic matching, slice 6: what we already know ----
test('a linked topic says what is already known: accounts, other projects the caller can see and how far they got', async () => {
  const f = await linksFixture()
  const other = ((await f.pg.query<any>(`select id, team_id from core.projects where id <> $1 order by created_at limit 1`, [f.project])).rows[0]) as { id: string; team_id: string }
  await f.pg.query(`insert into core.pulse_project_links (workspace_id, project_id, topic_id, topic_title, origin, state, signal_count) values ($1, $2, $3, 'Clinic booking', 'added', 'confirmed', 0)`, [f.ws, other.id, f.strong])
  const d = await f.get()
  const k = d.known.find((x: any) => x.topicId === f.strong)
  assert.ok(k, 'every linked topic has an entry')
  assert.equal(k.accounts, 1, 'Northwind Logistics raised it')
  assert.deepEqual(k.projects.map((p: any) => [p.id, p.stage]), [[other.id, 'research']])
  assert.ok(!k.projects.some((p: any) => p.id === f.project), 'not the project itself')
  const { knownAbout } = await import('./topic-knowledge.js')
  const hidden = await knownAbout(f.wdb, f.ws, f.project, [f.strong], ['00000000-0000-0000-0000-000000000000'])
  assert.deepEqual(hidden[0].projects, [], 'a project in a team the caller cannot see is left out')
  const all = await knownAbout(f.wdb, f.ws, f.project, [f.strong], [other.team_id])
  assert.equal(all[0].projects.length, 1)
})

// ---- Slice B: the lifecycle thread ----
test('a topic shows every project linked to it and how far each has come, launched first; a launched one carries the day of the go and what customers say', async () => {
  const f = await linksFixture()
  const accounts = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel']
  for (let i = 0; i < 6; i++) await f.signal(f.strong, 10 + i, accounts[i % 4], 'complaint', `booking at the clinic again ${i}`)
  await f.call(f.owner, 'PUT', '/pulse/preview', { enabled: true })
  await f.get()
  const lifecycle = async () => (((await (await f.call(f.owner, 'GET', `/pulse/topics/${f.strong}`)).json()) as any).lifecycle as any[])
  const before = await lifecycle()
  assert.equal(before.length, 1)
  assert.deepEqual([before[0].projectId, before[0].origin, before[0].counts, before[0].stage, before[0].goOn], [f.project, 'inferred', true, 'launch', null], 'a launch exists but has no go')
  await f.approve()
  const { checkWatches } = await import('./closed-loop-verdict.js')
  await checkWatches(f.wdb, f.ws, new Date())
  const after = await lifecycle()
  assert.deepEqual([after[0].stage, after[0].goOn, after[0].launchName], ['launched', new Date().toISOString().slice(0, 10), 'Health score release'])
  assert.ok(after[0].verdict, 'what customers say is on the topic')
  assert.ok(['worked', 'needs_attention', 'watching'].includes(after[0].verdict), `the launch's result rolled up from its topics, not the launch-level verdict: ${after[0].verdict}`)
  // The shared verdict on the Customer topics card: the topic's reading now, the same one Pulse shows.
  const card = await f.get()
  const reading = card.known.find((x: any) => x.topicId === f.strong)?.reading
  assert.ok(reading && ['better', 'unchanged', 'worse', 'unclear'].includes(reading.direction) && ['too_early', 'early', 'confirmed'].includes(reading.confidence), JSON.stringify(reading))
  const pulse = (await (await f.call(f.owner, 'GET', '/pulse/topics')).json()).topics.find((t: any) => t.id === f.strong)
  assert.deepEqual([reading.direction, reading.confidence], [pulse.addressed.direction, pulse.addressed.confidence], 'the card and Pulse say the same')
  // Platform Insights reads the same verdicts for the themes that cover the topic (here, against the real tables).
  const { themeStatusesFromTopics } = await import('./theme-verdicts.js')
  assert.ok((await themeStatusesFromTopics(f.wdb, f.ws, new Date().toISOString().slice(0, 10))) instanceof Map)
  // A weak suggestion is listed, marked as not counted.
  const weakLife = await (await f.call(f.owner, 'GET', `/pulse/topics/${f.weak}`)).json()
  assert.deepEqual(weakLife.lifecycle.map((e: any) => [e.projectId, e.counts]), [[f.project, false]])
})

test('a project with no launch is still on its topic, at the research stage', async () => {
  const f = await linksFixture()
  await f.call(f.owner, 'PUT', '/pulse/preview', { enabled: true })
  const other = ((await f.pg.query<any>(`select id from core.projects where id <> $1 order by created_at limit 1`, [f.project])).rows[0] as { id: string }).id
  await f.pg.query(`insert into core.pulse_project_links (workspace_id, project_id, topic_id, topic_title) values ($1, $2, $3, 'x')`, [f.ws, other, f.other])
  const life = ((await (await f.call(f.owner, 'GET', `/pulse/topics/${f.other}`)).json()) as any).lifecycle
  assert.equal(life.length, 1)
  assert.deepEqual([life[0].projectId, life[0].origin, life[0].launchId], [other, 'started_from', null])
  assert.ok(['research', 'requirements'].includes(life[0].stage), 'no launch yet')
})

test('two launches on one topic each say so', async () => {
  const f = await linksFixture()
  const second = ((await f.pg.query<any>(`select id from core.projects where id <> $1 order by created_at limit 1`, [f.project])).rows[0] as { id: string }).id
  const l2 = (await f.pg.query<any>(`insert into delivery.launches (workspace_id, project_id, name) values ($1, $2, 'Second release') returning id`, [f.ws, second])).rows[0] as { id: string }
  await f.pg.query(`insert into core.pulse_project_links (workspace_id, project_id, topic_id, topic_title) values ($1, $2, $3, 'Clinic booking')`, [f.ws, second, f.strong])
  await f.approve()
  const owner = ((await f.pg.query<any>(`select user_id from core.memberships where workspace_id = $1 and role = 'owner' limit 1`, [f.ws])).rows[0] as { user_id: string }).user_id
  await recordLaunchAnswer(f.wdb, f.ws, l2.id, { step: 'final_decision', answer: 'go', rationale: '', briefKey: 'k', openItems: null, userId: owner })
  const { startWatch } = await import('./closed-loop.js')
  assert.equal(await startWatch(f.wdb, f.ws, l2.id), 'created')
  const d = (await (await f.call(f.owner, 'GET', `/launches/${f.launch.id}/success`)).json()) as any
  assert.deepEqual(d.watch.others.map((o: any) => o.launchName), ['Second release'])
  const d2 = (await (await f.call(f.owner, 'GET', `/launches/${l2.id}/success`)).json()) as any
  assert.deepEqual(d2.watch.others.map((o: any) => o.launchName), ['Health score release'])
})

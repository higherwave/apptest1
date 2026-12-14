// Adds one older, FINISHED Anchor CX project to the demo workspace, so there is a case study that meets the product's own rule: launched seven months ago, its measures
// worked, and what customers say about its topic is better and confirmed at 180 days. The rule is not relaxed for the demo; the story is simply old enough.
//
//   npx tsx scripts/demo-finished-project.ts          dry run: does the work in a transaction, says what it made and what the verdict came to, rolls back
//   npx tsx scripts/demo-finished-project.ts --yes    does it
//
// Adds rows only (a project with research, requirements, a launch and measures; a Pulse topic with invented signals), all with fixed ids, and does nothing at all when the
// project is already there. Nothing is deleted or changed. Reloading the Anchor CX story leaves it alone. The verdict is not typed in: the watch is started and read by the
// same code that reads a real launch, at 30, 60, 90 and 180 days after the go. All people, accounts and quotes are invented (Anchor CX is a fictional company).
// @ts-expect-error the migration helpers are plain .mjs with no types
import { loadEnvFile } from '../db/migrate.mjs'
// @ts-expect-error the demo loader is plain .mjs with no types
import { aid } from '../db/seed/anchor-cx/load.mjs'
// @ts-expect-error the demo story is plain .mjs with no types
import { STAGES } from '../db/seed/anchor-cx/data.mjs'
import { createHash } from 'node:crypto'
import { addDays, getWatch, startWatch } from '../server/closed-loop.js'
import { checkWatch } from '../server/closed-loop-verdict.js'
import { findConnectionString, lazyPgDb, type Db, type Queryable } from '../server/db.js'
import { insertMany } from '../server/sql.js'
import { reviewersFor } from '../shared/launch.mjs'

class DryRun extends Error {}

/** Days between the go and the day the story is added: past the 180 at which a result is confirmed. */
export const LAUNCHED_DAYS_AGO = 210
export const FINISHED_PROJECT_ID: string = aid('project:done1')
export const FINISHED_PROJECT_NAME = 'Account history search'
const TOPIC_TITLE = 'Finding past conversations on an account'

const PEOPLE = [
  { name: 'Nina Kowalski', role: 'Customer Success Manager, enterprise portfolio', lines: ['Before a call I search my inbox, the ticket queue and two chat tools to find what we already told them.', 'Last week a customer repeated a problem they reported in spring and I had no idea. That was a bad call.', 'If I could search everything said to one account, I would do it before every meeting.'] },
  { name: 'Andre Baptiste', role: 'Support Lead, tier 2 escalations', lines: ['My engineers ask the customer for the history because they cannot find it themselves.', 'The answer is usually in an old thread that only one person remembers.', 'One timeline with a search box would save us the first twenty minutes of every escalation.'] },
  { name: 'Mei Tanaka', role: 'CS Operations Manager, tooling', lines: ['People keep private notes because they do not trust they will find anything again in the product.', 'When an owner changes, the new person starts from zero.', 'I want past conversations to belong to the account, not to whoever had them.'] },
  { name: 'Owen Castellanos', role: 'Executive, Director of Customer Success', lines: ['We look disorganised when we ask a customer to tell us the same thing twice.', 'At renewal I want the whole story of the account in minutes, not a day of asking around.', 'Search is not a nice to have when the history is spread across four places.'] },
]
const THEMES = [
  { key: 'F1', title: 'Past conversations with an account cannot be found', category: 'pain_point', stage: 0, severity: -0.8, priority: 'high', effort: 2, description: 'What was said to a customer is spread across inboxes, tickets, chat and private notes, so people ask again.', opportunity: 'Make everything said to an account findable in one place', quotes: [[0, 1], [1, 2], [2, 2], [3, 1]] },
  { key: 'F2', title: 'One searchable history for each account', category: 'need', stage: 1, severity: -0.6, priority: 'high', effort: 2, description: 'People want one timeline per account with search, that outlives a change of owner.', opportunity: 'Give each account one searchable history that stays with it', quotes: [[0, 3], [1, 3], [2, 3], [3, 3]] },
]
const REQUIREMENTS = [
  { key: 'R1', theme: 'F1', title: 'Search everything said to an account', short: 'One search over tickets, email and notes on the account page.', why: 'People ask customers for history the company already has.' },
  { key: 'R2', theme: 'F2', title: 'One timeline per account that survives a change of owner', short: 'Conversations belong to the account, newest first, filtered by person or subject.', why: 'A new owner starts from zero.' },
]
const BEFORE = [
  'I cannot find what we told this account last time.', 'Search only looks at open tickets, so the old conversation is invisible.', 'The customer had to explain their setup to us again.',
  'Where is the history for this account? I checked three places.', 'We asked the same question we asked in March and they noticed.', 'The previous owner left and the notes went with them.',
  'I searched the account page for the outage thread and found nothing.', 'Past conversations are split between email and chat, so nobody sees all of it.', 'I spent an hour rebuilding the history before the call.',
  'The ticket search cannot find an old conversation by subject.', 'Support cannot see what success promised this account.', 'We need to search one account history, not four inboxes.',
  'The customer quoted an email we could not find.', 'Nobody can tell what was agreed with this account last quarter.', 'Finding an old conversation takes longer than answering it.',
  'The account history is missing the calls, so search does not help.', 'I keep my own notes because I cannot search the account history.', 'Handover lost every past conversation on the account.',
]
const SINCE = ['Search is fast now, though one old email thread was missing from the account history.', 'The account history search found it, but filtering by person took a moment.']
const ACCOUNTS = ['Northwind Logistics', 'Contoso Health', 'Fabrikam Retail', 'Tailspin Travel', 'Adventure Works', 'Wide World Importers']
const MEASURES = [
  { kind: 'adoption', detail: 'customer-facing staff who search an account history each week', comparison: 'reach', a: '50', b: null, unit: '% within 90 days', covers: ['R1'], readings: [[30, '41', 'too_early', 'Still spreading.'], [90, '63', 'worked', 'Past the goal.'], [180, '71', 'worked', 'Part of how people prepare now.']] },
  { kind: 'time_to_value', detail: 'to find what was last said to an account', comparison: 'change', a: '25', b: '5', unit: 'minutes', covers: ['R1', 'R2'], readings: [[30, '9', 'too_early', 'Falling.'], [90, '4', 'worked', 'Under the goal.'], [180, '3', 'worked', 'Holding.']] },
  { kind: 'tickets', detail: 'asking where to find a past conversation', comparison: 'change', a: '32', b: '10', unit: 'a month', covers: ['R2'], readings: [] },
] as const

const sha = (s: string) => createHash('sha256').update(s).digest('hex')

/** Adds the project inside the caller's transaction and returns what it did, a line each. `today` is YYYY-MM-DD. */
export async function addFinishedProject(tx: Queryable, ws: string, user: string, today: string): Promise<string[]> {
  if ((await tx.query('select 1 from core.projects where id = $1', [FINISHED_PROJECT_ID])).rows.length) return [`"${FINISHED_PROJECT_NAME}" is already there: nothing to do.`]
  const P = FINISHED_PROJECT_ID
  const go = addDays(today, -LAUNCHED_DAYS_AGO)
  const at = (day: string) => `${day}T12:00:00Z`
  const id = (name: string) => aid(`done1:${name}`) as string

  const template = (await tx.query(`select id from core.templates where workspace_id = $1 and kind = 'study' and key = 'discovery'`, [ws])).rows[0]?.id ?? null
  await insertMany(tx, 'core.projects', [{ id: P, workspace_id: ws, name: FINISHED_PROJECT_NAME, color: 'sky', kind: 'research', template_id: template, owner_id: user, created_by: user, created_at: at(addDays(go, -150)) }])
  await insertMany(tx, 'research.studies', [{ project_id: P, workspace_id: ws, what_testing: 'How people find what was already said to an account', outcomes: ['Where the history lives', 'What it costs when it cannot be found'], jtbd_when: 'I am about to talk to a customer', jtbd_want: 'to see everything already said to them', jtbd_so: 'they never have to tell us twice', methods: [] }])
  await insertMany(tx, 'research.study_stages', (STAGES as string[]).map((name, i) => ({ id: id(`stage:${i}`), workspace_id: ws, study_id: P, position: i, name })))
  await insertMany(tx, 'research.participants', PEOPLE.map((p, i) => ({ id: id(`part:${i}`), workspace_id: ws, project_id: P, name: p.name, role: p.role, email: `${p.name.toLowerCase().replace(' ', '.')}@customer.example`, phone: `(555) 010-090${i}`, session_date: addDays(go, -140 + i), session_minutes: 45, position: i })))

  const texts: string[] = []
  for (const [t, p] of PEOPLE.entries()) {
    const stamp = (n: number) => `00:0${n}:00`
    const raw = `WEBVTT\n\n${p.lines.map((l, i) => `${stamp(i + 1)}.000 --> ${stamp(i + 1)}.900\n${p.name}: ${l}`).join('\n\n')}\n`
    texts.push(`Session ${t + 1} - ${p.name}.vtt:${sha(raw)}`)
    await insertMany(tx, 'research.transcripts', [{ id: id(`transcript:${t}`), workspace_id: ws, project_id: P, position: t, name: `Session ${t + 1} - ${p.name}.vtt`, platform: 'zoom', raw_text: raw, content_hash: sha(raw) }])
    await insertMany(tx, 'research.transcript_speakers', [{ id: id(`spk:${t}`), workspace_id: ws, transcript_id: id(`transcript:${t}`), name: p.name, role: 'participant', participant_id: id(`part:${t}`) }])
    await insertMany(tx, 'research.utterances', p.lines.map((text, i) => ({ id: id(`utt:${t}:${i + 1}`), workspace_id: ws, transcript_id: id(`transcript:${t}`), speaker_id: id(`spk:${t}`), position: i + 1, timestamp_label: stamp(i + 1), text })))
  }

  const RUN = id('run:analysis')
  await insertMany(tx, 'core.agent_runs', [{ id: RUN, workspace_id: ws, project_id: P, kind: 'analysis', status: 'complete', input_hash: sha(texts.join('|')), provider: 'stub', prompt_version: 'anchor-cx-v1', finished_at: at(addDays(go, -130)) }])
  await insertMany(tx, 'research.themes', THEMES.map((th) => ({ id: id(`theme:${th.key}`), workspace_id: ws, project_id: P, run_id: RUN, title: th.title, category: th.category, stage_position: th.stage, severity: th.severity, description: th.description, opportunity: th.opportunity, suggested_priority: th.priority, suggested_effort: th.effort, effort_note: '', score: Number((-th.severity).toFixed(4)) })))
  await insertMany(tx, 'research.theme_quotes', THEMES.flatMap((th) => th.quotes.map(([t, n]) => ({ theme_id: id(`theme:${th.key}`), utterance_id: id(`utt:${t}:${n}`), workspace_id: ws }))))
  const position = Number((await tx.query('select coalesce(max(position) + 1, 0)::int as n from insights.platform_themes where workspace_id = $1', [ws])).rows[0].n)
  await insertMany(tx, 'insights.platform_themes', [{ id: id('platform'), workspace_id: ws, title: THEMES[0].title, category: 'pain_point', position }])
  await insertMany(tx, 'insights.platform_theme_sources', THEMES.map((th) => ({ platform_theme_id: id('platform'), theme_id: id(`theme:${th.key}`), workspace_id: ws, match_method: 'manual', confidence: null })))

  const SPEC = id('spec')
  const SPEC_RUN = id('run:spec')
  await insertMany(tx, 'core.agent_runs', [{ id: SPEC_RUN, workspace_id: ws, project_id: P, kind: 'spec', status: 'complete', provider: 'stub', prompt_version: 'spec-steps-v1', finished_at: at(addDays(go, -100)) }])
  await insertMany(tx, 'delivery.specs', [{ id: SPEC, workspace_id: ws, project_id: P, name: FINISHED_PROJECT_NAME, agent_run_id: SPEC_RUN, status: 'draft', created_by: user }])
  await insertMany(tx, 'delivery.spec_themes', THEMES.map((th) => ({ spec_id: SPEC, theme_id: id(`theme:${th.key}`), workspace_id: ws, included: true })))
  const STEP = id('step:requirements')
  await insertMany(tx, 'core.agent_steps', [{ id: STEP, workspace_id: ws, run_id: SPEC_RUN, position: 1, key: 'requirements', title: 'Draft requirements', reasoning: 'Both themes are the same problem seen twice: the history exists but cannot be found, and it leaves with its owner. Search and one timeline per account answer both.', status: 'approved', revision: 0, output: JSON.stringify({ heading: 'Requirements', text: null, items: REQUIREMENTS.map((r) => `${r.key}: ${r.title}`) }), approved_by: user, approved_at: at(addDays(go, -95)) }])
  await insertMany(tx, 'core.agent_step_alternatives', [{ id: id('alt'), workspace_id: ws, step_id: STEP, position: 0, title: 'A summary written by AI on each account', reason: 'People wanted to read what was actually said, not a retelling of it.' }])
  await insertMany(tx, 'delivery.requirements', REQUIREMENTS.map((r) => ({ id: id(`req:${r.key}`), workspace_id: ws, spec_id: SPEC, theme_id: id(`theme:${r.theme}`), title: r.title, category: THEMES.find((t) => t.key === r.theme)!.category, priority: 'high', effort: 2, opportunity: THEMES.find((t) => t.key === r.theme)!.opportunity, supporting_quote: PEOPLE[0].lines[0] })))
  await insertMany(tx, 'delivery.stories', REQUIREMENTS.map((r, i) => ({ id: id(`story:${r.key}`), workspace_id: ws, spec_id: SPEC, requirement_id: id(`req:${r.key}`), theme_id: id(`theme:${r.theme}`), kind: 'requirement', key: r.key, title: r.title, status: 'done', position: (i + 1) * 1000, priority: 'high', owner_team: 'Platform', summary: r.short, why_it_matters: r.why, next_step: '' })))
  await tx.query(`update delivery.specs set status = 'published', published_at = $2 where id = $1`, [SPEC, at(addDays(go, -90))])
  await insertMany(tx, 'delivery.design_items', [{ id: id('design:R1'), workspace_id: ws, story_id: id('story:R1'), notes: 'A search box at the top of the account page; results grouped by conversation, with who said what and when.', created_by: user, updated_by: user }])

  // The launch: every step that has an approver answered ready, then a plain go.
  const LAUNCH = id('launch')
  await insertMany(tx, 'delivery.launches', [{ id: LAUNCH, workspace_id: ws, project_id: P, name: `${FINISHED_PROJECT_NAME}: general availability`, target_date: go, brief_notes: 'Search over everything said to an account, and one timeline for each account.', created_by: user, updated_by: user }])
  const team = (await tx.query('select team_id from core.projects where id = $1', [P])).rows[0].team_id
  const workflow = (await tx.query('select delivery.launch_requests($1) as id', [ws])).rows[0].id
  const stages = (await tx.query('select id, key from core.approval_workflow_stages where workflow_id = $1', [workflow])).rows as { id: string; key: string }[]
  const request = (await tx.query(`select id from core.approval_requests where subject_type = 'launch' and subject_id = $1 and status = 'open'`, [LAUNCH])).rows[0].id
  const cover = (await tx.query('select user_id, step, team_id, role from delivery.launch_approval_reviewers where workspace_id = $1', [ws])).rows.map((r) => ({ userId: r.user_id, step: r.step, teamId: r.team_id, role: r.role }))
  const published = (await tx.query('select published_at from delivery.specs where id = $1', [SPEC])).rows[0].published_at
  const notes = (await tx.query('select notes_updated_at from delivery.launches where id = $1', [LAUNCH])).rows[0].notes_updated_at
  const brief = `${SPEC}|${new Date(published).toISOString()}|${new Date(notes).toISOString()}`
  const answers = stages
    .map((s) => ({ step: s.key, who: reviewersFor(cover, team, s.key).primary[0] as string | undefined }))
    .filter((a) => a.who)
  if (!answers.some((a) => a.step === 'final_decision')) throw new Error('No final approver is set up in this workspace, so the launch cannot have its go. Set one under Settings first.')
  const names = new Map((await tx.query('select id, display_name from core.users where id = any($1::uuid[])', [answers.map((a) => a.who)])).rows.map((r) => [r.id, r.display_name]))
  await insertMany(tx, 'core.approval_decisions', answers.map((a) => ({ id: id(`answer:${a.step}`), workspace_id: ws, request_id: request, stage_key: a.step, user_id: a.who, user_name: names.get(a.who) || 'Someone', outcome: 'approve', reason: a.step === 'final_decision' ? 'Ship it. Every team is ready.' : '', subject_version: brief, open_items: null, created_at: at(a.step === 'final_decision' ? go : addDays(go, -5)) })))
  await tx.query('update core.approval_requests set subject_version = $2 where id = $1', [request, brief])
  await insertMany(tx, 'delivery.launch_measures', MEASURES.map((m, i) => ({ id: id(`measure:${i}`), workspace_id: ws, launch_id: LAUNCH, position: i, metric_kind: m.kind, detail: m.detail, comparison: m.comparison, value_a: m.a, value_b: m.b, unit: m.unit, requirement_keys: m.covers, checkins: JSON.stringify(m.readings.map(([day, value, verdict, note]) => ({ on: addDays(go, day), value, verdict, note }))), created_by: user, updated_by: user })))
  await tx.query('update delivery.launches set measures_version = 1 where id = $1', [LAUNCH])

  // What customers said: often before the go, hardly ever since. Two channels, one of them support tickets.
  const TOPIC = id('topic')
  await insertMany(tx, 'core.pulse_topics', [{ id: TOPIC, workspace_id: ws, title: TOPIC_TITLE, edited: true, created_by: user, created_at: at(addDays(go, -200)) }])
  const signals = [
    ...BEFORE.map((body, i) => ({ body, account: ACCOUNTS[i % 6], on: addDays(go, -(2 + i * 3)), ticket: i % 2 === 0 })),
    ...SINCE.map((body, i) => ({ body, account: ACCOUNTS[i % 6], on: addDays(go, 9 + i * 20), ticket: i % 2 === 0 })),
  ]
  await insertMany(tx, 'core.pulse_signals', signals.map((s, i) => ({ id: id(`signal:${i}`), workspace_id: ws, body: s.body, kind: 'complaint', channel: s.ticket ? 'support_tickets' : 'call_notes', source: 'notes', source_label: s.ticket ? 'Support ticket' : 'Customer call', account: s.account, occurred_on: s.on, status: 'kept', kept_at: at(s.on), created_at: at(s.on), external_id: `demo-finished-${i}`, created_by: user })))
  await insertMany(tx, 'core.pulse_topic_signals', signals.map((_, i) => ({ signal_id: id(`signal:${i}`), topic_id: TOPIC, workspace_id: ws })))
  await insertMany(tx, 'core.pulse_project_links', [{ workspace_id: ws, project_id: P, topic_id: TOPIC, topic_title: TOPIC_TITLE, signal_count: BEFORE.length, created_by: user, created_at: at(addDays(go, -148)) }])

  const started = await startWatch(tx, ws, LAUNCH, false)
  const watch = await getWatch(tx, ws, LAUNCH)
  if (!watch) throw new Error(`The watch did not start (${started}).`)
  let last = ''
  for (const day of [30, 60, 90, 180]) {
    const c = await checkWatch(tx, ws, watch, addDays(go, day))
    last = `${c.result}: ${c.topics.map((t) => `${t.title} ${t.direction} (${t.confidence}, ${t.status})`).join('; ')}`
  }
  return [`added "${FINISHED_PROJECT_NAME}", launched ${go}: ${answers.length} approvals, ${MEASURES.length} measures, ${signals.length} signals in the topic "${TOPIC_TITLE}"`, `at 180 days: ${last}`]
}

export async function run(db: Db, slug: string, apply: boolean): Promise<string[]> {
  const ws = (await db.query('select id from core.workspaces where slug = $1', [slug])).rows[0]
  if (!ws) throw new Error(`No workspace "${slug}".`)
  const owner = (await db.query(`select user_id from core.memberships where workspace_id = $1 and role = 'owner' order by created_at limit 1`, [ws.id])).rows[0]
  if (!owner) throw new Error('The workspace has no owner to attribute the project to.')
  let lines: string[] = []
  try {
    await db.inWorkspace(ws.id).transaction(async (tx) => {
      lines = await addFinishedProject(tx, ws.id, owner.user_id, new Date().toISOString().slice(0, 10))
      if (!apply) throw new DryRun()
    })
  } catch (err) {
    if (!(err instanceof DryRun)) throw err
  }
  return lines
}

if (process.argv[1] && process.argv[1].endsWith('demo-finished-project.ts')) {
  const apply = process.argv.includes('--yes')
  loadEnvFile()
  const env = process.env as Record<string, string | undefined>
  const url = findConnectionString(env)
  if (!url) {
    console.error('No connection string found. Put it in db/.env.local (see db/README.md).')
    process.exit(1)
  }
  const slug = env.WORKSPACE_SLUG || env.DEMO_WORKSPACE_SLUG || 'higherwave-demo'
  console.log(`Target: ${new URL(url).host}, workspace "${slug}"${apply ? '' : '  (dry run: nothing is written)'}`)
  run(lazyPgDb(env)(), slug, apply)
    .then((lines) => {
      lines.forEach((l) => console.log('  ' + l))
      console.log(apply ? 'Done.' : 'Dry run only. Run again with --yes to apply.')
      process.exit(0)
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err)
      process.exit(1)
    })
}

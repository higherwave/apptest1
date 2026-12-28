// My notifications: one page per person that gathers a week of what concerns them, and the weekly email that summarises it (notifications slice 1).
// The page is the detail: each section in full, each item as it stands now (a launch signed off on Tuesday reads as signed off). The email is the summary:
// a headline per section with its count and the top lines, then a link to the page. Both are built here from the same sections, so they never disagree.
//
// Where a section comes from:
//   Waiting on you            the shared approvals service, now (a standing list, not the week's messages)
//   Your launches, What customers say since launch, To do this week, Releases you approve, Design system
//                             this person's stored messages of the week (core.notifications), grouped by kind, read with the bell's own wording (describe)
//   Customer topics           the Pulse digest's comparison of the weekly snapshots, plus the week's Pulse alerts; owners and people given Pulse only
//   Your open work            projects they created or last edited, in teams they edit, with a step still to do, now
// A section with nothing in it is left out. Titles and counts only, as in every other message: no quotes or signal text.
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { approvalsWaitingOn } from './approvals.js'
import { RESULT_LABEL } from './closed-loop-verdict.js'
import { describe } from './inbox.js'
import { openItems } from './notifications.js'
import { compare, snapshotOf, type Digest, type Snapshot } from './pulse-digest.js'
import { esc, first, plural, receivesAlerts } from './pulse-alerts.js'
import { listTopics, topPriorities } from './pulse.js'
import { T } from '../shared/terms.mjs'

export type SectionKey = 'waiting' | 'launches' | 'customers' | 'todo' | 'releases' | 'topics' | 'openWork' | 'design' | 'work' | 'pages'
export type MyItem = { id: string; title: string; detail: string | null; path: string; at: string | null; state: string | null }
export type MySection = { key: SectionKey; title: string; summary: string; items: MyItem[] }
export type MyNotifications = { week: string | null; from: string; to: string; sections: MySection[] }

export const SECTION_TITLES: Record<SectionKey, string> = {
  waiting: 'Waiting on you',
  launches: 'Your launches',
  customers: 'What customers say since launch',
  todo: 'To do this week',
  releases: 'Releases you approve',
  topics: 'Customer topics',
  openWork: 'Your open work',
  design: 'Design system',
  work: 'Your designs',
  pages: 'Live pages',
}
const ORDER: SectionKey[] = ['waiting', 'launches', 'customers', 'todo', 'releases', 'topics', 'openWork', 'design', 'work', 'pages']

/** Which section a stored message belongs in. Kinds not listed are asks (shown through Waiting on you) or are not part of the week. */
export const SECTION_OF: Record<string, SectionKey> = {
  'launch.decided': 'launches',
  'launch.answered': 'launches',
  'launch.requirements_locked': 'launches',
  'launch.requirements_reopened': 'launches',
  'launch.approver_missing': 'launches',
  'launch.verdict': 'customers',
  'launch.readings_due': 'todo',
  'launch.data_waiting': 'todo',
  'launch.data_failed': 'todo',
  'launch.storyboard': 'releases',
  'pulse.alert': 'topics',
  'approval.decided': 'design',
  'timbre.monitor_report': 'pages',
  'work.version_added': 'work',
  'work.status_changed': 'work',
  'work.marked_final': 'work',
}

const DAY = 86_400_000
const isDate = (s: string | undefined | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
const dayOf = (d: Date) => d.toISOString().slice(0, 10)

/**
 * The time a page covers. With a week (the Monday a digest went out), the seven days before that Monday, which is what that email summarised, so a link in an older
 * email opens that week (what happens on the Monday itself goes in the next one); without one, the last seven days.
 */
export function periodOf(week: string | null | undefined, now: Date): { week: string | null; from: Date; to: Date } {
  if (isDate(week)) {
    const end = new Date(Date.parse(`${week}T00:00:00Z`))
    return { week, from: new Date(end.getTime() - 7 * DAY), to: end }
  }
  return { week: null, from: new Date(now.getTime() - 7 * DAY), to: now }
}

const arrow = (m: Digest['top'][number]['moved']) => (m === 'new' ? 'new in the top' : m === 0 ? 'no change' : m > 0 ? `up ${m}` : `down ${-m}`)
const sinceText = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** The Customer topics section from a digest: Top Priorities with how each moved, new topics, topics that left the top, then the week's alerts. Pure. */
export function topicsSection(d: Digest, since: string | null, alerts: MyItem[] = []): MySection | null {
  const at = (id: string) => `/pulse/topics/${id}`
  const items: MyItem[] = [
    ...d.top.map((t) => ({ id: `top:${t.id}`, title: `${t.rank}. ${t.title}`, detail: `${plural(t.signals, 'signal', 'signals')}, ${arrow(t.moved)}`, path: at(t.id), at: null, state: 'Top Priorities' })),
    ...d.isNew.map((t) => ({ id: `new:${t.id}`, title: t.title, detail: plural(t.signals, 'signal', 'signals'), path: at(t.id), at: null, state: 'New topic' })),
    ...d.left.map((t) => ({ id: `left:${t.id}`, title: t.title, detail: null, path: at(t.id), at: null, state: 'Left the top' })),
    ...alerts,
  ]
  if (!items.length) return null
  const bits = [`${plural(d.added, 'new signal', 'new signals')}${since ? ` since ${sinceText(since)}` : ''}`, ...(d.isNew.length ? [plural(d.isNew.length, 'new topic', 'new topics')] : []), ...(alerts.length ? [plural(alerts.length, 'alert', 'alerts')] : [])]
  return { key: 'topics', title: SECTION_TITLES.topics, summary: bits.join(', '), items }
}

type Weeks = Record<string, Snapshot>
/** The comparison the Customer topics section shows: for a past week, that Monday's snapshot against the one before; for now, the latest snapshot against today. */
async function topicsFor(db: Queryable, ctx: RequestContext, period: { week: string | null }, now: Date, onlyChanges = false): Promise<{ digest: Digest; since: string | null } | null> {
  const topics = (await listTopics(db, ctx, now)).topics
  if (!topics.length) return null
  const current = snapshotOf(topics)
  const weeks = ((await db.query(`select digest_state from core.pulse_state where workspace_id = $1`, [ctx.workspaceId])).rows[0]?.digest_state ?? {}) as Weeks
  const still = (s: Snapshot): Digest => ({ top: Object.entries(s.topics).filter(([, t]) => t.top).sort((a, b) => a[1].rank - b[1].rank).map(([id, t]) => ({ id, title: t.title, rank: t.rank, signals: t.signals, moved: 0 as const })), isNew: [], left: [], added: 0 })
  if (period.week && weeks[period.week]) {
    const earlier = Object.keys(weeks).filter((k) => k < period.week!).sort().pop()
    const moved = earlier ? compare(weeks[earlier], weeks[period.week]) : null
    if (!moved && onlyChanges) return null
    return { digest: moved || still(weeks[period.week]), since: earlier ?? null }
  }
  const earlier = Object.keys(weeks).filter((k) => k <= dayOf(now)).sort().pop()
  const moved = earlier ? compare(weeks[earlier], current) : null
  if (!moved && onlyChanges) return null
  // Nothing moved (or nothing to compare with): where the top stands now, every line "no change".
  return { digest: moved || still(current), since: earlier ?? null }
}

type Row = { id: string; kind: string; payload: Record<string, any>; created_at: string | Date; launch_name: string | null }

/** What each launch named in the week's messages is now: the result customers give it once it is watched, else its final decision, else in review. */
async function launchStates(db: Queryable, ids: string[]): Promise<Map<string, { decision: string; result: string | null }>> {
  const out = new Map<string, { decision: string; result: string | null }>()
  if (!ids.length) return out
  const decided = (
    await db.query(
      `select distinct on (launch_id) launch_id::text as id, answer from delivery.launch_approval_answers where step = 'final_decision' and launch_id::text = any($1::text[]) order by launch_id, answered_at desc`,
      [ids],
    )
  ).rows as { id: string; answer: string }[]
  for (const id of ids) out.set(id, { decision: 'In review', result: null })
  for (const r of decided) out.set(r.id, { decision: r.answer === 'no_go' ? 'Not signed off' : r.answer.startsWith('go') ? 'Signed off' : 'In review', result: null })
  const results = (
    await db.query(
      `select distinct on (w.launch_id) w.launch_id::text as id, coalesce(c.result, '') as result
         from delivery.launch_watches w join delivery.launch_watch_checks c on c.watch_id = w.id
        where w.launch_id::text = any($1::text[]) order by w.launch_id, c.checked_on desc, c.created_at desc`,
      [ids],
    )
  ).rows as { id: string; result: string }[]
  for (const r of results) if (r.result in RESULT_LABEL) out.get(r.id)!.result = RESULT_LABEL[r.result as keyof typeof RESULT_LABEL]
  return out
}

/**
 * The page: this person's sections for a week (or the last seven days). Only what they would have been told, and Customer topics only for those Pulse is given to.
 * `forEmail`: what the Monday email needs: Customer topics only when something moved.
 */
export async function myNotifications(db: Db, ctx: RequestContext, opts: { week?: string | null; now?: Date; forEmail?: boolean } = {}): Promise<MyNotifications> {
  const now = opts.now ?? new Date()
  const period = periodOf(opts.week, now)
  const sections = new Map<SectionKey, MySection>()
  const add = (key: SectionKey, item: MyItem) => {
    const s = sections.get(key) ?? { key, title: SECTION_TITLES[key], summary: '', items: [] }
    s.items.push(item)
    sections.set(key, s)
  }

  // Waiting on you: what is open now, oldest first.
  for (const w of await approvalsWaitingOn(db, ctx)) {
    add('waiting', { id: `${w.requestId}:${w.stageKey}`, title: w.title, detail: `${w.subjectLabel}, ${w.stageName}: ${w.role === 'approver' ? T.approver : T.backup}${w.covering ? ', covering while away' : ''}${w.reopened ? ', asked again' : ''}`, path: w.path ?? '/', at: w.askedAt, state: 'Waiting' })
  }

  // The week's stored messages, newest first, each in its section.
  const rows = (
    await db.query(
      `select n.id, n.kind, n.payload, n.created_at, l.name as launch_name
         from core.notifications n left join delivery.launches l on n.payload->>'launchId' is not null and l.id::text = n.payload->>'launchId'
        where n.recipient_id = $1 and n.kind = any($2::text[]) and n.created_at >= $3 and n.created_at < $4
        order by n.created_at desc limit 200`,
      [ctx.userId, Object.keys(SECTION_OF), period.from.toISOString(), period.to.toISOString()],
    )
  ).rows as Row[]
  const launchIds = [...new Set(rows.map((r) => r.payload?.launchId).filter((x): x is string => typeof x === 'string'))]
  const states = await launchStates(db, launchIds)
  const pulse = await receivesAlerts(db, { workspaceId: ctx.workspaceId, userId: ctx.userId, role: ctx.role, external: !!ctx.external })
  const alerts: MyItem[] = []
  for (const r of rows) {
    const key = SECTION_OF[r.kind]
    const d = describe(r.kind, r.payload ?? {}, r.launch_name)
    const launch = typeof r.payload?.launchId === 'string' ? states.get(r.payload.launchId) : undefined
    const state = r.kind === 'launch.verdict' ? (launch?.result ?? null) : launch ? (launch.result ?? launch.decision) : null
    const item = { id: r.id, ...d, at: new Date(r.created_at).toISOString(), state }
    if (key === 'topics') {
      if (pulse) alerts.push(item)
    } else add(key, item)
  }

  if (pulse) {
    const t = await topicsFor(db, ctx, period, now, opts.forEmail).catch((err) => {
      console.error('my notifications: topics failed', err instanceof Error ? err.message : err)
      return null
    })
    const s = t ? topicsSection(t.digest, t.since, alerts) : alerts.length ? { key: 'topics' as const, title: SECTION_TITLES.topics, summary: plural(alerts.length, 'alert', 'alerts'), items: alerts } : null
    if (s) sections.set('topics', s)
  }

  // Your open work: the projects they created or last edited, in teams they still edit, with a step still to do (once the daily reminder; decided 2026-12-14).
  if (!ctx.external && ['owner', 'editor'].includes(ctx.role)) {
    const editing = new Set((await db.query(`select team_id from core.team_memberships where user_id = $1 and workspace_id = $2 and role in ('owner', 'editor')`, [ctx.userId, ctx.workspaceId])).rows.map((r) => r.team_id as string))
    const mine = new Set((await db.query(`select id from core.projects where workspace_id = $1 and (created_by = $2 or updated_by = $2)`, [ctx.workspaceId, ctx.userId])).rows.map((r) => r.id as string))
    for (const i of await openItems(db, ctx.workspaceId)) if (i.teamId && editing.has(i.teamId) && mine.has(i.projectId)) add('openWork', { id: `open:${i.projectId}`, title: i.name, detail: i.text, path: i.path, at: null, state: null })
  }

  for (const s of sections.values()) if (!s.summary) s.summary = summaryOf(s)
  return { week: period.week, from: period.from.toISOString(), to: period.to.toISOString(), sections: ORDER.map((k) => sections.get(k)).filter((s): s is MySection => !!s) }
}

/** The line under a section's heading: how many, in words. */
export function summaryOf(s: Pick<MySection, 'key' | 'items'>): string {
  const n = s.items.length
  switch (s.key) {
    case 'waiting': return `${plural(n, 'answer is', 'answers are')} needed from you`
    case 'launches': return plural(n, 'update', 'updates')
    case 'customers': return `${plural(n, 'launch result', 'launch results')} moved`
    case 'todo': return plural(n, 'thing to do', 'things to do')
    case 'releases': return plural(n, 'update', 'updates')
    case 'openWork': return `${plural(n, 'project has', 'projects have')} a step still to do`
    case 'design': return plural(n, 'version decided', 'versions decided')
    case 'work': return plural(n, 'update', 'updates')
    case 'pages': return plural(n, 'weekly check', 'weekly checks')
    default: return plural(n, 'item', 'items')
  }
}

/** How many lines of each section the email shows before "and N more". */
export const EMAIL_LINES = 3

/** The weekly email: a headline per section with its count and its first lines, then "See it all". Titles and counts only. Pure, so the tests can read it. */
export function composeWeekly(o: { name: string; sections: MySection[]; base: string; week: string; unsubscribe: string | null; sample?: boolean }) {
  const page = `${o.base}/my-notifications?week=${o.week}`
  const subject = `${o.sample ? '[Sample] ' : ''}Signal Flow: your week`
  const intro = 'What happened this week that concerns you. Each section is in full on your My notifications page.'
  const lines = (s: MySection) => s.items.slice(0, EMAIL_LINES)
  const more = (s: MySection) => Math.max(0, s.items.length - EMAIL_LINES)
  const line = (i: MyItem) => [i.title, i.detail].filter(Boolean).join(': ')
  const text = [
    `Hi ${first(o.name)},`, '', ...(o.sample ? ['This is a sample. It shows every section you can get, as it stands now.', ''] : []), intro,
    ...o.sections.flatMap((s) => ['', `${s.title}: ${s.summary}`, ...lines(s).map((i) => `  ${line(i)}\n  ${o.base}${i.path}`), ...(more(s) ? [`  and ${more(s)} more`] : [])]),
    '', `See it all: ${page}`,
    ...(o.unsubscribe ? ['', `Stop the weekly digest: ${o.unsubscribe}`] : []),
  ].join('\n')
  const html = [
    `<p>Hi ${esc(first(o.name))},</p>`, ...(o.sample ? ['<p><strong>This is a sample. It shows every section you can get, as it stands now.</strong></p>'] : []), `<p>${esc(intro)}</p>`,
    ...o.sections.flatMap((s) => [
      `<h3>${esc(s.title)}</h3>`, `<p>${esc(s.summary)}</p>`,
      `<ul>${lines(s).map((i) => `<li><a href="${esc(`${o.base}${i.path}`)}">${esc(i.title)}</a>${i.detail ? `: ${esc(i.detail)}` : ''}</li>`).join('')}</ul>`,
      ...(more(s) ? [`<p>and ${more(s)} more</p>`] : []),
    ]),
    `<p><a href="${esc(page)}">See it all</a></p>`,
    ...(o.unsubscribe ? [`<p><small><a href="${esc(o.unsubscribe)}">Stop the weekly digest</a></small></p>`] : []),
  ].join('\n')
  return { subject, text, html }
}

/** What the read-only demo visitor sees: Anchor CX's week. Nothing is stored and every link stays inside the demo's own pages. */
export function demoMyNotifications(now: Date = new Date()): MyNotifications {
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
  const launch = 'Health score explanations: general availability'
  const s = (key: SectionKey, items: MyItem[], summary?: string): MySection => ({ key, title: SECTION_TITLES[key], summary: summary ?? summaryOf({ key, items }), items })
  return {
    week: null,
    from: new Date(now.getTime() - 7 * DAY).toISOString(),
    to: now.toISOString(),
    sections: [
      s('waiting', [{ id: 'demo-w1', title: launch, detail: `Launch, Documentation: ${T.approver}`, path: '/launches', at: ago(30), state: 'Waiting' }]),
      s('launches', [
        { id: 'demo-l1', title: `${launch}: a step was answered`, detail: 'Legal', path: '/launches', at: ago(46), state: 'In review' },
        { id: 'demo-l2', title: `${launch}: the requirements are locked`, detail: null, path: '/launches', at: ago(70), state: 'In review' },
      ]),
      s('customers', [{ id: 'demo-c1', title: 'Health score trust: watching, from what customers say', detail: null, path: '/launches', at: ago(52), state: 'Watching' }]),
      s('todo', [{ id: 'demo-t1', title: 'Health score trust: record what the measures show', detail: null, path: '/launches', at: ago(60), state: null }]),
      s('topics', [
        { id: 'demo-p1', title: '1. The health score can’t be explained, so it isn’t trusted', detail: '14 signals, up 1', path: '/pulse', at: null, state: 'Top Priorities' },
        { id: 'demo-p2', title: '2. Alerts are noisy and early warning comes late', detail: '11 signals, down 1', path: '/pulse', at: null, state: 'Top Priorities' },
        { id: 'demo-p3', title: '3. Reporting to leadership is manual and out of date', detail: '8 signals, no change', path: '/pulse', at: null, state: 'Top Priorities' },
        { id: 'demo-p4', title: 'Nobody owns a risk alert once it fires', detail: '3 signals', path: '/pulse', at: null, state: 'New topic' },
      ], '9 new signals, 1 new topic'),
      s('openWork', [{ id: 'demo-o1', title: 'Renewal workspace', detail: 'Review the themes and set priorities', path: '/projects', at: null, state: null }]),
    ],
  }
}

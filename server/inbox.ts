// The in-app bell: what the app has told this person lately, read from the messages it already keeps (core.notifications), so an email and its bell entry are one record. Launch
// events and Pulse alerts and digests are shown; the daily reminder is not (it is about the person's own unfinished work, and the Projects page says that).
// A line is built from the stored kind and payload (titles and counts only, as in the email) and says where it leads. Held and skipped messages show too: a message the email
// did not send (a recipient limit, emails switched off) is still news in the app. The read-only demo visitor sees a few sample lines (Anchor CX's story) and nothing is stored.
import type { Queryable } from './db.js'
import { stepLabel } from '../shared/launch.mjs'
import { RESULT_LABEL, VERDICT_LABEL } from './closed-loop-verdict.js'
import { T } from '../shared/terms.mjs'
import { APPROVAL_MESSAGE_KINDS } from './approvals.js'

export const INBOX_DAYS = 60
/** The bell has two lists, Unread and History; each shows up to this many of the newest. */
export const INBOX_LIMIT = 30
export type InboxItem = { id: string; kind: string; title: string; detail: string | null; path: string; at: string; read: boolean }

const LAUNCH_KINDS = ['launch.requested', 'launch.answered', 'launch.decided', 'launch.ready_for_signoff', 'launch.reopened', 'launch.escalated', 'launch.approver_missing', 'launch.readings_due', 'launch.data_waiting', 'launch.data_failed', 'launch.verdict', 'launch.reviewer_away', 'launch.storyboard', 'launch.requirements_locked', 'launch.requirements_reopened']
export const INBOX_KINDS = [...LAUNCH_KINDS, 'pulse.alert', 'pulse.digest', 'timbre.monitor_report', 'work.version_added', 'work.status_changed', 'work.marked_final', ...APPROVAL_MESSAGE_KINDS]
const WORK_STATUS: Record<string, string> = { exploring: 'In review', in_review: 'In review', set_aside: 'Set aside' }

type Row = { id: string; kind: string; payload: Record<string, any>; created_at: string | Date; read_at: string | Date | null; launch_name: string | null }
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
/** "5 updates in 3 sections", from the counts the weekly email stored. */
const weeklyDetail = (sections: Record<string, unknown>) => {
  const counts = Object.values(sections).map(Number).filter((n) => n > 0)
  return `${plural(counts.reduce((a, n) => a + n, 0), 'update', 'updates')} in ${plural(counts.length, 'section', 'sections')}`
}

/** The words and the place for one stored message. Pure, so the tests can read every kind. */
export function describe(kind: string, payload: Record<string, any>, launchName: string | null): { title: string; detail: string | null; path: string } {
  const name = launchName ?? 'A launch'
  const launchId = typeof payload.launchId === 'string' ? payload.launchId : null
  const steps: string[] = Array.isArray(payload.steps) ? payload.steps : typeof payload.step === 'string' ? [payload.step] : []
  const labels = steps.map((k) => stepLabel(k)).join(', ')
  const at = launchId ? `/launches/${launchId}${steps.length === 1 ? `?step=${steps[0]}` : ''}` : '/launches'
  const brief = launchId ? `/launches/${launchId}?tab=brief` : '/launches'
  switch (kind) {
    case 'launch.requested': return { title: `${name}: your answer is needed`, detail: steps.length ? `Waiting on you: ${labels}` : null, path: at }
    case 'launch.answered': return { title: `${name}: a step was answered`, detail: labels || null, path: at }
    case 'launch.decided': return { title: `${name}: the decision was made`, detail: null, path: at }
    case 'launch.ready_for_signoff': return { title: `${name}: ready for the final decision`, detail: null, path: at }
    case 'launch.reopened': return { title: `${name}: changed, please confirm your answer`, detail: labels || null, path: at }
    case 'launch.escalated': return { title: `${name}: a request is still waiting`, detail: labels || null, path: at }
    case 'launch.approver_missing': return { title: `${name}: a step has no ${T.approver}`, detail: null, path: at }
    case 'launch.readings_due': return { title: `${name}: record what the measures show`, detail: null, path: at }
    case 'launch.data_waiting': return { title: `${name}: ${plural(Number(payload.count ?? 1), 'thing', 'things')} to confirm`, detail: 'From the scheduled Snowflake read', path: `${at.split('?')[0]}?tab=success` }
    case 'launch.data_failed': return { title: `${name}: Snowflake could not be read`, detail: 'Two reads in a row failed', path: `${at.split('?')[0]}?tab=success` }
    // The launch's result rolled up from its topics; notices from before the roll-up carry only the launch-level verdict.
    case 'launch.verdict': return { title: typeof payload.result === 'string' && payload.result in RESULT_LABEL ? `${name}: ${RESULT_LABEL[payload.result as keyof typeof RESULT_LABEL].toLowerCase()}, from what customers say` : `${name}: customers say ${typeof payload.verdict === 'string' ? (VERDICT_LABEL[payload.verdict as keyof typeof VERDICT_LABEL] ?? payload.verdict).toLowerCase() : 'it changed'}`, detail: null, path: `${at.split('?')[0]}?tab=success` }
    case 'launch.reviewer_away': return { title: typeof payload.away === 'string' ? `You are covering for ${payload.away}` : 'You are covering for someone who is away', detail: Array.isArray(payload.steps) ? payload.steps.join(', ') : null, path: '/launches' }
    case 'launch.storyboard': return { title: `${name}: the storyboard is written`, detail: null, path: brief }
    case 'launch.requirements_locked': return { title: `${name}: the requirements are locked`, detail: null, path: brief }
    case 'launch.requirements_reopened': return { title: `${name}: the requirements were reopened`, detail: null, path: brief }
    case 'pulse.alert': {
      const lines: string[] = Array.isArray(payload.items) ? payload.items.map((i: any) => i?.line).filter((l: unknown): l is string => typeof l === 'string') : []
      // The topic's own page when every alert in the message is about the same topic, else the topics list.
      const topics = Array.isArray(payload.items) ? [...new Set(payload.items.map((i: any) => i?.topicId).filter((t: unknown): t is string => typeof t === 'string'))] : []
      const first = topics.length === 1 ? { topicId: topics[0] } : null
      const one = !!first
      return { title: lines.length === 1 ? lines[0] : `${plural(Array.isArray(payload.items) ? payload.items.length : lines.length || 1, 'alert', 'alerts')} in Pulse`, detail: lines.length > 1 ? lines.join('. ') : null, path: one && first ? `/pulse/topics/${first.topicId}` : '/pulse' }
    }
    // The weekly digest (once only Pulse's); it opens My notifications at the week it covered.
    case 'pulse.digest': return { title: 'Your weekly digest', detail: payload.sections && typeof payload.sections === 'object' ? weeklyDetail(payload.sections) : typeof payload.added === 'number' ? `${plural(payload.added, 'new signal', 'new signals')}, ${plural(Number(payload.topics ?? 0), 'topic', 'topics')} in Top Priorities` : null, path: typeof payload.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.week) ? `/my-notifications?week=${payload.week}` : '/my-notifications' }
    case 'timbre.monitor_report': {
      const n = (key: string) => Number(payload[key] ?? 0)
      const bits = [n('slipped') && `${n('slipped')} slipped`, n('improved') && `${n('improved')} improved`, n('rulesChanged') && `${n('rulesChanged')} lower after a change of rules`, n('unreachable') && `${n('unreachable')} could not be opened`, `${plural(n('findings'), 'finding', 'findings')} open`].filter(Boolean)
      return { title: `Weekly page check: ${plural(n('total'), 'page', 'pages')}`, detail: bits.join(', '), path: '/timbre/monitoring' }
    }
    // Current work (slice 5): someone else changed a design the person owns.
    case 'work.version_added':
    case 'work.status_changed':
    case 'work.marked_final': {
      const design = typeof payload.name === 'string' ? payload.name : 'A design'
      const by = typeof payload.by === 'string' ? payload.by : 'Someone'
      const path = typeof payload.designId === 'string' && /^[0-9a-f-]{36}$/i.test(payload.designId) ? `/timbre/work/${payload.designId}` : '/timbre/work'
      const n = Number(payload.version)
      if (kind === 'work.version_added') return { title: `${design}: ${n ? `version ${n}` : 'a new version'} published`, detail: `By ${by}`, path: n ? `${path}?v=${n}` : path }
      if (kind === 'work.marked_final') return { title: `${design}: ${n ? `version ${n}` : 'a version'} marked final`, detail: `By ${by}`, path: n ? `${path}?v=${n}` : path }
      return { title: `${design}: moved to ${WORK_STATUS[payload.status as string] ?? 'a new status'}`, detail: `By ${by}`, path }
    }
    // Shared approvals (slice A3b): the payload carries the kind of item, its title and where to answer.
    case 'approval.requested':
    case 'approval.changes_requested':
    case 'approval.decided': {
      const item = `${typeof payload.subjectLabel === 'string' ? payload.subjectLabel : 'An item'}: ${typeof payload.title === 'string' ? payload.title : 'untitled'}`
      const where = typeof payload.path === 'string' && payload.path.startsWith('/') ? payload.path : '/'
      const stage = typeof payload.stageName === 'string' ? payload.stageName : null
      if (kind === 'approval.requested') return { title: payload.reopened ? `${item}: changed, please answer again` : `${item}: your answer is needed`, detail: stage, path: where }
      if (kind === 'approval.changes_requested') return { title: `${item}: changes requested`, detail: stage && typeof payload.by === 'string' ? `${payload.by}, at ${stage}` : stage, path: where }
      return { title: `${item}: ${payload.outcome === 'approved' ? 'approved' : 'not approved'}`, detail: null, path: where }
    }
    default: return { title: 'Signal Flow', detail: null, path: '/' }
  }
}

/**
 * This person's messages for the bell: the newest unread ones and the newest read ones (History), each list capped, and the number unread over the whole window, so a message that does
 * not fit is still counted. A message moves from Unread to History when it is read.
 */
export async function listInbox(db: Queryable, userId: string, now: Date = new Date()): Promise<{ unread: number; items: InboxItem[] }> {
  const since = new Date(now.getTime() - INBOX_DAYS * 86_400_000).toISOString()
  const pick = async (read: boolean) =>
    (
      await db.query(
        `select n.id, n.kind, n.payload, n.created_at, n.read_at, l.name as launch_name
           from core.notifications n left join delivery.launches l on n.payload->>'launchId' is not null and l.id::text = n.payload->>'launchId'
          where n.recipient_id = $1 and n.kind = any($2::text[]) and n.created_at > $3 and (n.read_at is not null) = $4
          order by n.created_at desc limit $5`,
        [userId, INBOX_KINDS, since, read, INBOX_LIMIT],
      )
    ).rows as Row[]
  const rows = [...(await pick(false)), ...(await pick(true))].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
  const unread = Number((await db.query(`select count(*)::int as n from core.notifications where recipient_id = $1 and kind = any($2::text[]) and created_at > $3 and read_at is null`, [userId, INBOX_KINDS, since])).rows[0].n)
  return { unread, items: rows.map((r) => ({ id: r.id, kind: r.kind, ...describe(r.kind, r.payload ?? {}, r.launch_name), at: new Date(r.created_at).toISOString(), read: !!r.read_at })) }
}

/** Marks some (or all) of this person's messages read. Another person's ids do nothing. */
export async function markRead(db: Queryable, userId: string, what: { all?: boolean; ids?: string[] }): Promise<void> {
  if (what.all) await db.query(`update core.notifications set read_at = now() where recipient_id = $1 and read_at is null and kind = any($2::text[])`, [userId, INBOX_KINDS])
  else if (what.ids?.length) await db.query(`update core.notifications set read_at = now() where recipient_id = $1 and read_at is null and id = any($2::uuid[])`, [userId, what.ids])
}

/** What the read-only demo visitor sees: a few lines from Anchor CX's story, so the bell is not empty. Nothing is stored and nothing leads out of the demo's own pages. */
export function demoInbox(now: Date = new Date()): { unread: number; items: InboxItem[] } {
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
  const items: InboxItem[] = [
    { id: 'demo-1', kind: 'pulse.alert', title: 'Trust and accuracy: now number 1 in Top Priorities (14 signals from 6 accounts)', detail: null, path: '/pulse', at: ago(3), read: false },
    { id: 'demo-2', kind: 'launch.requested', title: 'Health score explainer: your answer is needed', detail: '2 steps waiting for you', path: '/launches', at: ago(20), read: false },
    { id: 'demo-3', kind: 'launch.answered', title: 'Health score explainer: a step was answered', detail: null, path: '/launches', at: ago(46), read: true },
    { id: 'demo-4', kind: 'pulse.digest', title: 'Your weekly digest', detail: '9 new signals, 6 topics in Top Priorities', path: '/my-notifications', at: ago(120), read: true },
  ]
  return { unread: items.filter((i) => !i.read).length, items }
}

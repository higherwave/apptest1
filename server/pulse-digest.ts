// The weekly digest (once only Pulse's): one email a person, Monday between 6am and 6pm where they are (their saved time zone, else UTC), summarising their My notifications
// page for the week that ended: what still waits on them first, then a headline per section with its count and first lines, and a link to the page at that week. Awareness messages (notifications slice 2)
// are no longer emailed one by one; they wait for this. Titles and counts only. A week with nothing in any section sends nothing.
//
// Customer topics compares small snapshots kept per Monday in core.pulse_state.digest_state (the last few weeks), taken the first time the job runs for that Monday, so
// people in different time zones are told the same story. A person's choice (Settings) and their stop link are the kind 'pulse.digest'. Held and placeholder rules are the alerts'.
import { createHash } from 'node:crypto'
import type { RequestContext } from './context.js'
import type { Db, Env } from './db.js'
import { holdReason } from './launch-notices.js'
import type { Mailer } from './mailer.js'
import { localParts, PULSE_DIGEST, unsubscribeLink } from './notifications.js'
import { listTopics, topPriorities, type Topic } from './pulse.js'
import { composeWeekly, myNotifications, type SectionKey } from './my-notifications.js'
import { contextForUser } from './context.js'
import { baseUrlFor } from './workspace-urls.js'

export const SEND_HOUR = 6
export const CATCH_UP_HOURS = 12
const KEEP_WEEKS = 4

export type Snapshot = { signals: number; topics: Record<string, { title: string; rank: number; signals: number; top: boolean }> }
type Weeks = Record<string, Snapshot>

/** How the topics stand now, small enough to keep: titles, ranks and counts. */
export function snapshotOf(topics: Topic[]): Snapshot {
  const top = new Set(topPriorities(topics).map((t) => t.id))
  return { signals: topics.reduce((a, t) => a + t.signals, 0), topics: Object.fromEntries(topics.map((t) => [t.id, { title: t.title, rank: t.rank, signals: t.signals, top: top.has(t.id) }])) }
}

export type Digest = {
  top: { id: string; title: string; rank: number; signals: number; moved: number | 'new' | 0 }[]
  isNew: { id: string; title: string; signals: number }[]
  left: { id: string; title: string }[]
  added: number
}

/** What changed between two snapshots, or null when nothing did (no rank moved in the top, nothing new or gone, no signals added). */
export function compare(before: Snapshot, now: Snapshot): Digest | null {
  const top = Object.entries(now.topics)
    .filter(([, t]) => t.top)
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([id, t]) => {
      const was = before.topics[id]
      const moved: Digest['top'][number]['moved'] = !was || !was.top ? 'new' : was.rank - t.rank
      return { id, title: t.title, rank: t.rank, signals: t.signals, moved }
    })
  const isNew = Object.entries(now.topics).filter(([id]) => !before.topics[id]).map(([id, t]) => ({ id, title: t.title, signals: t.signals }))
  const left = Object.entries(before.topics).filter(([id, t]) => t.top && !now.topics[id]?.top).map(([id, t]) => ({ id, title: now.topics[id]?.title ?? t.title }))
  const added = Math.max(0, now.signals - before.signals)
  const moved = top.some((t) => t.moved !== 0)
  return moved || isNew.length || left.length || added ? { top, isNew, left, added } : null
}

const isMonday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() === 1

export type DigestRun = { workspaces: number; baselined: number; due: number; sent: number; held: number; quiet: number; failed: number }
type Deps = { db: Db; env: Env; mailer: Mailer; now?: Date }

/** The sections the Monday email carries: all of them. Waiting on you (slice 4) is a safety net for an ask missed during the week, not a second ask. */
export const EMAIL_SECTIONS = new Set<SectionKey>(['waiting', 'launches', 'customers', 'todo', 'releases', 'topics', 'openWork', 'design', 'work', 'pages'])
/** Standing lists: true every week until someone acts. A week with only these, saying what the last email said, is quiet. */
const STANDING = new Set<SectionKey>(['waiting', 'openWork'])
const placeholder = (email: string) => /\.(example|test|invalid)$/i.test(email)

/**
 * Sends the week's email to everyone it is Monday morning for: one per person, built from their My notifications sections for the week that just ended. Safe to run every
 * hour: a person is sent one a week, and nothing at all in a week with nothing in any section. Someone whose browser never reported a time zone is sent it on UTC's Monday.
 */
export async function runPulseDigest(deps: Deps): Promise<DigestRun> {
  const out: DigestRun = { workspaces: 0, baselined: 0, due: 0, sent: 0, held: 0, quiet: 0, failed: 0 }
  const now = deps.now ?? new Date()
  const all = (await deps.db.query(`select id from core.workspaces order by created_at`)).rows as { id: string }[]
  for (const { id } of all) {
    out.workspaces++
    try {
      await forWorkspace(deps, now, id, out)
    } catch (err) {
      console.error('weekly digest failed', err instanceof Error ? err.message : err)
    }
  }
  return out
}

type Person = { userId: string; email: string; name: string; timeZone: string; emailOn: boolean }

async function forWorkspace(deps: Deps, now: Date, workspaceId: string, out: DigestRun): Promise<void> {
  const members = (
    await deps.db.query(
      `select u.id, u.email, coalesce(u.display_name, split_part(u.email, '@', 1)) as name, u.time_zone, coalesce(np.enabled, true) as email_on
         from core.memberships m join core.users u on u.id = m.user_id
         left join core.notification_preferences np on np.user_id = u.id and np.kind = $2 and np.channel = 'email'
        where m.workspace_id = $1 order by u.email`,
      [workspaceId, PULSE_DIGEST],
    )
  ).rows as { id: string; email: string; name: string; time_zone: string | null; email_on: boolean }[]
  const people: Person[] = members
    .map((r) => ({ userId: r.id, email: r.email, name: r.name, timeZone: r.time_zone && localParts(now, r.time_zone) ? r.time_zone : 'UTC', emailOn: !!r.email_on }))
    .filter((p) => {
      if (placeholder(p.email)) return false
      const l = localParts(now, p.timeZone)!
      return isMonday(l.date) && l.hour >= SEND_HOUR && l.hour < SEND_HOUR + CATCH_UP_HOURS
    })
  if (!people.length) return
  const monday = (p: Person) => localParts(now, p.timeZone)!.date
  const db = deps.db.inWorkspace(workspaceId)
  // Customer topics: the snapshot for each Monday is taken the first time anyone is due, so everyone is compared with the same earlier week.
  const pulseOn = !!(await deps.db.query(`select 1 from core.workspace_features where workspace_id = $1 and feature = 'pulse' and enabled`, [workspaceId])).rows[0]
  if (pulseOn) {
    const weeks = ((await db.query(`select digest_state from core.pulse_state where workspace_id = $1`, [workspaceId])).rows[0]?.digest_state ?? {}) as Weeks
    const fresh = [...new Set(people.map(monday))].filter((d) => !weeks[d])
    if (fresh.length) {
      const current = snapshotOf((await listTopics(db, { workspaceId } as RequestContext, now)).topics)
      for (const date of fresh) {
        if (!Object.keys(weeks).some((k) => k < date)) out.baselined++
        weeks[date] = current
      }
      const keep = Object.keys(weeks).sort().slice(-KEEP_WEEKS)
      for (const k of Object.keys(weeks)) if (!keep.includes(k)) delete weeks[k]
      await db.query(`insert into core.pulse_state (workspace_id, digest_state) values ($1, $2) on conflict (workspace_id) do update set digest_state = excluded.digest_state`, [workspaceId, JSON.stringify(weeks)])
    }
  }
  const base = await baseUrlFor(deps.db, deps.env, workspaceId)
  for (const to of people) await sendOne(deps, workspaceId, to, monday(to), base, now, out)
}

async function sendOne(deps: Deps, workspaceId: string, to: Person, date: string, base: string | null, now: Date, out: DigestRun): Promise<void> {
  try {
    const ctx = await contextForUser(deps.db, workspaceId, to.userId)
    if (!ctx) return
    const page = await myNotifications(deps.db.inWorkspace(workspaceId), ctx, { week: date, now, forEmail: true })
    const sections = page.sections.filter((s) => EMAIL_SECTIONS.has(s.key))
    out.due++
    // Standing lists do not go quiet on their own: a week with nothing but open work and open requests, each saying what the last email said, is a quiet week.
    const list = (key: SectionKey) => (sections.find((s) => s.key === key)?.items ?? []).map((i) => `${i.id}|${i.detail ?? ''}`).sort()
    const open = list('openWork')
    const waiting = list('waiting')
    if (sections.length && sections.every((s) => STANDING.has(s.key))) {
      const last = (await deps.db.query(`select payload from core.notifications where recipient_id = $1 and workspace_id = $2 and kind = $3 and payload ? 'open' order by created_at desc limit 1`, [to.userId, workspaceId, PULSE_DIGEST])).rows[0]?.payload as { open?: string[]; waiting?: string[] } | undefined
      if (last && JSON.stringify(last.open ?? []) === JSON.stringify(open) && JSON.stringify(last.waiting ?? []) === JSON.stringify(waiting)) { out.quiet++; return }
    }
    if (!sections.length) { out.quiet++; return }
    if (!base) throw new Error('APP_URL or BETTER_AUTH_URL is needed to build the links in the email.')
    const hold = to.emailOn ? holdReason(deps.env, to.email) : 'emails switched off'
    const topics = sections.find((s) => s.key === 'topics')
    const payload = { week: date, sections: Object.fromEntries(sections.map((s) => [s.key, s.items.length])), topics: topics?.items.filter((i) => i.state === 'Top Priorities').length ?? 0, open, waiting }
    const claimed = (
      await deps.db.query(
        `insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, project_id, payload, status, error) values ($1, $2, $3, $4, null, $5, $6, $7)
         on conflict (recipient_id, dedupe_key) do nothing returning id`,
        [workspaceId, to.userId, PULSE_DIGEST, `pulse-digest:${createHash('sha1').update(`${workspaceId}:${date}`).digest('hex').slice(0, 16)}`, JSON.stringify(payload), !to.emailOn ? 'skipped' : hold ? 'held' : 'pending', hold],
      )
    ).rows[0]
    if (!claimed) return
    if (!to.emailOn) return // kept for the bell only
    if (hold) { out.held++; return }
    await deps.mailer.send({ to: to.email, ...composeWeekly({ name: to.name, sections, base, week: date, unsubscribe: unsubscribeLink(deps.env, base, to.userId, PULSE_DIGEST) }) })
    await deps.db.query(`update core.notifications set status = 'sent', sent_at = now() where id = $1`, [claimed.id])
    out.sent++
  } catch (err) {
    console.error('weekly digest email failed', err instanceof Error ? err.name : 'error', err instanceof Error ? err.message : err)
    out.failed++
  }
}

/**
 * "Send me a sample digest": the weekly email as it would be now, to the person who asked: every section of their My notifications page for the last seven days, summarised.
 * Marked as a sample, not recorded, ignores the person's on/off choice; the recipient limit and placeholder addresses still hold it back.
 */
export async function sendSampleDigest(deps: Deps, ctx: RequestContext): Promise<{ outcome: 'sent' | 'no_topics' | 'not_configured' | 'held' | 'failed'; error?: string }> {
  if (!deps.mailer.live) return { outcome: 'not_configured' }
  const now = deps.now ?? new Date()
  const page = await myNotifications(deps.db, ctx, { now })
  if (!page.sections.length) return { outcome: 'no_topics' }
  if (holdReason(deps.env, ctx.email)) return { outcome: 'held' }
  const base = await baseUrlFor(deps.db, deps.env, ctx.workspaceId)
  if (!base) return { outcome: 'failed', error: 'APP_URL or BETTER_AUTH_URL is needed to build the links in the email.' }
  const week = localParts(now, 'UTC')!.date
  try {
    await deps.mailer.send({ to: ctx.email, ...composeWeekly({ name: ctx.displayName ?? ctx.email.split('@')[0], sections: page.sections, base, week, unsubscribe: unsubscribeLink(deps.env, base, ctx.userId, PULSE_DIGEST), sample: true }) })
    return { outcome: 'sent' }
  } catch (err) {
    console.error('pulse sample digest failed', err instanceof Error ? err.name : 'error')
    return { outcome: 'failed', error: err instanceof Error ? err.message.slice(0, 200) : 'The email service refused it.' }
  }
}

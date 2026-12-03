// The weekly Conversational Intelligence digest, by email, to owners and to leaders an owner has granted Conversational Intelligence to (not to editors or others: for them it would
// be noise). It goes out on Monday between 6am and 6pm where each person is (their saved time zone), once a week, and says how the topics moved since the last digest:
// the Top Priorities now with their movement, topics that are new, topics that left the top, and how many signals were added. Titles and counts only, no quotes. A week in which
// nothing moved sends nothing. The first one only records where things stand.
//
// "Since last time" is a small snapshot kept per Monday in core.pulse_state.digest_state (the last few weeks), taken the first time the job runs for that Monday, so people in
// different time zones are told the same story. A person's choice (Settings) and their stop link are the kind 'pulse.digest'. Held and placeholder rules are the alerts'.
import { createHash } from 'node:crypto'
import type { RequestContext } from './context.js'
import type { Db, Env } from './db.js'
import { holdReason } from './launch-notices.js'
import type { Mailer } from './mailer.js'
import { localParts, PULSE_DIGEST, unsubscribeLink } from './notifications.js'
import { esc, first, plural, recipientsOf, TOP_N, type Recipient } from './pulse-alerts.js'
import { listTopics, type Topic } from './pulse.js'
import { baseUrlFor } from './workspace-urls.js'

export const SEND_HOUR = 6
export const CATCH_UP_HOURS = 12
const KEEP_WEEKS = 4

export type Snapshot = { signals: number; topics: Record<string, { title: string; rank: number; signals: number; top: boolean }> }
type Weeks = Record<string, Snapshot>

/** How the topics stand now, small enough to keep: titles, ranks and counts. */
export function snapshotOf(topics: Topic[]): Snapshot {
  const top = new Set(topics.filter((t) => !t.quiet).slice(0, TOP_N).map((t) => t.id))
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

const arrow = (m: Digest['top'][number]['moved']) => (m === 'new' ? 'new in the top' : m === 0 ? 'no change' : m > 0 ? `up ${m}` : `down ${-m}`)

export function composeDigest(o: { name: string; digest: Digest; base: string; since: string | null; unsubscribe: string | null; sample?: boolean }) {
  const d = o.digest
  const link = (id: string) => `${o.base}/pulse/topics/${id}`
  const subject = `${o.sample ? '[Sample] ' : ''}Signal Flow: your weekly Conversational Intelligence digest`
  const intro = o.since ? `How the topics moved since ${o.since}.` : 'Where the topics stand.'
  const lines = {
    top: d.top.map((t) => ({ id: t.id, text: `${t.rank}. ${t.title}: ${plural(t.signals, 'signal', 'signals')}, ${arrow(t.moved)}` })),
    isNew: d.isNew.map((t) => ({ id: t.id, text: `${t.title}: ${plural(t.signals, 'signal', 'signals')}` })),
    left: d.left.map((t) => ({ id: t.id, text: t.title })),
  }
  const text = [
    `Hi ${first(o.name)},`, '', ...(o.sample ? ['This is a sample digest. It is not the week\'s digest.', ''] : []), intro, '',
    `${plural(d.added, 'new signal', 'new signals')} added.`, '',
    'Top Priorities', ...lines.top.map((l) => `  ${l.text}\n  ${link(l.id)}`),
    ...(lines.isNew.length ? ['', 'New topics', ...lines.isNew.map((l) => `  ${l.text}\n  ${link(l.id)}`)] : []),
    ...(lines.left.length ? ['', 'Left the top', ...lines.left.map((l) => `  ${l.text}`)] : []),
    '', `All topics: ${o.base}/pulse`,
    ...(o.unsubscribe ? ['', `Stop the weekly digest: ${o.unsubscribe}`] : []),
  ].join('\n')
  const item = (l: { id: string; text: string }) => `<li><a href="${esc(link(l.id))}">${esc(l.text)}</a></li>`
  const html = [
    `<p>Hi ${esc(first(o.name))},</p>`, ...(o.sample ? ['<p><strong>This is a sample digest. It is not the week\'s digest.</strong></p>'] : []), `<p>${esc(intro)} ${esc(plural(d.added, 'new signal', 'new signals'))} added.</p>`,
    '<h3>Top Priorities</h3>', `<ol>${lines.top.map(item).join('')}</ol>`,
    ...(lines.isNew.length ? ['<h3>New topics</h3>', `<ul>${lines.isNew.map(item).join('')}</ul>`] : []),
    ...(lines.left.length ? ['<h3>Left the top</h3>', `<ul>${lines.left.map((l) => `<li>${esc(l.text)}</li>`).join('')}</ul>`] : []),
    `<p><a href="${esc(`${o.base}/pulse`)}">All topics</a></p>`,
    ...(o.unsubscribe ? [`<p><small><a href="${esc(o.unsubscribe)}">Stop the weekly digest</a></small></p>`] : []),
  ].join('\n')
  return { subject, text, html }
}

const isMonday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() === 1

export type DigestRun = { workspaces: number; baselined: number; due: number; sent: number; held: number; quiet: number; failed: number }
type Deps = { db: Db; env: Env; mailer: Mailer; now?: Date }

/** Sends the week's digest to everyone it is Monday morning for. Safe to run every hour: a person is sent one a week, and nothing at all in a week where nothing moved. */
export async function runPulseDigest(deps: Deps): Promise<DigestRun> {
  const out: DigestRun = { workspaces: 0, baselined: 0, due: 0, sent: 0, held: 0, quiet: 0, failed: 0 }
  const now = deps.now ?? new Date()
  const on = (await deps.db.query(`select workspace_id from core.workspace_features where feature = 'pulse' and enabled`)).rows as { workspace_id: string }[]
  for (const { workspace_id } of on) {
    out.workspaces++
    try {
      await forWorkspace(deps, now, workspace_id, out)
    } catch (err) {
      console.error('pulse digest failed', err instanceof Error ? err.message : err)
    }
  }
  return out
}

async function forWorkspace(deps: Deps, now: Date, workspaceId: string, out: DigestRun): Promise<void> {
  const people = (await recipientsOf(deps.db, workspaceId, PULSE_DIGEST, true)).filter((p) => {
    if (!p.timeZone || /\.(example|test|invalid)$/i.test(p.email)) return false
    const l = localParts(now, p.timeZone)
    return !!l && isMonday(l.date) && l.hour >= SEND_HOUR && l.hour < SEND_HOUR + CATCH_UP_HOURS
  })
  if (!people.length) return
  const db = deps.db.inWorkspace(workspaceId)
  const topics = (await listTopics(db, { workspaceId } as RequestContext, now)).topics
  const current = snapshotOf(topics)
  const weeks = ((await db.query(`select digest_state from core.pulse_state where workspace_id = $1`, [workspaceId])).rows[0]?.digest_state ?? {}) as Weeks
  const base = await baseUrlFor(deps.db, deps.env, workspaceId)
  const monday = (p: Recipient) => localParts(now, p.timeZone!)!.date
  for (const date of [...new Set(people.map(monday))]) {
    // The snapshot for this Monday is taken the first time anyone is due, so everyone is compared with the same earlier week.
    const earlier = Object.keys(weeks).filter((k) => k < date).sort().pop()
    if (!weeks[date]) {
      weeks[date] = current
      const keep = Object.keys(weeks).sort().slice(-KEEP_WEEKS)
      for (const k of Object.keys(weeks)) if (!keep.includes(k)) delete weeks[k]
      await db.query(`insert into core.pulse_state (workspace_id, digest_state) values ($1, $2) on conflict (workspace_id) do update set digest_state = excluded.digest_state`, [workspaceId, JSON.stringify(weeks)])
    }
    if (!earlier) { out.baselined++; continue }
    const digest = compare(weeks[earlier], current)
    const group = people.filter((p) => monday(p) === date)
    out.due += group.length
    if (!digest) { out.quiet += group.length; continue }
    if (!base) throw new Error('APP_URL or BETTER_AUTH_URL is needed to build the links in the email.')
    for (const to of group) await sendOne(deps, workspaceId, to, date, digest, base, earlier, out)
  }
}

async function sendOne(deps: Deps, workspaceId: string, to: Recipient, date: string, digest: Digest, base: string, since: string, out: DigestRun): Promise<void> {
  const hold = to.emailOn ? holdReason(deps.env, to.email) : 'emails switched off'
  try {
    const claimed = (
      await deps.db.query(
        `insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, project_id, payload, status, error) values ($1, $2, $3, $4, null, $5, $6, $7)
         on conflict (recipient_id, dedupe_key) do nothing returning id`,
        [workspaceId, to.userId, PULSE_DIGEST, `pulse-digest:${createHash('sha1').update(`${workspaceId}:${date}`).digest('hex').slice(0, 16)}`, JSON.stringify({ week: date, topics: digest.top.length, added: digest.added }), !to.emailOn ? 'skipped' : hold ? 'held' : 'pending', hold],
      )
    ).rows[0]
    if (!claimed) return
    if (!to.emailOn) return // kept for the bell only
    if (hold) { out.held++; return }
    await deps.mailer.send({ to: to.email, ...composeDigest({ name: to.name, digest, base, since: sinceText(since), unsubscribe: unsubscribeLink(deps.env, base, to.userId, PULSE_DIGEST) }) })
    await deps.db.query(`update core.notifications set status = 'sent', sent_at = now() where id = $1`, [claimed.id])
    out.sent++
  } catch (err) {
    console.error('pulse digest email failed', err instanceof Error ? err.name : 'error', err instanceof Error ? err.message : err)
    out.failed++
  }
}

const sinceText = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/**
 * "Send me a sample digest": the digest as it stands now, to the person who asked. It compares with the last Monday's snapshot when there is one, and otherwise lists where
 * the topics stand with no movement. Marked as a sample, not recorded, ignores the person's on/off choice; the recipient limit and placeholder addresses still hold it back.
 */
export async function sendSampleDigest(deps: Deps, who: { workspaceId: string; userId: string; email: string; name: string }): Promise<{ outcome: 'sent' | 'no_topics' | 'not_configured' | 'held' | 'failed'; error?: string }> {
  if (!deps.mailer.live) return { outcome: 'not_configured' }
  const now = deps.now ?? new Date()
  const db = deps.db.inWorkspace(who.workspaceId)
  const topics = (await listTopics(db, { workspaceId: who.workspaceId } as RequestContext, now)).topics
  if (!topics.some((t) => !t.quiet)) return { outcome: 'no_topics' }
  if (holdReason(deps.env, who.email)) return { outcome: 'held' }
  const base = await baseUrlFor(deps.db, deps.env, who.workspaceId)
  if (!base) return { outcome: 'failed', error: 'APP_URL or BETTER_AUTH_URL is needed to build the links in the email.' }
  const current = snapshotOf(topics)
  const weeks = ((await db.query(`select digest_state from core.pulse_state where workspace_id = $1`, [who.workspaceId])).rows[0]?.digest_state ?? {}) as Weeks
  const earlier = Object.keys(weeks).sort().pop()
  const digest: Digest = (earlier && compare(weeks[earlier], current)) || { top: [], isNew: [], left: [], added: 0 }
  // With nothing to compare, the top list still shows (all "no change") so the sample has something to read.
  if (!digest.top.length) digest.top = Object.entries(current.topics).filter(([, t]) => t.top).sort((a, b) => a[1].rank - b[1].rank).map(([id, t]) => ({ id, title: t.title, rank: t.rank, signals: t.signals, moved: 0 as const }))
  try {
    await deps.mailer.send({ to: who.email, ...composeDigest({ name: who.name, digest, base, since: earlier ? sinceText(earlier) : null, unsubscribe: unsubscribeLink(deps.env, base, who.userId, PULSE_DIGEST), sample: true }) })
    return { outcome: 'sent' }
  } catch (err) {
    console.error('pulse sample digest failed', err instanceof Error ? err.name : 'error')
    return { outcome: 'failed', error: err instanceof Error ? err.message.slice(0, 200) : 'The email service refused it.' }
  }
}

// Pulse alerts, by email. EVENT-DRIVEN: a message goes out when a topic ENTERS one of these states, not while it stays there.
//
//   top           the topic is among the Top Priorities (the page's list: the first TOP_N of the one ranked list)
//   rising        more signals in the last two weeks than in the two before, with at least RISING_MIN signals in all
//   arr           the ARR of the accounts behind the topic reaches PULSE_ALERT_ARR (default 250,000); only where Salesforce accounts have been copied
//   unresearched  the topic is in the Top Priorities and nothing in Signal Flow covers it (no project started from it, no platform theme)
//
// What an email says: topic titles and counts, and a link to the topic's page. No quotes, no signal text, no priority score, no channel names. Recipients: workspace
// owners and the leaders an owner has granted Pulse to (people who can only look). External members never get one. A person can switch them off with
// the link in the email (core.notification_preferences, kind 'pulse.alert').
//
// Topic identity is the topic's row id, which the daily regrouping keeps whenever the same group comes back, so a regroup does not read as a new topic. The first check of a
// workspace only records where things stand (core.pulse_state.alert_state) and sends nothing. A topic that leaves a state and comes back within ALERT_COOLDOWN_DAYS does not repeat the alert.
// Messages follow the launch messages' rules: kept in core.notifications with a dedupe key, held (not sent) while REMINDERS_ONLY_FOR excludes the recipient or for a placeholder address,
// and a failure is logged and never fails the hourly job.
import { createHash } from 'node:crypto'
import type { Db, Env } from './db.js'
import type { Mailer } from './mailer.js'
import { holdReason } from './launch-notices.js'
import { PULSE_ALERT, unsubscribeLink } from './notifications.js'
import { competing, listTopics, pulseEnabled, topPriorities, type Topic } from './pulse.js'
import { baseUrlFor } from './workspace-urls.js'
import type { RequestContext } from './context.js'

export type Condition = 'top' | 'rising' | 'arr' | 'unresearched'
export { TOP_N } from './pulse.js'
export const RISING_MIN = 3
export const DEFAULT_ARR = 250_000
export const ALERT_COOLDOWN_DAYS = 14

export const arrThreshold = (env: Env): number => {
  const n = Number(env.PULSE_ALERT_ARR)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_ARR
}

/** Which states each topic is in now. The Top Priorities list is built the way the page builds it, so an alert never names a topic the page does not show there. */
export function conditionsNow(topics: Topic[], arrAtLeast: number): Map<string, Condition[]> {
  const top = new Set(topPriorities(topics).map((t) => t.id))
  const out = new Map<string, Condition[]>()
  for (const t of topics) {
    const c: Condition[] = []
    // A topic a launch addressed is quiet while that is being watched, improving or resolved; once customers say it is not fixed (no change, or worse) it alerts like any other.
    // A quiet or resolved topic that fills a gap in Top Priorities raises nothing either.
    const settled = t.addressed && !['still_raised', 'worse'].includes(t.addressed.status)
    if (settled || !competing(t)) { out.set(t.id, c); continue }
    if (top.has(t.id)) c.push('top')
    if (t.trend === 'rising' && t.signals >= RISING_MIN) c.push('rising')
    if (t.arr !== null && t.arr >= arrAtLeast) c.push('arr')
    if (top.has(t.id) && t.projects.length === 0 && t.researched.length === 0) c.push('unresearched')
    out.set(t.id, c)
  }
  return out
}

export type Alert = { key: string; topicId: string; title: string; condition: Condition; rank: number; signals: number; accounts: number; arr: number | null }

export const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
/** One line: the title, what changed, and the counts. Never a quote. */
export function alertLine(a: Alert): string {
  const counts = `${plural(a.signals, 'signal', 'signals')} from ${plural(a.accounts, 'account', 'accounts')}`
  switch (a.condition) {
    case 'top': return `${a.title}: now number ${a.rank} in Top Priorities (${counts})`
    case 'rising': return `${a.title}: rising fast (${counts})`
    case 'arr': return `${a.title}: ${money(a.arr ?? 0)} ARR at stake (${counts})`
    case 'unresearched': return `${a.title}: number ${a.rank} in Top Priorities with no research yet (${counts})`
  }
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const first = (name: string) => name.split(' ')[0] || 'there'

export function composeAlerts(o: { name: string; alerts: Alert[]; base: string; unsubscribe: string | null }) {
  const n = o.alerts.length
  const subject = `Signal Flow: ${plural(n, 'alert', 'alerts')} in Pulse`
  const link = (a: Alert) => `${o.base}/pulse/topics/${a.topicId}`
  const text = [
    `Hi ${first(o.name)},`, '', 'Something changed in Pulse:', '',
    ...o.alerts.map((a) => `- ${alertLine(a)}\n  ${link(a)}`), '',
    `All topics: ${o.base}/pulse`,
    ...(o.unsubscribe ? ['', `Stop these alerts: ${o.unsubscribe}`] : []),
  ].join('\n')
  const html = [
    `<p>Hi ${esc(first(o.name))},</p>`, '<p>Something changed in Pulse:</p>',
    `<ul>${o.alerts.map((a) => `<li><a href="${esc(link(a))}">${esc(alertLine(a))}</a></li>`).join('')}</ul>`,
    `<p><a href="${esc(`${o.base}/pulse`)}">All topics</a></p>`,
    ...(o.unsubscribe ? [`<p><small><a href="${esc(o.unsubscribe)}">Stop these alerts</a></small></p>`] : []),
  ].join('\n')
  return { subject, text, html }
}

export type Recipient = { userId: string; email: string; name: string; timeZone: string | null; emailOn: boolean }

/** Owners, and members an owner granted Pulse to; never external members, never anyone who switched the alerts off. */
/** With `includeOptedOut`, people who switched the emails off are listed too (emailOn false), so the bell can still show them the news. */
export async function recipientsOf(db: Db, workspaceId: string, kind: string = PULSE_ALERT, includeOptedOut = false): Promise<Recipient[]> {
  const rows = (
    await db.query(
      `select u.id, u.email, coalesce(u.display_name, split_part(u.email, '@', 1)) as name, u.time_zone, coalesce(np.enabled, true) as email_on
         from core.memberships m join core.users u on u.id = m.user_id
         left join core.notification_preferences np on np.user_id = u.id and np.kind = $2 and np.channel = 'email'
        where m.workspace_id = $1 and m.is_external = false and ($3 or coalesce(np.enabled, true))
          and (m.role = 'owner' or exists (select 1 from core.pulse_viewers v where v.workspace_id = $1 and v.user_id = u.id))
        order by u.email`,
      [workspaceId, kind, includeOptedOut],
    )
  ).rows as { id: string; email: string; name: string; time_zone: string | null; email_on: boolean }[]
  return rows.map((r) => ({ userId: r.id, email: r.email, name: r.name, timeZone: r.time_zone, emailOn: !!r.email_on }))
}

export type AlertResult = { workspaces: number; baselined: number; alerts: number; sent: number; held: number; failed: number }
type Deps = { db: Db; env: Env; mailer: Mailer; now?: Date }

/** Checks every workspace that has Pulse on and sends what is new. Safe to run every hour. */
export async function runPulseAlerts(deps: Deps): Promise<AlertResult> {
  const result: AlertResult = { workspaces: 0, baselined: 0, alerts: 0, sent: 0, held: 0, failed: 0 }
  const on = (await deps.db.query(`select workspace_id from core.workspace_features where feature = 'pulse' and enabled`)).rows as { workspace_id: string }[]
  for (const { workspace_id } of on) {
    result.workspaces++
    try {
      await checkWorkspace(deps, workspace_id, result)
    } catch (err) {
      console.error('pulse alerts failed', err instanceof Error ? err.message : err)
    }
  }
  return result
}

async function checkWorkspace(deps: Deps, workspaceId: string, result: AlertResult): Promise<void> {
  const now = deps.now ?? new Date()
  const db = deps.db.inWorkspace(workspaceId)
  const topics = (await listTopics(db, { workspaceId } as RequestContext, now)).topics
  const current = conditionsNow(topics, arrThreshold(deps.env))
  const stored = (await db.query(`select alert_state from core.pulse_state where workspace_id = $1`, [workspaceId])).rows[0]?.alert_state as Record<string, Condition[]> | null | undefined
  const snapshot = Object.fromEntries([...current].map(([id, c]) => [id, c]))
  const save = () => db.query(`insert into core.pulse_state (workspace_id, alert_state) values ($1, $2) on conflict (workspace_id) do update set alert_state = excluded.alert_state`, [workspaceId, JSON.stringify(snapshot)])
  // The first check only learns where things stand: otherwise turning alerts on would announce every topic that already exists.
  if (!stored) {
    await save()
    result.baselined++
    return
  }
  const window = Math.floor(now.getTime() / 86_400_000 / ALERT_COOLDOWN_DAYS)
  const fresh: Alert[] = []
  for (const t of topics) {
    const before = new Set(stored[t.id] ?? [])
    for (const condition of current.get(t.id) ?? []) {
      if (before.has(condition)) continue
      fresh.push({ key: `${t.id}:${condition}:${window}`, topicId: t.id, title: t.title, condition, rank: t.rank, signals: t.signals, accounts: t.reach, arr: t.arr })
    }
  }
  // A topic that left a state and came back inside the cooldown has been said already.
  const said = new Set(
    ((await db.query(`select payload from core.notifications where workspace_id = $1 and kind = $2 and created_at > $3`, [workspaceId, PULSE_ALERT, new Date(now.getTime() - ALERT_COOLDOWN_DAYS * 86_400_000).toISOString()])).rows as { payload: { items?: { topicId: string; condition: string }[] } }[])
      .flatMap((r) => (r.payload.items ?? []).map((i) => `${i.topicId}:${i.condition}`)),
  )
  const alerts = fresh.filter((a) => !said.has(`${a.topicId}:${a.condition}`))
  result.alerts += alerts.length
  if (alerts.length) await send(deps, workspaceId, alerts, result)
  await save()
}

async function send(deps: Deps, workspaceId: string, alerts: Alert[], result: AlertResult): Promise<void> {
  const base = await baseUrlFor(deps.db, deps.env, workspaceId)
  const dedupe = `pulse-alert:${createHash('sha1').update(alerts.map((a) => a.key).sort().join('|')).digest('hex').slice(0, 20)}`
  const payload = JSON.stringify({ items: alerts.map((a) => ({ topicId: a.topicId, condition: a.condition, line: alertLine(a) })) })
  for (const to of await recipientsOf(deps.db, workspaceId, PULSE_ALERT, true)) {
    const hold = to.emailOn ? holdReason(deps.env, to.email) : 'emails switched off'
    try {
      const claimed = (
        await deps.db.query(
          `insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, project_id, payload, status, error) values ($1, $2, $3, $4, null, $5, $6, $7)
           on conflict (recipient_id, dedupe_key) do nothing returning id`,
          [workspaceId, to.userId, PULSE_ALERT, dedupe, payload, !to.emailOn ? 'skipped' : hold ? 'held' : 'pending', hold],
        )
      ).rows[0]
      if (!claimed) continue
      if (!to.emailOn) continue // kept for the bell only
      if (hold) { result.held++; continue }
      if (!base) throw new Error('APP_URL or BETTER_AUTH_URL is needed to build the links in the email.')
      await deps.mailer.send({ to: to.email, ...composeAlerts({ name: to.name, alerts, base, unsubscribe: unsubscribeLink(deps.env, base, to.userId, PULSE_ALERT) }) })
      await deps.db.query(`update core.notifications set status = 'sent', sent_at = now() where id = $1`, [claimed.id])
      result.sent++
    } catch (err) {
      console.error('pulse alert email failed', err instanceof Error ? err.name : 'error', err instanceof Error ? err.message : err)
      result.failed++
    }
  }
}

/** Whether this person is among those the alerts go to: an owner, or a member an owner granted Pulse to, while it is on and they are not external. */
export async function receivesAlerts(db: Db, who: { workspaceId: string; userId: string; role: string; external: boolean }): Promise<boolean> {
  if (who.external || !(await pulseEnabled(db, who.workspaceId))) return false
  if (who.role === 'owner') return true
  return !!(await db.query(`select 1 from core.pulse_viewers where workspace_id = $1 and user_id = $2`, [who.workspaceId, who.userId])).rows[0]
}

export type TestOutcome = 'sent' | 'no_topics' | 'not_configured' | 'held' | 'failed'
/**
 * "Send me a test alert": one sample alert, built from the topic that now ranks first, to the person who asked. For checking the email and for demos. It is marked as a test, is not
 * recorded as an alert, ignores the person's on/off choice (they asked), and still respects the recipient limit and placeholder addresses.
 */
export async function sendTestAlert(deps: Deps, who: { workspaceId: string; userId: string; email: string; name: string }): Promise<{ outcome: TestOutcome; error?: string }> {
  if (!deps.mailer.live) return { outcome: 'not_configured' }
  const topics = (await listTopics(deps.db.inWorkspace(who.workspaceId), { workspaceId: who.workspaceId } as RequestContext, deps.now ?? new Date())).topics
  const t = topics.find(competing) ?? topics[0]
  if (!t) return { outcome: 'no_topics' }
  if (holdReason(deps.env, who.email)) return { outcome: 'held' }
  const base = await baseUrlFor(deps.db, deps.env, who.workspaceId)
  if (!base) return { outcome: 'failed', error: 'APP_URL or BETTER_AUTH_URL is needed to build the links in the email.' }
  const alert: Alert = { key: 'test', topicId: t.id, title: t.title, condition: 'top', rank: t.rank, signals: t.signals, accounts: t.reach, arr: t.arr }
  const m = composeAlerts({ name: who.name, alerts: [alert], base, unsubscribe: unsubscribeLink(deps.env, base, who.userId, PULSE_ALERT) })
  try {
    await deps.mailer.send({ to: who.email, ...m, subject: `[Test] ${m.subject}`, text: `This is a test alert. Nothing has changed.\n\n${m.text}`, html: `<p><strong>This is a test alert. Nothing has changed.</strong></p>\n${m.html}` })
    return { outcome: 'sent' }
  } catch (err) {
    console.error('pulse test alert failed', err instanceof Error ? err.name : 'error')
    return { outcome: 'failed', error: err instanceof Error ? err.message.slice(0, 200) : 'The email service refused it.' }
  }
}

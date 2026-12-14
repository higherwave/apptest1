// Messages of the shared approvals service (slice A3b), for every kind of item that does not send its own (Launch does). What is due comes from
// approvalMessagesDue in server/approvals.ts, worked out from where a request stands, so sending is safe to repeat: the app calls sendApprovalMessages
// right after an action, and the hourly job (runApprovalMessages) catches anything reached since and retries held or failed emails. Every message is
// stored first (core.notifications, which the bell lists), once per recipient and key, then emailed with the same rules as Launch's: held, never dropped,
// for the temporary recipient limit and placeholder addresses; titles and names only; a failed email never fails the action behind it.
// A person who has linked their Slack account (core.slack_links) also gets the message as a direct message from the app, when their workspace has a
// Slack connection: sent once, right after the email (never for a held one), with the same title and a button into the app. Slack only points to the app.
import type { Db, Env } from './db.js'
import type { Mailer } from './mailer.js'
import { baseUrlFor } from './workspace-urls.js'
import { holdReason } from './launch-notices.js'
import { WEEKLY_KINDS } from './notifications.js'
import { approvalMessagesDue, kindsWithMessages, type DueMessage } from './approvals.js'
import { linkCard } from './launch-slack.js'
import { slackText, type SlackClient } from './slack.js'

/** `slackFor` gives a workspace's Slack connection (left out, nothing goes to Slack). */
export type MessageDeps = { db: Db; env: Env; mailer: Mailer; slackFor?: (workspaceId: string) => Promise<SlackClient | undefined> }
export type MessageResult = { sent: number; held: number; failed: number }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const first = (name: string) => name.split(' ')[0] || 'there'

/** The words of one message. Pure, so the tests can read every kind. */
export function approvalMessageText(m: Pick<DueMessage, 'kind' | 'payload'>): { subject: string; lines: string[]; linkText: string } {
  const p = m.payload
  const item = `${p.subjectLabel} "${p.title}"`
  switch (m.kind) {
    case 'approval.requested':
      return p.reopened
        ? { subject: `Signal Flow: ${item} changed, please answer again`, lines: [`${item} has a new version since your answer.`, `${p.stageName}: your answer is needed again.`], linkText: 'Open it' }
        : { subject: `Signal Flow: ${item} needs your answer`, lines: [`${p.stageName}: your answer is needed.`], linkText: 'Open it' }
    case 'approval.changes_requested':
      return { subject: `Signal Flow: changes requested on ${item}`, lines: [`${p.by ?? 'Someone'} asked for changes at ${p.stageName}.`], linkText: 'See what they asked' }
    case 'approval.decided':
      return p.outcome === 'approved'
        ? { subject: `Signal Flow: ${item} was approved`, lines: [`${item} was approved.`], linkText: 'Open it' }
        : { subject: `Signal Flow: ${item} was not approved`, lines: [`${item} was not approved.`], linkText: 'See why' }
  }
}

/** Sends every message one request calls for that has not gone out yet. Never throws: a failure is logged and counted. */
export async function sendApprovalMessages(deps: MessageDeps, workspaceId: string, requestId: string, result: MessageResult = { sent: 0, held: 0, failed: 0 }): Promise<MessageResult> {
  let due: DueMessage[]
  try {
    due = await approvalMessagesDue(deps.db, workspaceId, requestId)
  } catch (err) {
    console.error('approval messages failed', err instanceof Error ? err.name : 'error', err instanceof Error ? err.message : err)
    result.failed++
    return result
  }
  for (const m of due) {
    const outcome = await deliverOne(deps, workspaceId, m)
    if (outcome === 'sent' || outcome === 'held' || outcome === 'failed') result[outcome]++
  }
  return result
}

async function deliverOne(deps: MessageDeps, workspaceId: string, m: DueMessage): Promise<'sent' | 'held' | 'failed' | 'duplicate' | 'gone' | 'digest'> {
  const { db, env, mailer } = deps
  // Only someone still in the workspace is told.
  const to = (await db.query(`select u.email, u.display_name from core.users u join core.memberships m on m.user_id = u.id and m.workspace_id = $1 where u.id = $2`, [workspaceId, m.to])).rows[0]
  if (!to) return 'gone'
  // A decision on a design system version is awareness: kept for the Monday email and the bell, not emailed or sent to Slack on its own (notifications slice 2).
  const weekly = WEEKLY_KINDS.has(m.kind)
  const hold = weekly ? null : holdReason(env, to.email)
  let claimed: { id: string } | undefined
  try {
    claimed = (
      await db.query(
        `insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, project_id, payload, status, error) values ($1, $2, $3, $4, null, $5, $6, $7)
         on conflict (recipient_id, dedupe_key) do update set status = excluded.status, error = excluded.error, payload = excluded.payload
           where core.notifications.status in ('failed', 'held')
         returning id`,
        [workspaceId, m.to, m.kind, m.key, JSON.stringify(m.payload), weekly ? 'digest' : hold ? 'held' : 'pending', hold],
      )
    ).rows[0] as { id: string } | undefined
    if (!claimed) return 'duplicate'
    if (weekly) return 'digest'
    if (hold) return 'held'
    const base = await baseUrlFor(db, env, workspaceId)
    if (!base) throw new Error('APP_URL or BETTER_AUTH_URL is needed to build the links in the email.')
    const t = approvalMessageText(m)
    const link = `${base}${m.payload.path ?? '/'}`
    const text = [`Hi ${first(to.display_name)},`, '', ...t.lines, '', `${t.linkText}: ${link}`].join('\n')
    const html = [`<p>Hi ${esc(first(to.display_name))},</p>`, ...t.lines.map((l) => `<p>${esc(l)}</p>`), `<p><a href="${esc(link)}">${esc(t.linkText)}</a></p>`].join('\n')
    await mailer.send({ to: to.email, subject: t.subject, text, html })
    await db.query(`update core.notifications set status = 'sent', sent_at = now() where id = $1`, [claimed.id])
    await directMessage(deps, workspaceId, m, t, link)
    return 'sent'
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('approval email failed', err instanceof Error ? err.name : 'error', message)
    if (claimed) await db.query(`update core.notifications set status = 'failed', error = $2 where id = $1`, [claimed.id, message.slice(0, 500)]).catch(() => undefined)
    return 'failed'
  }
}

/** The same message in Slack, for a person who linked their account. Never throws: Slack is a convenience, the email and the bell are the record. */
async function directMessage(deps: MessageDeps, workspaceId: string, m: DueMessage, t: { subject: string; lines: string[]; linkText: string }, link: string): Promise<void> {
  try {
    if (!deps.slackFor) return
    const linked = (await deps.db.query(`select slack_user_id from core.slack_links where user_id = $1 and workspace_id = $2`, [m.to, workspaceId])).rows[0]
    if (!linked) return
    const slack = await deps.slackFor(workspaceId)
    if (!slack?.live) return
    const card = linkCard({ title: slackText(t.subject.replace(/^Signal Flow: /, '')), line: slackText(t.lines.join(' ')), url: link, button: t.linkText })
    await slack.post(linked.slack_user_id as string, card.text, undefined, card.blocks)
  } catch (err) {
    console.error('approval slack message failed', err instanceof Error ? err.name : 'error', err instanceof Error ? err.message : err)
  }
}

/** How long after closing a request is still looked at by the hourly job (to retry the message saying how it ended). */
export const CLOSED_LOOKBACK_DAYS = 7

/** The hourly job: every open (or recently closed) request of every workspace, for the kinds of item the service sends messages for. */
export async function runApprovalMessages(deps: MessageDeps): Promise<MessageResult & { requests: number }> {
  const result = { sent: 0, held: 0, failed: 0, requests: 0 }
  const kinds = kindsWithMessages()
  if (!kinds.length) return result
  const rows = (
    await deps.db.query(
      `select workspace_id, id from core.approval_requests
        where subject_type = any($1::text[]) and (status = 'open' or closed_at > now() - make_interval(days => $2))
        order by workspace_id, created_at`,
      [kinds, CLOSED_LOOKBACK_DAYS],
    )
  ).rows as { workspace_id: string; id: string }[]
  for (const r of rows) {
    result.requests++
    await sendApprovalMessages({ ...deps, db: deps.db.inWorkspace(r.workspace_id) }, r.workspace_id, r.id, result)
  }
  return result
}


// Harmonic Current work, slice 5: a design's conversation in Slack (David's decisions, 2026-12-16).
//
//   Channel   any channel, set on the design (forward-looking designs have no release or launch yet). A private channel works once the app is
//             invited to it. No channel, or no Slack connection: nothing is posted and the updates show in the app only.
//   Posts     one card per published version (name, version, check score, who published it, the note, a button to the design page); its thread
//             is where people comment on that version, and the version page links to it. A re-check edits the card in place (no new post, no
//             new notification). Moving a design to review is one reply in its latest version's thread. Setting a channel posts the latest version.
//   Rules     as Launch's: each post once (its dedupe key in core.work_slack_posts), a failed post never fails the action, user text goes
//             through slackText, nothing is read back from Slack, and no preview link (a token) is ever posted: the button opens the app,
//             where the person's own access applies.
import { baseUrlFor } from './workspace-urls.js'
import type { Db, Env, Queryable } from './db.js'
import { slackProblem, slackText, SlackError, type SlackBlocks, type SlackClient } from './slack.js'

export type WorkSlackDeps = { db: Db; env: Env; slack?: SlackClient | null }

const failure = (err: unknown) => (err instanceof SlackError ? slackProblem(err.code) : err instanceof Error ? err.message : String(err))
// Slack's answers that mean the card we kept is gone (deleted, or too old to change): a new one is posted in its place.
const GONE = new Set(['message_not_found', 'cant_update_message', 'edit_window_closed', 'channel_not_found', 'is_archived'])

type VersionFacts = {
  designId: string; name: string; channel: string | null; number: number; note: string | null; by: string | null
  score: number | null; errors: number | null; warnings: number | null; checked: boolean
}

async function versionFacts(db: Queryable, workspaceId: string, versionId: string): Promise<VersionFacts | null> {
  const r = (
    await db.query(
      `select d.id as design_id, d.name, d.slack_channel, v.number, v.note, coalesce(u.display_name, 'Someone') as by_name, v.check_score, v.check_errors, v.check_warnings, v.checked_at
         from core.work_versions v join core.work_designs d on d.id = v.design_id left join core.users u on u.id = v.uploaded_by
        where v.workspace_id = $1 and v.id = $2`,
      [workspaceId, versionId],
    )
  ).rows[0]
  return r
    ? { designId: r.design_id, name: r.name, channel: r.slack_channel ?? null, number: r.number, note: r.note ?? null, by: r.by_name, score: r.check_score ?? null, errors: r.check_errors ?? null, warnings: r.check_warnings ?? null, checked: !!r.checked_at }
    : null
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The check in words, as the card shows it. Pure, for the tests. */
export function checkWords(f: Pick<VersionFacts, 'checked' | 'score' | 'errors' | 'warnings'>): string {
  if (!f.checked || f.score === null) return 'Not checked yet'
  const issues = [f.errors ? count(f.errors, 'error', 'errors') : null, f.warnings ? count(f.warnings, 'warning', 'warnings') : null].filter(Boolean)
  return `Check score ${f.score}${issues.length ? `, ${issues.join(' and ')}` : ', no errors'}`
}

/** The card for one version. Pure, for the tests. The plain text is what notifications and screen readers show. */
export function versionCard(f: VersionFacts, url: string): { text: string; blocks: SlackBlocks } {
  const title = `${slackText(f.name)}, version ${f.number}`
  const line = `${checkWords(f)} · published by ${slackText(f.by ?? 'someone')}`
  const note = f.note ? `\n> ${slackText(f.note).replace(/\n+/g, ' ')}` : ''
  return {
    text: `:art: ${title}: ${line} <${url}|Open in Harmonic>`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `:art: *${title}*\n${line}${note}` } },
      { type: 'actions', block_id: 'open', elements: [{ type: 'button', action_id: 'open', style: 'primary', text: { type: 'plain_text', text: 'Open in Harmonic' }, url }] },
      { type: 'context', elements: [{ type: 'mrkdwn', text: 'Comment on this version in this thread.' }] },
    ],
  }
}

/** Reserves a post so it goes once; null when it already went (or is going now). A failed one, or one stuck for five minutes, may be tried again. */
async function claim(db: Queryable, workspaceId: string, designId: string, versionId: string, kind: 'version' | 'review' | 'final' | 'approval', key: string): Promise<string | null> {
  const row = (
    await db.query(
      `insert into core.work_slack_posts (workspace_id, design_id, version_id, kind, dedupe_key) values ($1, $2, $3, $4, $5)
       on conflict (design_id, dedupe_key) do update set status = 'pending', error = null, ts = null, channel_id = null, permalink = null, created_at = now()
         where core.work_slack_posts.status = 'failed' or (core.work_slack_posts.status = 'pending' and core.work_slack_posts.created_at < now() - interval '5 minutes')
       returning id`,
      [workspaceId, designId, versionId, kind, key],
    )
  ).rows[0]
  return row ? (row.id as string) : null
}

const fail = (db: Queryable, id: string, err: unknown) => db.query(`update core.work_slack_posts set status = 'failed', error = $2 where id = $1`, [id, failure(err).slice(0, 500)])

/**
 * Posts a version's card in its design's channel, or edits the card already there (a re-check). 'off' when there is no channel or no Slack.
 * Never throws: a failed post is recorded and the action behind it goes on.
 */
export async function postVersion(deps: WorkSlackDeps, workspaceId: string, versionId: string): Promise<'posted' | 'updated' | 'off' | 'failed'> {
  const { db, env, slack } = deps
  try {
    if (!slack?.live) return 'off'
    const f = await versionFacts(db, workspaceId, versionId)
    if (!f) return 'off'
    const key = `version:${versionId}`
    const base = await baseUrlFor(db, env, workspaceId)
    const card = versionCard(f, `${base}/timbre/work/${f.designId}?v=${f.number}`)
    const row = (await db.query(`select id, status, channel_id, ts from core.work_slack_posts where design_id = $1 and dedupe_key = $2`, [f.designId, key])).rows[0]
    let id: string | null
    if (row?.status === 'sent' && row.ts && row.channel_id) {
      try {
        await slack.updateMessage(row.channel_id, row.ts, card.text, card.blocks)
        return 'updated'
      } catch (err) {
        if (!(err instanceof SlackError && GONE.has(err.code))) {
          console.error('work slack update failed', failure(err))
          return 'failed'
        }
      }
      await db.query(`update core.work_slack_posts set status = 'pending', error = null, ts = null, channel_id = null, permalink = null, created_at = now() where id = $1`, [row.id])
      id = row.id as string
    } else {
      if (!f.channel) return 'off'
      id = await claim(db, workspaceId, f.designId, versionId, 'version', key)
    }
    if (!id) return 'off'
    if (!f.channel) {
      await db.query(`delete from core.work_slack_posts where id = $1`, [id])
      return 'off'
    }
    try {
      const channel = await slack.findChannel(f.channel)
      const posted = await slack.post(channel, card.text, undefined, card.blocks)
      const url = await slack.permalink(posted.channel, posted.ts).catch(() => null)
      await db.query(`update core.work_slack_posts set status = 'sent', channel_id = $2, ts = $3, permalink = $4 where id = $1`, [id, posted.channel, posted.ts, url])
      return 'posted'
    } catch (err) {
      console.error('work slack post failed', err instanceof Error ? err.name : 'error', failure(err))
      await fail(db, id, err)
      return 'failed'
    }
  } catch (err) {
    console.error('work slack failed', failure(err))
    return 'failed'
  }
}

/** The design went to review: one reply in its latest version's thread (the card is posted first if it is not there yet), once per version. Never throws. */
export async function postReview(deps: WorkSlackDeps, workspaceId: string, designId: string, by: string | null): Promise<boolean> {
  const { db, slack } = deps
  try {
    if (!slack?.live) return false
    // A design whose channel was taken away posts nothing more, not even in an older card's thread.
    const latest = (
      await db.query(
        `select v.id, v.number from core.work_versions v join core.work_designs d on d.id = v.design_id
          where v.workspace_id = $1 and v.design_id = $2 and d.slack_channel is not null order by v.number desc limit 1`,
        [workspaceId, designId],
      )
    ).rows[0]
    if (!latest) return false
    await postVersion(deps, workspaceId, latest.id)
    const card = (await db.query(`select channel_id, ts from core.work_slack_posts where design_id = $1 and dedupe_key = $2 and status = 'sent'`, [designId, `version:${latest.id}`])).rows[0]
    if (!card?.ts || !card.channel_id) return false
    const id = await claim(db, workspaceId, designId, latest.id, 'review', `review:${latest.id}`)
    if (!id) return false
    try {
      const posted = await slack.post(card.channel_id, `:eyes: Version ${latest.number} is in review${by ? `, sent by ${slackText(by)}` : ''}. Comments here, please.`, card.ts)
      await db.query(`update core.work_slack_posts set status = 'sent', channel_id = $2, ts = $3 where id = $1`, [id, posted.channel, posted.ts])
      return true
    } catch (err) {
      console.error('work slack reply failed', err instanceof Error ? err.name : 'error', failure(err))
      await fail(db, id, err)
      return false
    }
  } catch (err) {
    console.error('work slack failed', failure(err))
    return false
  }
}

/**
 * A version was flagged final (slice 6): one reply in that version's thread (its card is posted first if it is not there yet), once per version.
 * Nothing when the design has no channel. Never throws.
 */
export async function postFinal(deps: WorkSlackDeps, workspaceId: string, versionId: string, by: string | null): Promise<boolean> {
  return replyInThread(deps, workspaceId, versionId, 'final', `final:${versionId}`, (n) => `:white_check_mark: Version ${n} was marked final${by ? ` by ${slackText(by)}` : ''}.`)
}

/**
 * Slice 7: one reply in the version's thread about an approval (asked for, or decided), once per key. Says only what happened and who did it; a reason
 * given with an answer stays in the app.
 */
export async function postApproval(deps: WorkSlackDeps, workspaceId: string, versionId: string, key: string, say: (number: number) => string): Promise<boolean> {
  return replyInThread(deps, workspaceId, versionId, 'approval', key, say)
}

/** A reply in a version's thread (the version's card is posted first if it is missing), once per key. Never throws. */
async function replyInThread(deps: WorkSlackDeps, workspaceId: string, versionId: string, kind: 'final' | 'approval', key: string, say: (number: number) => string): Promise<boolean> {
  const { db, slack } = deps
  try {
    if (!slack?.live) return false
    const v = (
      await db.query(
        `select v.design_id, v.number from core.work_versions v join core.work_designs d on d.id = v.design_id where v.workspace_id = $1 and v.id = $2 and d.slack_channel is not null`,
        [workspaceId, versionId],
      )
    ).rows[0]
    if (!v) return false
    await postVersion(deps, workspaceId, versionId)
    const card = (await db.query(`select channel_id, ts from core.work_slack_posts where design_id = $1 and dedupe_key = $2 and status = 'sent'`, [v.design_id, `version:${versionId}`])).rows[0]
    if (!card?.ts || !card.channel_id) return false
    const id = await claim(db, workspaceId, v.design_id, versionId, kind, key)
    if (!id) return false
    try {
      const posted = await slack.post(card.channel_id, say(v.number), card.ts)
      await db.query(`update core.work_slack_posts set status = 'sent', channel_id = $2, ts = $3 where id = $1`, [id, posted.channel, posted.ts])
      return true
    } catch (err) {
      console.error('work slack reply failed', err instanceof Error ? err.name : 'error', failure(err))
      await fail(db, id, err)
      return false
    }
  } catch (err) {
    console.error('work slack failed', failure(err))
    return false
  }
}

/** The latest version of a design, to post when a channel is first set. */
export async function latestVersionId(db: Queryable, workspaceId: string, designId: string): Promise<string | null> {
  return ((await db.query(`select id from core.work_versions where workspace_id = $1 and design_id = $2 order by number desc limit 1`, [workspaceId, designId])).rows[0]?.id as string | undefined) ?? null
}

// ---- Notices: the design's owner hears, in the bell and the weekly email, when someone else changes their design (David, 2026-12-16) ----

export const WORK_VERSION_ADDED = 'work.version_added'
export const WORK_STATUS_CHANGED = 'work.status_changed'

/** Stores an awareness notice for the design's owner (status 'digest': the bell at once, the Monday email later). Not when the owner did it themselves, or has left. */
export async function tellOwner(tx: Queryable, o: { workspaceId: string; actorId: string; actorName: string | null; designId: string; kind: string; key: string; payload: Record<string, unknown> }): Promise<void> {
  const d = (
    await tx.query(
      `select d.owner_id, d.name from core.work_designs d join core.memberships m on m.user_id = d.owner_id and m.workspace_id = d.workspace_id
        where d.workspace_id = $1 and d.id = $2`,
      [o.workspaceId, o.designId],
    )
  ).rows[0]
  if (!d?.owner_id || d.owner_id === o.actorId) return
  await tx.query(
    `insert into core.notifications (workspace_id, recipient_id, kind, dedupe_key, project_id, payload, status) values ($1, $2, $3, $4, null, $5, 'digest') on conflict (recipient_id, dedupe_key) do nothing`,
    [o.workspaceId, d.owner_id, o.kind, o.key, { designId: o.designId, name: d.name, by: o.actorName ?? 'Someone', ...o.payload }],
  )
}

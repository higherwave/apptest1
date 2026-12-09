// Launch on the shared approvals service (slice A2b). Launch is registered as a kind of item that stays open (the latest answers always stand, so a final
// Go can become a No-go) and follows current settings (a step a team turns off leaves its launches in progress at once), as decided with David on
// 2026-12-07. Launch READS the shared tables through the views of migration 0087 (delivery.launch_approval_answers, _reviewers, _steps_off) and, since
// migration 0090, WRITES them directly with the helpers below: approvers and backups (setLaunchReviewers), steps a team turned off (setLaunchStepUsed) and
// answers (recordLaunchAnswer). delivery.launch_requests (0090) keeps the 'launch' workflow and an open request for every launch. Launch's old tables
// (core.reviewer_assignments, core.team_launch_steps, delivery.launch_answers) are no longer used, kept only until a reviewed release drops them.
import { registerApprovalSubject, type ApprovalView } from './approvals.js'
import type { Outcome } from './approval-rules.js'
import type { Queryable } from './db.js'
import { launchBriefKey } from './launches.js'

export const LAUNCH_SUBJECT = 'launch'

registerApprovalSubject({
  type: LAUNCH_SUBJECT,
  label: 'Launch',
  staysOpen: true,
  followsSettings: true,
  // Launch keeps its own emails, bell entries and Slack thread (server/launch-notices.ts, launch-slack.ts); the service sends nothing for it.
  sendsOwnMessages: true,
  // Who approves each step and which steps a team uses are set on Launch's own screen (reviewers.ts, which writes the shared tables): the service refuses changes.
  ownSettings: true,
  // The brief the answers are given on now: worked out on read from the published requirements and the brief notes, never stored.
  currentVersions: async (db, workspaceId, ids) => {
    const out = new Map<string, string>()
    for (const id of ids) {
      const key = await launchBriefKey(db, workspaceId, id)
      if (key) out.set(id, key)
    }
    return out
  },
  path: (request, stageKey) => `/launches/${request.subjectId}?step=${stageKey}`,
})

/**
 * Makes sure the workspace has the 'launch' workflow and an open request for every launch, each following its launch's name and its project's team.
 * Call in the transaction that made, renamed, moved or restored a launch. Returns the workflow's id.
 */
export async function keepLaunchRequests(db: Queryable, workspaceId: string): Promise<string> {
  return (await db.query(`select delivery.launch_requests($1) as id`, [workspaceId])).rows[0].id as string
}

async function stageId(db: Queryable, workspaceId: string, step: string): Promise<string> {
  const wf = await keepLaunchRequests(db, workspaceId)
  const id = (await db.query(`select id from core.approval_workflow_stages where workflow_id = $1 and key = $2`, [wf, step])).rows[0]?.id as string | undefined
  if (!id) throw new Error(`Launch has no step "${step}".`)
  return id
}

export type LaunchReviewer = { userId: string; teamId: string | null; role: 'primary' | 'alternate' }

/** Replaces who approves and backs up one step (the workspace's and every team's own), in the caller's transaction. */
export async function setLaunchReviewers(db: Queryable, workspaceId: string, step: string, reviewers: LaunchReviewer[], by: string | null): Promise<void> {
  const stage = await stageId(db, workspaceId, step)
  await db.query(`delete from core.approval_reviewers where workspace_id = $1 and stage_id = $2`, [workspaceId, stage])
  for (const r of reviewers) {
    await db.query(`insert into core.approval_reviewers (workspace_id, stage_id, user_id, team_id, role, created_by) values ($1, $2, $3, $4, $5, $6)`, [workspaceId, stage, r.userId, r.teamId, r.role, by])
  }
}

/** Whether a team uses a step. Only "not used" is stored; the final decision is always used. */
export async function setLaunchStepUsed(db: Queryable, workspaceId: string, teamId: string, step: string, used: boolean): Promise<void> {
  const stage = await stageId(db, workspaceId, step)
  if (used) await db.query(`delete from core.approval_stage_teams where stage_id = $1 and team_id = $2`, [stage, teamId])
  else await db.query(`insert into core.approval_stage_teams (workspace_id, stage_id, team_id, used) values ($1, $2, $3, false) on conflict (stage_id, team_id) do update set used = false`, [workspaceId, stage, teamId])
}

/** Adds an answer to a launch's record (answers are append-only) and moves its request to the brief it was given on. Returns the answer's id. */
export async function recordLaunchAnswer(
  db: Queryable,
  workspaceId: string,
  launchId: string,
  a: { step: string; answer: string; rationale: string; briefKey: string; openItems: unknown[] | null; userId: string; answeredAt?: Date | string },
): Promise<string> {
  await keepLaunchRequests(db, workspaceId)
  const request = (await db.query(`select id from core.approval_requests where workspace_id = $1 and subject_type = 'launch' and subject_id = $2 and status = 'open'`, [workspaceId, launchId])).rows[0]
  if (!request) throw new Error('The launch has no approval request.')
  const name = ((await db.query(`select display_name from core.users where id = $1`, [a.userId])).rows[0]?.display_name as string | undefined) || 'Someone'
  const made = (
    await db.query(
      `insert into core.approval_decisions (workspace_id, request_id, stage_key, user_id, user_name, outcome, reason, subject_version, open_items, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now())) returning id`,
      [workspaceId, request.id, a.step, a.userId, name, outcomeForLaunchAnswer(a.answer), a.rationale, a.briefKey, a.openItems ? JSON.stringify(a.openItems) : null, a.answeredAt ?? null],
    )
  ).rows[0].id as string
  await db.query(`update core.approval_requests set subject_version = $2, updated_at = now() where id = $1`, [request.id, a.briefKey])
  return made
}

/** For a project deleted for good: its launch's approval request and answers go too (they name the launch by id, so nothing cascades to them). */
export async function dropLaunchRequestsOf(db: Queryable, projectId: string): Promise<void> {
  await db.query(`delete from core.approval_requests where subject_type = 'launch' and subject_id in (select id::text from delivery.launches where project_id = $1)`, [projectId])
}

/** Moves a launch's latest answer at a step to another time (demo scripts and tests showing results after some weeks). */
export async function backdateLaunchAnswer(db: Queryable, launchId: string, step: string, at: Date | string): Promise<void> {
  await db.query(
    `update core.approval_decisions set created_at = $3::timestamptz where id = (
       select d.id from core.approval_decisions d join core.approval_requests r on r.id = d.request_id
        where r.subject_type = 'launch' and r.subject_id = $1 and d.stage_key = $2 order by d.created_at desc, d.id desc limit 1)`,
    [launchId, step, at],
  )
}

/** Launch's answer for a service outcome at a step (the final decision has its own words). */
export function launchAnswerFor(stageKey: string, outcome: Outcome): string {
  if (stageKey === 'final_decision') return outcome === 'reject' ? 'no_go' : outcome === 'approve_with_conditions' ? 'go_with_conditions' : 'go'
  return outcome === 'approve' ? 'ready' : outcome === 'approve_with_conditions' ? 'ready_with_conditions' : outcome === 'request_changes' ? 'changes_needed' : 'not_applicable'
}

/** The service outcome for a Launch answer. */
export function outcomeForLaunchAnswer(answer: string): Outcome {
  switch (answer) {
    case 'ready':
    case 'go':
      return 'approve'
    case 'ready_with_conditions':
    case 'go_with_conditions':
      return 'approve_with_conditions'
    case 'changes_needed':
      return 'request_changes'
    case 'not_applicable':
      return 'not_applicable'
    default:
      return 'reject'
  }
}

/**
 * Each used step's state as Launch shows it, worked out from the service's standing: the latest answer on the current brief, else 'reopened' when there was
 * one on an older brief, else 'waiting' (someone approves it) or 'missing' (nobody does). Steps a team does not use are absent.
 */
export function launchStatesFrom(view: ApprovalView): Record<string, string> {
  const out: Record<string, string> = {}
  for (const s of view.standing.stages) {
    const last = s.current.at(-1)
    out[s.key] = last ? launchAnswerFor(s.key, last.outcome) : s.reopened ? 'reopened' : s.reviewers.primary.length ? 'waiting' : 'missing'
  }
  return out
}

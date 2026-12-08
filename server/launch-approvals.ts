// Launch on the shared approvals service (slice A2b). Launch is registered as a kind of item that stays open (the latest answers always stand, so a final
// Go can become a No-go) and follows current settings (a step a team turns off leaves its launches in progress at once), as decided with David on
// 2026-12-07. Launch still WRITES its own tables; every change to them is copied into the shared tables by delivery.mirror_launch_approvals (migration
// 0086), the one place that says how Launch maps onto the service. Since slice A2c Launch READS the shared tables, through the views of migration 0087
// (delivery.launch_approval_answers, _reviewers, _steps_off). The old tables stay written so going back to the previous code is safe; a later clean-up
// moves the writes here and retires them.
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
  // Who approves each step and which steps a team uses are set on Launch's own screen (reviewers.ts) and copied by the mirror: the service refuses changes.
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

/** Brings the workspace's shared copy of Launch's approvals in step with Launch's tables. Call inside the transaction that changed them: Launch reads the copy. */
export async function mirrorLaunchApprovals(db: Queryable, workspaceId: string): Promise<void> {
  await db.query(`select delivery.mirror_launch_approvals($1)`, [workspaceId])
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

// Shared approvals: the rules, as pure functions (no database). An approval workflow belongs to one kind of item; a request copies its rules when it is made;
// this file says, from those rules, the standing reviewer assignments and the answers given, where every stage and the whole request stand.
//
// Who reviews a stage for a team is the same rule Launch has used since slice 1 (shared/launch.mjs), made general:
//   - a team's own assignments beat the workspace's, but only when the team has an approver (primary) of its own;
//   - anyone in the winning pool (approver or backup) may answer;
//   - a stage with no approver in the pool is "unassigned", never hidden.
// A stage that needs ONE answer ('any') is settled by the latest answer on the current version. A stage that needs ALL is settled when every active
// approver has approved (an approver who is away is covered by the backups, as Launch does); any rejection rejects it, any request for changes holds it.
// An answer given on an older version of the item no longer counts: the stage is "reopened" and the old answer stays on the record.

export const OUTCOMES = ['approve', 'approve_with_conditions', 'not_applicable', 'request_changes', 'reject'] as const
export type Outcome = (typeof OUTCOMES)[number]
export type StageEffect = 'approved' | 'changes_requested' | 'rejected'
/** What each answer does to its stage. "Not applicable" lets the item through, like an approval. */
export const OUTCOME_EFFECT: Record<Outcome, StageEffect> = {
  approve: 'approved',
  approve_with_conditions: 'approved',
  not_applicable: 'approved',
  request_changes: 'changes_requested',
  reject: 'rejected',
}
export const isOutcome = (v: unknown): v is Outcome => typeof v === 'string' && (OUTCOMES as readonly string[]).includes(v)

export type DecidedBy = 'every_stage' | 'final_stage'
export type Needs = 'any' | 'all'
/** One answer a stage allows, in the app's own words ("Ready", "Go"). `needsReason`: the person must say why. */
export type AnswerRule = { outcome: Outcome; label: string; needsReason: boolean }
export type StageRule = { key: string; name: string; needs: Needs; isFinal: boolean; answers: AnswerRule[] }
/** The rules a request runs on: the workflow's, copied when it was made, with only the stages its team uses, in order. */
export type RequestRules = { decidedBy: DecidedBy; inOrder: boolean; workflowVersion: number; stages: StageRule[] }
export type WorkflowInput = { name: string; decidedBy: DecidedBy; inOrder: boolean; stages: StageRule[] }

export const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/
export const MAX_STAGES = 12

/** Why a workflow cannot be saved, in plain words, or null when it can. Stages are in the order given; a final stage must come last. */
export function workflowProblem(input: WorkflowInput): string | null {
  const name = input.name?.trim() ?? ''
  if (!name || name.length > 120) return 'A workflow needs a name of 1 to 120 characters.'
  if (input.decidedBy !== 'every_stage' && input.decidedBy !== 'final_stage') return 'Choose how requests are decided: by every stage, or by a final stage.'
  if (!Array.isArray(input.stages) || input.stages.length < 1 || input.stages.length > MAX_STAGES) return `A workflow has 1 to ${MAX_STAGES} stages.`
  const keys = new Set<string>()
  for (const s of input.stages) {
    if (!KEY_RE.test(s.key ?? '')) return `"${s.key}" cannot be a stage key: use lower-case letters, digits and underscores, starting with a letter.`
    if (keys.has(s.key)) return `Two stages have the key "${s.key}".`
    keys.add(s.key)
    const stageName = s.name?.trim() ?? ''
    if (!stageName || stageName.length > 80) return 'Every stage needs a name of 1 to 80 characters.'
    if (s.needs !== 'any' && s.needs !== 'all') return `Say whether "${stageName}" needs one answer or everyone's.`
    const problem = answersProblem(stageName, s.answers)
    if (problem) return problem
  }
  const finals = input.stages.filter((s) => s.isFinal)
  if (input.decidedBy === 'final_stage') {
    if (finals.length !== 1) return 'A workflow decided by a final stage has exactly one final stage.'
    if (!input.stages.at(-1)!.isFinal) return 'The final stage comes last.'
  } else if (finals.length) return 'A workflow decided by every stage has no final stage.'
  return null
}

function answersProblem(stage: string, answers: AnswerRule[]): string | null {
  if (!Array.isArray(answers) || answers.length < 2 || answers.length > 6) return `"${stage}" allows 2 to 6 answers.`
  const seen = new Set<string>()
  for (const a of answers) {
    if (!isOutcome(a.outcome)) return `"${stage}" has an answer that is not one of: ${OUTCOMES.join(', ')}.`
    if (seen.has(a.outcome)) return `"${stage}" lists the same answer twice.`
    seen.add(a.outcome)
    const label = a.label?.trim() ?? ''
    if (!label || label.length > 40) return `Every answer in "${stage}" needs a label of 1 to 40 characters.`
    if (typeof a.needsReason !== 'boolean') return `Say whether each answer in "${stage}" needs a reason.`
  }
  const effects = new Set(answers.map((a) => OUTCOME_EFFECT[a.outcome]))
  if (!effects.has('approved')) return `"${stage}" needs at least one answer that lets the item through.`
  if (effects.size < 2) return `"${stage}" needs at least one answer that holds the item back.`
  return null
}

// Who reviews ------------------------------------------------------------------------------------------------------------------------------------------

/** A standing assignment: a person reviews a stage for every team (teamId null) or one team, as approver ('primary') or backup ('alternate'). */
export type Assignment = { userId: string; stageKey: string; teamId: string | null; role: 'primary' | 'alternate'; unavailable: boolean }
export type Reviewers = { scope: 'team' | 'all' | null; primary: string[]; alternate: string[] }

function poolFor(assignments: Assignment[], teamId: string | null, stageKey: string): Assignment[] {
  const forStage = assignments.filter((a) => a.stageKey === stageKey)
  const own = teamId ? forStage.filter((a) => a.teamId === teamId) : []
  return own.some((a) => a.role === 'primary') ? own : forStage.filter((a) => a.teamId == null)
}

/** Who reviews a stage for a team (null: no team, so the workspace's). */
export function reviewersFor(assignments: Assignment[], teamId: string | null, stageKey: string): Reviewers {
  const pool = poolFor(assignments, teamId, stageKey)
  return {
    scope: pool.length ? (pool[0].teamId != null ? 'team' : 'all') : null,
    primary: pool.filter((a) => a.role === 'primary').map((a) => a.userId),
    alternate: pool.filter((a) => a.role === 'alternate').map((a) => a.userId),
  }
}

/** Who is asked right now: the approvers who are available; if none is, the backups who are; if nobody is, the approvers (someone is still asked). */
export function activeFor(assignments: Assignment[], teamId: string | null, stageKey: string): string[] {
  const pool = poolFor(assignments, teamId, stageKey)
  const free = (list: Assignment[]) => list.filter((a) => !a.unavailable).map((a) => a.userId)
  const primaries = pool.filter((a) => a.role === 'primary')
  const p = free(primaries)
  if (p.length) return p
  const alts = free(pool.filter((a) => a.role === 'alternate'))
  return alts.length ? alts : primaries.map((a) => a.userId)
}

// Where things stand ---------------------------------------------------------------------------------------------------------------------------------

/** An answer as recorded. `createdAt` is an ISO time; answers are compared by it. */
export type Decision = { id: string; stageKey: string; userId: string | null; userName: string; outcome: Outcome; reason: string; subjectVersion: string; createdAt: string }
/**
 * 'waiting' an earlier stage has not approved yet (in-order workflows only); 'unassigned' nobody approves it; 'open' it waits for answers;
 * otherwise what its answers did.
 */
export type StageState = 'waiting' | 'unassigned' | 'open' | StageEffect
export type StageStanding = {
  key: string
  name: string
  isFinal: boolean
  needs: Needs
  state: StageState
  /** An answer was given on an older version of the item and none yet on this one. */
  reopened: boolean
  reviewers: Reviewers
  /** Who is asked right now (see activeFor). For a stage that needs all, `waitingOn` is who of them has not answered yet. */
  active: string[]
  waitingOn: string[]
  /** The answers that count: the latest per person on the current version, oldest first. */
  current: Decision[]
}
export type RequestOutcome = 'open' | 'approved' | 'rejected'
export type Standing = { stages: StageStanding[]; outcome: RequestOutcome }

/** The latest answer per person for a stage, on one version, oldest first. */
function latestPerPerson(decisions: Decision[], stageKey: string, version: string): Decision[] {
  const byPerson = new Map<string, Decision>()
  for (const d of [...decisions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (d.stageKey !== stageKey || d.subjectVersion !== version) continue
    byPerson.set(d.userId ?? `name:${d.userName}`, d)
  }
  return [...byPerson.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

function settle(stage: StageRule, reviewers: Reviewers, active: string[], current: Decision[]): { state: StageState; waitingOn: string[] } {
  if (stage.needs === 'any') {
    const last = current.at(-1)
    if (last) return { state: OUTCOME_EFFECT[last.outcome], waitingOn: [] }
    return reviewers.primary.length ? { state: 'open', waitingOn: [] } : { state: 'unassigned', waitingOn: [] }
  }
  // Everyone: a rejection from anyone in the pool rejects, a request for changes holds; otherwise every active person must have approved.
  const pool = new Set([...reviewers.primary, ...reviewers.alternate])
  const counted = current.filter((d) => d.userId && pool.has(d.userId))
  if (counted.some((d) => OUTCOME_EFFECT[d.outcome] === 'rejected')) return { state: 'rejected', waitingOn: [] }
  if (counted.some((d) => OUTCOME_EFFECT[d.outcome] === 'changes_requested')) return { state: 'changes_requested', waitingOn: [] }
  if (!reviewers.primary.length) return { state: 'unassigned', waitingOn: [] }
  const approved = new Set(counted.filter((d) => OUTCOME_EFFECT[d.outcome] === 'approved').map((d) => d.userId!))
  const waitingOn = active.filter((id) => !approved.has(id))
  return waitingOn.length ? { state: 'open', waitingOn } : { state: 'approved', waitingOn: [] }
}

/** Where every stage and the request stand, for a request's rules, the standing assignments, its team and every answer ever given on it. */
export function standing(rules: RequestRules, assignments: Assignment[], teamId: string | null, decisions: Decision[], version: string): Standing {
  const stages: StageStanding[] = []
  let earlierApproved = true
  for (const stage of rules.stages) {
    const reviewers = reviewersFor(assignments, teamId, stage.key)
    const active = activeFor(assignments, teamId, stage.key)
    const current = latestPerPerson(decisions, stage.key, version)
    const older = decisions.some((d) => d.stageKey === stage.key && d.subjectVersion !== version)
    let { state, waitingOn } = settle(stage, reviewers, active, current)
    if (rules.inOrder && !earlierApproved) {
      state = 'waiting'
      waitingOn = []
    }
    if (!stage.isFinal && state !== 'approved') earlierApproved = false
    stages.push({ key: stage.key, name: stage.name, isFinal: stage.isFinal, needs: stage.needs, state, reopened: older && !current.length, reviewers, active, waitingOn, current })
  }
  return { stages, outcome: outcomeOf(rules, stages) }
}

function outcomeOf(rules: RequestRules, stages: StageStanding[]): RequestOutcome {
  if (rules.decidedBy === 'final_stage') {
    const final = stages.find((s) => s.isFinal)
    return final?.state === 'approved' ? 'approved' : final?.state === 'rejected' ? 'rejected' : 'open'
  }
  if (stages.some((s) => s.state === 'rejected')) return 'rejected'
  return stages.length && stages.every((s) => s.state === 'approved') ? 'approved' : 'open'
}

/** The stages a final stage decides past: every other stage that has not approved, with where it stood. */
export function openItems(st: Standing): { key: string; name: string; state: StageState }[] {
  return st.stages.filter((s) => !s.isFinal && s.state !== 'approved').map((s) => ({ key: s.key, name: s.name, state: s.state }))
}

export type DecideProblem = 'stage_unknown' | 'stage_waiting' | 'not_reviewer' | 'answer_not_allowed' | 'reason_needed'
/** Why this person cannot give this answer at this stage now, or null when they can. Anyone in the stage's pool (approver or backup) may answer. */
export function decideProblem(rules: RequestRules, st: Standing, stageKey: string, userId: string, outcome: string, reason: string): DecideProblem | null {
  const rule = rules.stages.find((s) => s.key === stageKey)
  const stage = st.stages.find((s) => s.key === stageKey)
  if (!rule || !stage) return 'stage_unknown'
  if (stage.state === 'waiting') return 'stage_waiting'
  if (![...stage.reviewers.primary, ...stage.reviewers.alternate].includes(userId)) return 'not_reviewer'
  const answer = rule.answers.find((a) => a.outcome === outcome)
  if (!answer) return 'answer_not_allowed'
  if (answer.needsReason && !reason.trim()) return 'reason_needed'
  return null
}

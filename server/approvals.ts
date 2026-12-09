// Shared approvals (slice A1): approval workflows, requests and decisions for any kind of item, in any app. The rules are pure functions in
// approval-rules.ts; this file stores and loads, checks who may do what, and runs each app's hook when a request closes.
//
// An app takes part by registering its kind of item (registerApprovalSubject) with a label and, optionally, who may see a request and what to do once it is
// approved or rejected (release a design system version, say). It then opens a request when the item is ready, reports a new version when the item changes
// (every stage reopens), and shows the standing. Nothing here knows any app's tables: the item is a kind, an id and a version.
//
// Owners change workflows, reviewers and the stages a team uses. A request copies the workflow's rules when it is made, so changing a workflow never
// changes a request already under way. Answers are append-only: a later answer from the same person replaces theirs in the standing, and every answer stays
// on the record. Not wired to any route yet: Launch moves onto it in slice A2, and screens arrive in A3 and A4.
import {
  decideProblem,
  openItems,
  standing,
  workflowProblem,
  type Assignment,
  type DecideProblem,
  type Decision,
  type Outcome,
  type RequestRules,
  type Standing,
  type StageRule,
  type WorkflowInput,
} from './approval-rules.js'
import type { Db, Queryable } from './db.js'
import type { RequestContext } from './context.js'
import { T } from '../shared/terms.mjs'

// The kinds of item -------------------------------------------------------------------------------------------------------------------------------------

export type ApprovalRequestRow = {
  id: string
  subjectType: string
  subjectId: string
  subjectVersion: string
  title: string
  teamId: string | null
  status: 'open' | 'approved' | 'rejected' | 'withdrawn'
  requestedBy: string | null
}
export type ApprovalSubject = {
  /** The kind of item, as stored ('launch', 'design_system_version'). */
  type: string
  /** What people call it ("Launch", "Design system version"). */
  label: string
  /** Whether this person may see a request for this kind of item. Default: any member who is not external; an external member only where they review. */
  canSee?: (ctx: RequestContext, request: ApprovalRequestRow) => boolean
  /** Whether this person may ask for approval. Default: owners and editors, never an external member or the read-only visitor. */
  canRequest?: (ctx: RequestContext) => boolean
  /** Runs inside the transaction that closes the request (approved, rejected or withdrawn). A throw undoes the closing answer too. */
  onClosed?: (tx: Queryable, ctx: RequestContext, request: ApprovalRequestRow) => Promise<void>
  /** Requests never close on an answer: the latest answers always stand, so a final "No-go" can follow a "Go" (Launch). Withdrawing still closes. */
  staysOpen?: boolean
  /** Requests follow the workflow and the team's stage settings as they are now, instead of the copy made when the request opened (Launch). */
  followsSettings?: boolean
  /** The items' versions as they are now, when the app works them out on read (Launch's brief key); an item left out keeps its stored version. */
  currentVersions?: (db: Queryable, workspaceId: string, subjectIds: string[]) => Promise<Map<string, string>>
  /** Where in the app a stage of this item is answered, for lists and messages. */
  path?: (request: ApprovalRequestRow, stageKey: string) => string
  /** The app sends its own messages about these requests (Launch: its emails, bell entries and Slack thread), so the service sends none (slice A3b). */
  sendsOwnMessages?: boolean
  /**
   * The workflow for this kind of item, as the app defines it (owners never invent stages or answers). A workspace gets its own copy the first time an
   * owner sets who reviews a stage (slice A4); until then the settings show this one, unsaved.
   */
  workflow?: WorkflowInput
  /** The app keeps who reviews and which stages a team uses in its own tables and copies them here (Launch, until its clean-up): changing them through the
   * service is refused (SettingsElsewhere), since the next copy would undo it. */
  ownSettings?: boolean
}

const SUBJECTS = new Map<string, ApprovalSubject>()
/** Registers (or replaces) a kind of item. Each app calls this once, at load. */
export function registerApprovalSubject(subject: ApprovalSubject): void {
  SUBJECTS.set(subject.type, subject)
}
function subjectFor(type: string): ApprovalSubject {
  const s = SUBJECTS.get(type)
  if (!s) throw new UnknownSubjectType()
  return s
}

// Errors (the routes in later slices map them to answers) -------------------------------------------------------------------------------------------

export class UnknownSubjectType extends Error {}
export class OwnersOnly extends Error {}
export class BadWorkflow extends Error {}
export class WorkflowNotFound extends Error {}
export class WorkflowChanged extends Error {}
export class StageNotFound extends Error {}
export class FinalStageAlwaysUsed extends Error {}
export class NotAMember extends Error {}
export class ExternalForTeamOnly extends Error {}
export class TeamNotFound extends Error {}
export class BadReviewers extends Error {}
export class MayNotRequest extends Error {}
export class AlreadyOpen extends Error {}
export class RequestNotFound extends Error {}
export class RequestClosed extends Error {}
export class MayNotWithdraw extends Error {}
export class SettingsElsewhere extends Error {}
export class CannotDecide extends Error {
  constructor(public problem: DecideProblem) {
    super(problem)
  }
}

const ownerOrThrow = (ctx: RequestContext) => {
  if (ctx.anonymous || ctx.external || ctx.role !== 'owner') throw new OwnersOnly()
}

type AuditEntity = 'core.approval_workflows' | 'core.approval_reviewers' | 'core.approval_stage_teams' | 'core.approval_requests' | 'core.approval_decisions'
const audit = (tx: Queryable, ctx: RequestContext, entity: AuditEntity, id: string | null, verb: string, before: unknown, after: unknown) =>
  tx.query(`insert into core.audit_log (workspace_id, actor_id, entity, entity_id, verb, before, after) values ($1, $2, $3, $4, $5, $6, $7)`, [
    ctx.workspaceId,
    ctx.anonymous ? null : ctx.userId,
    entity,
    id,
    verb,
    before === null ? null : JSON.stringify(before),
    after === null ? null : JSON.stringify(after),
  ])

// Workflows -------------------------------------------------------------------------------------------------------------------------------------------

export type ApprovalWorkflow = WorkflowInput & { id: string; subjectType: string; version: number }

async function loadWorkflow(db: Queryable, workspaceId: string, subjectType: string): Promise<ApprovalWorkflow | null> {
  const w = (
    await db.query(`select id, subject_type, name, decided_by, in_order, version from core.approval_workflows where workspace_id = $1 and subject_type = $2`, [workspaceId, subjectType])
  ).rows[0]
  if (!w) return null
  const stages = (await db.query(`select key, name, needs, is_final, answers from core.approval_workflow_stages where workflow_id = $1 order by position`, [w.id])).rows
  return {
    id: w.id,
    subjectType: w.subject_type,
    name: w.name,
    decidedBy: w.decided_by,
    inOrder: !!w.in_order,
    version: Number(w.version),
    stages: stages.map((s) => ({ key: s.key, name: s.name, needs: s.needs, isFinal: !!s.is_final, answers: s.answers })),
  }
}

/** The approval workflow for a kind of item, or null when the workspace has none yet. Anyone signed in may read it. */
export async function getApprovalWorkflow(db: Queryable, ctx: RequestContext, subjectType: string): Promise<ApprovalWorkflow | null> {
  subjectFor(subjectType)
  return loadWorkflow(db, ctx.workspaceId, subjectType)
}

/**
 * Creates or replaces a kind of item's workflow, all or nothing. Stages are matched by key, so a renamed or moved stage keeps its reviewers; a stage left out
 * is removed with its reviewers. `expectedVersion` (the version the person was looking at) refuses a save over someone else's change. Owners only.
 */
export async function saveApprovalWorkflow(db: Db, ctx: RequestContext, subjectType: string, input: WorkflowInput, expectedVersion?: number): Promise<ApprovalWorkflow> {
  ownerOrThrow(ctx)
  if (subjectFor(subjectType).ownSettings) throw new SettingsElsewhere()
  const problem = workflowProblem(input)
  if (problem) throw new BadWorkflow(problem)
  return db.transaction(async (tx) => {
    const before = await loadWorkflow(tx, ctx.workspaceId, subjectType)
    if (before && expectedVersion !== undefined && before.version !== expectedVersion) throw new WorkflowChanged()
    return writeWorkflow(tx, ctx, subjectType, cleanWorkflow(input), before, before ? 'updated' : 'created')
  })
}

/** A workflow in one form (trimmed, every field named), so two can be compared and one can be stored. */
const cleanWorkflow = (input: WorkflowInput): WorkflowInput => ({
  name: input.name.trim(),
  decidedBy: input.decidedBy,
  inOrder: !!input.inOrder,
  stages: input.stages.map((s) => ({ key: s.key, name: s.name.trim(), needs: s.needs, isFinal: !!s.isFinal, answers: s.answers.map((a) => ({ outcome: a.outcome, label: a.label.trim(), needsReason: !!a.needsReason })) })),
})
const strip = (w: WorkflowInput | null) => (w ? { name: w.name, decidedBy: w.decidedBy, inOrder: w.inOrder, stages: w.stages } : null)

async function writeWorkflow(tx: Queryable, ctx: RequestContext, subjectType: string, clean: WorkflowInput, before: ApprovalWorkflow | null, verb: string): Promise<ApprovalWorkflow> {
  {
    let id: string
    if (before) {
      id = before.id
      await tx.query(`update core.approval_workflows set name = $2, decided_by = $3, in_order = $4, version = version + 1, updated_at = now(), updated_by = $5 where id = $1`, [
        id, clean.name, clean.decidedBy, clean.inOrder, ctx.userId,
      ])
    } else {
      id = (
        await tx.query(
          `insert into core.approval_workflows (workspace_id, subject_type, name, decided_by, in_order, created_by, updated_by) values ($1, $2, $3, $4, $5, $6, $6) returning id`,
          [ctx.workspaceId, subjectType, clean.name, clean.decidedBy, clean.inOrder, ctx.userId],
        )
      ).rows[0].id
    }
    const keep = clean.stages.map((s) => s.key)
    await tx.query(`delete from core.approval_workflow_stages where workflow_id = $1 and not (key = any($2::text[]))`, [id, keep])
    // A final stage moving to another key would meet the one-final rule halfway through: clear the flag first, then set it where it now belongs.
    await tx.query(`update core.approval_workflow_stages set is_final = false where workflow_id = $1`, [id])
    for (const [position, s] of clean.stages.entries()) {
      await tx.query(
        `insert into core.approval_workflow_stages (workspace_id, workflow_id, key, name, position, needs, is_final, answers) values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (workflow_id, key) do update set name = excluded.name, position = excluded.position, needs = excluded.needs, is_final = excluded.is_final, answers = excluded.answers`,
        [ctx.workspaceId, id, s.key, s.name, position, s.needs, s.isFinal, JSON.stringify(s.answers)],
      )
    }
    const after = (await loadWorkflow(tx, ctx.workspaceId, subjectType))!
    await audit(tx, ctx, 'core.approval_workflows', id, verb, strip(before), strip(after))
    return after
  }
}

/**
 * Brings a workspace's saved copy in line with the workflow its app now defines in code (a stage added, renamed or removed, an answer reworded). Stages are
 * matched by key, so a kept stage keeps its reviewers and team settings; a removed one goes with them. Requests already asked keep the rules they were asked
 * on. Run before a request is opened and before settings change; audited as 'updated from the app'. Does nothing when there is no saved copy or it matches.
 */
export async function syncWorkflowFromCode(tx: Queryable, ctx: RequestContext, subjectType: string): Promise<boolean> {
  const subject = subjectFor(subjectType)
  if (!subject.workflow || subject.ownSettings) return false
  const saved = await loadWorkflow(tx, ctx.workspaceId, subjectType)
  if (!saved) return false
  const code = cleanWorkflow(subject.workflow)
  if (JSON.stringify(strip(cleanWorkflow(saved))) === JSON.stringify(strip(code))) return false
  await writeWorkflow(tx, ctx, subjectType, code, saved, 'updated from the app')
  return true
}

async function stageId(db: Queryable, workspaceId: string, subjectType: string, stageKey: string): Promise<{ id: string; isFinal: boolean; workflowId: string }> {
  const r = (
    await db.query(
      `select s.id, s.is_final, s.workflow_id from core.approval_workflow_stages s join core.approval_workflows w on w.id = s.workflow_id
       where w.workspace_id = $1 and w.subject_type = $2 and s.key = $3`,
      [workspaceId, subjectType, stageKey],
    )
  ).rows[0]
  if (!r) throw new StageNotFound()
  return { id: r.id, isFinal: !!r.is_final, workflowId: r.workflow_id }
}

// Reviewers and the stages a team uses -----------------------------------------------------------------------------------------------------------------

/** Refuses a kind of item whose settings live in its app, and gives the workspace its copy of the app's workflow if it has none yet. */
async function workflowFromCode(db: Db, ctx: RequestContext, subjectType: string): Promise<void> {
  const subject = subjectFor(subjectType)
  if (subject.ownSettings) throw new SettingsElsewhere()
  if (!subject.workflow) return
  if (!(await loadWorkflow(db, ctx.workspaceId, subjectType))) await saveApprovalWorkflow(db, ctx, subjectType, subject.workflow)
  else await db.transaction((tx) => syncWorkflowFromCode(tx, ctx, subjectType))
}

/**
 * Sets who reviews a stage at one scope (a team, or every team when teamId is null), replacing that scope's assignments: approvers ('primary') and backups
 * ('alternate'). Every person must be a member; an external member may review for a named team only; nobody is both; backups need an approver. Owners only.
 */
export async function setStageReviewers(
  db: Db,
  ctx: RequestContext,
  subjectType: string,
  stageKey: string,
  input: { teamId: string | null; primary: string[]; alternate: string[] },
): Promise<void> {
  ownerOrThrow(ctx)
  await workflowFromCode(db, ctx, subjectType)
  const primary = [...new Set(input.primary)]
  const alternate = [...new Set(input.alternate)]
  if (primary.some((id) => alternate.includes(id))) throw new BadReviewers(`The same person cannot be both ${T.approver} and ${T.backup}.`)
  if (alternate.length && !primary.length) throw new BadReviewers(`${T.A('backup')} needs ${T.a('approver')}.`)
  await db.transaction(async (tx) => {
    const stage = await stageId(tx, ctx.workspaceId, subjectType, stageKey)
    if (input.teamId && !(await tx.query(`select 1 from core.teams where id = $1 and workspace_id = $2`, [input.teamId, ctx.workspaceId])).rows.length) throw new TeamNotFound()
    const ids = [...primary, ...alternate]
    const members = ids.length
      ? (await tx.query(`select user_id, is_external from core.memberships where workspace_id = $1 and user_id = any($2::uuid[])`, [ctx.workspaceId, ids])).rows
      : []
    if (members.length !== ids.length) throw new NotAMember()
    if (!input.teamId && members.some((m) => m.is_external)) throw new ExternalForTeamOnly()
    const scope = input.teamId ? `team_id = $2` : `team_id is null`
    const params = input.teamId ? [stage.id, input.teamId] : [stage.id]
    const before = (await tx.query(`select user_id, role from core.approval_reviewers where stage_id = $1 and ${scope} order by role, user_id`, params)).rows
    // The audit names people, as Launch's does, so the log reads without looking anyone up.
    const named = [...new Set([...ids, ...before.map((r) => r.user_id as string)])]
    const nameOf = new Map(
      named.length ? (await tx.query(`select id, display_name from core.users where id = any($1::uuid[])`, [named])).rows.map((r) => [r.id as string, r.display_name as string]) : [],
    )
    const names = (list: string[]) => list.map((id) => nameOf.get(id) ?? 'Someone')
    const team = input.teamId ? ((await tx.query(`select name from core.teams where id = $1`, [input.teamId])).rows[0]?.name as string) : 'every team'
    await tx.query(`delete from core.approval_reviewers where stage_id = $1 and ${scope}`, params)
    for (const [role, list] of [['primary', primary], ['alternate', alternate]] as const) {
      for (const userId of list) {
        await tx.query(`insert into core.approval_reviewers (workspace_id, stage_id, user_id, team_id, role, created_by) values ($1, $2, $3, $4, $5, $6)`, [
          ctx.workspaceId, stage.id, userId, input.teamId, role, ctx.userId,
        ])
      }
    }
    const was = (role: string) => names(before.filter((r) => r.role === role).map((r) => r.user_id as string))
    await audit(tx, ctx, 'core.approval_reviewers', stage.id, 'set',
      { kind: subjectType, stage: stageKey, team, approvers: was('primary'), backups: was('alternate') },
      { kind: subjectType, stage: stageKey, team, approvers: names(primary), backups: names(alternate) })
  })
}

/** Turns a stage off (or back on) for one team's future requests. A final stage is always used. Owners only. */
export async function setStageUsed(db: Db, ctx: RequestContext, subjectType: string, stageKey: string, teamId: string, used: boolean): Promise<void> {
  ownerOrThrow(ctx)
  await workflowFromCode(db, ctx, subjectType)
  await db.transaction(async (tx) => {
    const stage = await stageId(tx, ctx.workspaceId, subjectType, stageKey)
    if (stage.isFinal && !used) throw new FinalStageAlwaysUsed()
    if (!(await tx.query(`select 1 from core.teams where id = $1 and workspace_id = $2`, [teamId, ctx.workspaceId])).rows.length) throw new TeamNotFound()
    if (used) await tx.query(`delete from core.approval_stage_teams where stage_id = $1 and team_id = $2`, [stage.id, teamId])
    else
      await tx.query(`insert into core.approval_stage_teams (workspace_id, stage_id, team_id, used) values ($1, $2, $3, false) on conflict (stage_id, team_id) do update set used = false`, [
        ctx.workspaceId, stage.id, teamId,
      ])
    await audit(tx, ctx, 'core.approval_stage_teams', stage.id, used ? 'stage used' : 'stage not used', null, { subjectType, stage: stageKey, teamId, used })
  })
}

// Requests ----------------------------------------------------------------------------------------------------------------------------------------------

type StoredRequest = ApprovalRequestRow & { workflowId: string; rules: RequestRules; createdAt: string; closedAt: string | null }

const REQUEST_SQL = `select id, workflow_id, subject_type, subject_id, subject_version, title, team_id, rules, status, requested_by, created_at, closed_at from core.approval_requests`
const toRequest = (r: Record<string, any>): StoredRequest => ({
  id: r.id,
  workflowId: r.workflow_id,
  subjectType: r.subject_type,
  subjectId: r.subject_id,
  subjectVersion: r.subject_version,
  title: r.title,
  teamId: r.team_id ?? null,
  rules: r.rules,
  status: r.status,
  requestedBy: r.requested_by ?? null,
  createdAt: new Date(r.created_at).toISOString(),
  closedAt: r.closed_at ? new Date(r.closed_at).toISOString() : null,
})
const publicRow = (r: StoredRequest): ApprovalRequestRow => ({
  id: r.id, subjectType: r.subjectType, subjectId: r.subjectId, subjectVersion: r.subjectVersion, title: r.title, teamId: r.teamId, status: r.status, requestedBy: r.requestedBy,
})

/** The standing assignments for a workflow, with who is away (the membership's reviewing_unavailable, shared with Launch). */
async function loadAssignments(db: Queryable, workspaceId: string, workflowId: string): Promise<Assignment[]> {
  const rows = (
    await db.query(
      `select r.user_id, s.key, r.team_id, r.role, coalesce(m.reviewing_unavailable, false) as unavailable
       from core.approval_reviewers r
       join core.approval_workflow_stages s on s.id = r.stage_id
       left join core.memberships m on m.user_id = r.user_id and m.workspace_id = $1
       where s.workflow_id = $2`,
      [workspaceId, workflowId],
    )
  ).rows
  return rows.map((r) => ({ userId: r.user_id, stageKey: r.key, teamId: r.team_id ?? null, role: r.role, unavailable: !!r.unavailable }))
}

async function loadDecisions(db: Queryable, requestId: string): Promise<(Decision & { openItems: unknown })[]> {
  const rows = (
    await db.query(`select id, stage_key, user_id, user_name, outcome, reason, subject_version, open_items, created_at from core.approval_decisions where request_id = $1 order by created_at, id`, [requestId])
  ).rows
  return rows.map((r) => ({
    id: r.id,
    stageKey: r.stage_key,
    userId: r.user_id ?? null,
    userName: r.user_name,
    outcome: r.outcome,
    reason: r.reason,
    subjectVersion: r.subject_version,
    openItems: r.open_items ?? null,
    createdAt: new Date(r.created_at).toISOString(),
  }))
}

async function loadRequest(db: Queryable, workspaceId: string, id: string, lock = false): Promise<StoredRequest | null> {
  const r = (await db.query(`${REQUEST_SQL} where id = $1 and workspace_id = $2${lock ? ' for update' : ''}`, [id, workspaceId])).rows[0]
  return r ? toRequest(r) : null
}

const isReviewerOf = (assignments: Assignment[], userId: string) => assignments.some((a) => a.userId === userId)

function canSee(ctx: RequestContext, request: StoredRequest, assignments: Assignment[]): boolean {
  const subject = SUBJECTS.get(request.subjectType)
  if (subject?.canSee) return subject.canSee(ctx, publicRow(request))
  if (ctx.external) return isReviewerOf(assignments, ctx.userId)
  return true
}

/**
 * Asks for approval of an item: copies the workflow's rules (only the stages this team uses) and opens the request. One open request per item; asking again
 * while one is open is refused. Returns the new request's id.
 */
export async function openApprovalRequest(
  db: Db,
  ctx: RequestContext,
  input: { subjectType: string; subjectId: string; subjectVersion: string; title: string; teamId: string | null },
): Promise<string> {
  const subject = subjectFor(input.subjectType)
  const may = subject.canRequest ? subject.canRequest(ctx) : !ctx.anonymous && !ctx.external && ctx.role !== 'viewer'
  if (!may) throw new MayNotRequest()
  return db.transaction((tx) => openIn(tx, ctx, subject, input))
}

type OpenInput = { subjectType: string; subjectId: string; subjectVersion: string; title: string; teamId: string | null }

/** The workflow's rules for a team as they are now: only the stages the team uses (a final stage always), in order. */
async function rulesFor(db: Queryable, workflow: ApprovalWorkflow, teamId: string | null): Promise<RequestRules> {
  const off = teamId
    ? (
        await db.query(
          `select s.key from core.approval_stage_teams t join core.approval_workflow_stages s on s.id = t.stage_id where s.workflow_id = $1 and t.team_id = $2 and not t.used`,
          [workflow.id, teamId],
        )
      ).rows.map((r) => r.key as string)
    : []
  const stages: StageRule[] = workflow.stages.filter((s) => s.isFinal || !off.includes(s.key))
  return { decidedBy: workflow.decidedBy, inOrder: workflow.inOrder, workflowVersion: workflow.version, stages }
}

/** The rules a request runs on now: its own copy, or (for a kind of item that follows settings) the workflow and team settings as they are today. */
async function rulesNow(db: Queryable, workspaceId: string, request: StoredRequest): Promise<RequestRules> {
  if (!SUBJECTS.get(request.subjectType)?.followsSettings) return request.rules
  const workflow = await loadWorkflow(db, workspaceId, request.subjectType)
  return workflow ? rulesFor(db, workflow, request.teamId) : request.rules
}

async function openIn(tx: Queryable, ctx: RequestContext, subject: ApprovalSubject, input: OpenInput): Promise<string> {
  const title = input.title.trim().slice(0, 200) || subject.label
  await syncWorkflowFromCode(tx, ctx, input.subjectType)
  const workflow = await loadWorkflow(tx, ctx.workspaceId, input.subjectType)
  if (!workflow) throw new WorkflowNotFound()
  const rules = await rulesFor(tx, workflow, input.teamId)
  const stages = rules.stages
  const open = (await tx.query(`select 1 from core.approval_requests where workspace_id = $1 and subject_type = $2 and subject_id = $3 and status = 'open'`, [ctx.workspaceId, input.subjectType, input.subjectId])).rows
  if (open.length) throw new AlreadyOpen()
  const id = (
    await tx.query(
      `insert into core.approval_requests (workspace_id, workflow_id, subject_type, subject_id, subject_version, title, team_id, rules, requested_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [ctx.workspaceId, workflow.id, input.subjectType, input.subjectId, input.subjectVersion, title, input.teamId, JSON.stringify(rules), ctx.anonymous ? null : ctx.userId],
    )
  ).rows[0].id as string
  await audit(tx, ctx, 'core.approval_requests', id, 'requested', null, { subjectType: input.subjectType, subjectId: input.subjectId, version: input.subjectVersion, title, stages: stages.map((s) => s.key) })
  return id
}

/**
 * The item's open request, opened now if there is none. For an app that asks on the item's behalf (Launch opens one when its first answer is given): the
 * app has already decided who may act, so no request permission is checked here. Returns the request's id.
 */
export async function ensureApprovalRequest(db: Db, ctx: RequestContext, input: OpenInput): Promise<string> {
  const subject = subjectFor(input.subjectType)
  const find = async (q: Queryable) =>
    (await q.query(`select id from core.approval_requests where workspace_id = $1 and subject_type = $2 and subject_id = $3 and status = 'open'`, [ctx.workspaceId, input.subjectType, input.subjectId])).rows[0]?.id as string | undefined
  const existing = await find(db)
  if (existing) return existing
  try {
    return await db.transaction((tx) => openIn(tx, ctx, subject, input))
  } catch (e) {
    // Someone else opened it at the same moment: use theirs.
    const now = await find(db)
    if (now) return now
    throw e
  }
}

export type ApprovalView = ApprovalRequestRow & {
  createdAt: string
  closedAt: string | null
  rules: RequestRules
  standing: Standing
  /** Every answer ever given, oldest first, including those given on an older version (`stale`). */
  history: (Decision & { stale: boolean; openItems: unknown })[]
  /** The stages this person may answer right now. */
  canAnswer: string[]
  /** Display names for everyone named in the standing, by user id. */
  people: Record<string, string>
}

async function view(db: Queryable, ctx: RequestContext, request: StoredRequest, version = request.subjectVersion): Promise<ApprovalView> {
  const rules = await rulesNow(db, ctx.workspaceId, request)
  const assignments = await loadAssignments(db, ctx.workspaceId, request.workflowId)
  const decisions = await loadDecisions(db, request.id)
  const st = standing(rules, assignments, request.teamId, decisions, version)
  const ids = [...new Set([...assignments.map((a) => a.userId), ...decisions.map((d) => d.userId).filter((x): x is string => !!x)])]
  const names = ids.length
    ? (await db.query(`select u.id, u.display_name from core.users u join core.memberships m on m.user_id = u.id and m.workspace_id = $1 where u.id = any($2::uuid[])`, [ctx.workspaceId, ids])).rows
    : []
  const canAnswer =
    request.status !== 'open' || ctx.anonymous
      ? []
      : st.stages.filter((s) => s.state !== 'waiting' && [...s.reviewers.primary, ...s.reviewers.alternate].includes(ctx.userId)).map((s) => s.key)
  return {
    ...publicRow(request),
    subjectVersion: version,
    createdAt: request.createdAt,
    closedAt: request.closedAt,
    rules,
    standing: st,
    history: decisions.map((d) => ({ ...d, stale: d.subjectVersion !== version })),
    canAnswer,
    people: Object.fromEntries(names.map((r) => [r.id, r.display_name])),
  }
}

/** What the app knows about the item right now: its current version, when the app works it out on read (Launch's brief key). Nothing is written. */
export type ReadOptions = { version?: string }

/** One request with where it stands, or RequestNotFound when it does not exist or this person may not see it. */
export async function getApprovalRequest(db: Queryable, ctx: RequestContext, id: string, opts: ReadOptions = {}): Promise<ApprovalView> {
  const request = await loadRequest(db, ctx.workspaceId, id)
  if (!request) throw new RequestNotFound()
  if (!canSee(ctx, request, await loadAssignments(db, ctx.workspaceId, request.workflowId))) throw new RequestNotFound()
  return view(db, ctx, request, opts.version)
}

/** The item's open request, else its latest closed one, else null. */
export async function latestApprovalRequestFor(db: Queryable, ctx: RequestContext, subjectType: string, subjectId: string, opts: ReadOptions = {}): Promise<ApprovalView | null> {
  const r = (
    await db.query(`${REQUEST_SQL} where workspace_id = $1 and subject_type = $2 and subject_id = $3 order by (status = 'open') desc, created_at desc limit 1`, [ctx.workspaceId, subjectType, subjectId])
  ).rows[0]
  if (!r) return null
  const request = toRequest(r)
  if (!canSee(ctx, request, await loadAssignments(db, ctx.workspaceId, request.workflowId))) return null
  return view(db, ctx, request, opts.version)
}

async function close(tx: Queryable, ctx: RequestContext, request: StoredRequest, status: 'approved' | 'rejected' | 'withdrawn'): Promise<void> {
  await tx.query(`update core.approval_requests set status = $2, closed_at = now(), updated_at = now() where id = $1`, [request.id, status])
  await audit(tx, ctx, 'core.approval_requests', request.id, status, { status: 'open' }, { status, title: request.title })
  const subject = SUBJECTS.get(request.subjectType)
  if (subject?.onClosed) await subject.onClosed(tx, ctx, { ...publicRow(request), status })
}

export type DecideInput = {
  outcome: Outcome | string
  reason: string
  /** The item's version now, when the app works it out on read: a different one moves the request to it first (every stage reopens). */
  version?: string
  /** What a final stage decided past, in the app's own form, instead of the service's (Launch keeps its own list). */
  openItems?: unknown
  /** The answer's id, when the app already gave it one (Launch reuses its own answer's id, so the two records match). */
  decisionId?: string
}

/**
 * Gives an answer at one stage. Checked against the request's rules: the stage must be open to this person (approver or backup in its pool), the answer
 * allowed there, and a reason given where the answer needs one. A final stage records the stages it decided past. When the answer settles the request,
 * the request closes and the app's hook runs, in the same transaction (unless the kind of item stays open). Returns the request as it now stands.
 */
export async function decideApproval(db: Db, ctx: RequestContext, requestId: string, stageKey: string, input: DecideInput): Promise<ApprovalView> {
  if (ctx.anonymous) throw new CannotDecide('not_reviewer')
  const reason = (input.reason ?? '').trim().slice(0, 4000)
  return db.transaction(async (tx) => {
    const request = await loadRequest(tx, ctx.workspaceId, requestId, true)
    if (!request) throw new RequestNotFound()
    const assignments = await loadAssignments(tx, ctx.workspaceId, request.workflowId)
    if (!canSee(ctx, request, assignments)) throw new RequestNotFound()
    if (request.status !== 'open') throw new RequestClosed()
    if (input.version !== undefined && input.version !== request.subjectVersion) {
      await tx.query(`update core.approval_requests set subject_version = $2, updated_at = now() where id = $1`, [request.id, input.version])
      await audit(tx, ctx, 'core.approval_requests', request.id, 'new version', { version: request.subjectVersion }, { version: input.version, title: request.title })
      request.subjectVersion = input.version
    }
    const rules = await rulesNow(tx, ctx.workspaceId, request)
    const decisions = await loadDecisions(tx, request.id)
    const before = standing(rules, assignments, request.teamId, decisions, request.subjectVersion)
    const problem = decideProblem(rules, before, stageKey, ctx.userId, input.outcome, reason)
    if (problem) throw new CannotDecide(problem)
    const isFinal = rules.stages.find((s) => s.key === stageKey)?.isFinal ?? false
    const items = input.openItems !== undefined ? input.openItems : isFinal ? openItems(before) : null
    const made = (
      await tx.query(
        `insert into core.approval_decisions (id, workspace_id, request_id, stage_key, user_id, user_name, outcome, reason, subject_version, open_items)
         values (coalesce($10::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6, $7, $8, $9) returning id, created_at`,
        [ctx.workspaceId, request.id, stageKey, ctx.userId, ctx.displayName || ctx.email, input.outcome, reason, request.subjectVersion, items == null ? null : JSON.stringify(items), input.decisionId ?? null],
      )
    ).rows[0]
    await tx.query(`update core.approval_requests set updated_at = now() where id = $1`, [request.id])
    await audit(tx, ctx, 'core.approval_decisions', made.id, 'answered', null, { request: request.title, stage: stageKey, outcome: input.outcome, reason })
    const after = standing(
      rules,
      assignments,
      request.teamId,
      [...decisions, { id: made.id, stageKey, userId: ctx.userId, userName: ctx.displayName || ctx.email, outcome: input.outcome as Outcome, reason, subjectVersion: request.subjectVersion, createdAt: new Date(made.created_at).toISOString() }],
      request.subjectVersion,
    )
    if (after.outcome !== 'open' && !SUBJECTS.get(request.subjectType)?.staysOpen) await close(tx, ctx, request, after.outcome)
    return view(tx, ctx, (await loadRequest(tx, ctx.workspaceId, request.id))!)
  })
}

/**
 * The item changed: its open request moves to the new version, so every stage reopens (answers given on the old version stay on the record). Called by the
 * app that owns the item when it changes. Does nothing when the item has no open request or the version is the same. Returns whether anything changed.
 */
export async function setApprovalSubjectVersion(db: Db, ctx: RequestContext, subjectType: string, subjectId: string, version: string): Promise<boolean> {
  subjectFor(subjectType)
  return db.transaction(async (tx) => {
    const r = (await tx.query(`${REQUEST_SQL} where workspace_id = $1 and subject_type = $2 and subject_id = $3 and status = 'open' for update`, [ctx.workspaceId, subjectType, subjectId])).rows[0]
    if (!r || r.subject_version === version) return false
    await tx.query(`update core.approval_requests set subject_version = $2, updated_at = now() where id = $1`, [r.id, version])
    await audit(tx, ctx, 'core.approval_requests', r.id, 'new version', { version: r.subject_version }, { version, title: r.title })
    return true
  })
}

/**
 * Withdraws an open request: the person who asked, or an owner. The app's hook runs, as for any closing. `byApp`: the app withdraws it itself because the
 * item no longer needs approval (Harmonic: the draft is back to the released version), as the person whose action caused it; no permission check.
 */
export async function withdrawApprovalRequest(db: Db, ctx: RequestContext, requestId: string, opts: { byApp?: boolean } = {}): Promise<void> {
  await db.transaction(async (tx) => {
    const request = await loadRequest(tx, ctx.workspaceId, requestId, true)
    if (!request) throw new RequestNotFound()
    if (!canSee(ctx, request, await loadAssignments(tx, ctx.workspaceId, request.workflowId))) throw new RequestNotFound()
    if (request.status !== 'open') throw new RequestClosed()
    const mine = !ctx.anonymous && request.requestedBy === ctx.userId
    if (!opts.byApp && !mine && (ctx.anonymous || ctx.external || ctx.role !== 'owner')) throw new MayNotWithdraw()
    await close(tx, ctx, request, 'withdrawn')
  })
}

/**
 * Ends a person's reviewing when they leave the workspace, in every workflow: where they were the workspace's approver for a stage, its backup takes over (so
 * the stage stays covered); where they were a backup, they are dropped; a team's own approver for a stage is dropped with the team's backup, so the team uses
 * the workspace's. The same rule Launch has used. Runs inside the caller's transaction. Returns how many stages passed to a backup and how many roles ended.
 */
export async function handOverApprovalRoles(tx: Queryable, workspaceId: string, userId: string): Promise<{ promoted: number; ended: number }> {
  const mine = (await tx.query(`select id, stage_id, team_id, role from core.approval_reviewers where workspace_id = $1 and user_id = $2`, [workspaceId, userId])).rows
  let promoted = 0
  for (const a of mine) {
    if (a.role !== 'primary') continue
    if (a.team_id) {
      await tx.query(`delete from core.approval_reviewers where workspace_id = $1 and stage_id = $2 and team_id = $3 and id <> $4`, [workspaceId, a.stage_id, a.team_id, a.id])
    } else {
      const backup = (
        await tx.query(`select id from core.approval_reviewers where workspace_id = $1 and stage_id = $2 and team_id is null and role = 'alternate' and user_id <> $3 order by created_at, id limit 1`, [workspaceId, a.stage_id, userId])
      ).rows[0]
      if (backup) {
        await tx.query(`update core.approval_reviewers set role = 'primary' where id = $1`, [backup.id])
        promoted += 1
      }
    }
  }
  await tx.query(`delete from core.approval_reviewers where workspace_id = $1 and user_id = $2`, [workspaceId, userId])
  return { promoted, ended: mine.length }
}

// What is waiting on a person (slice A3a) ---------------------------------------------------------------------------------------------------------------

export type WaitingItem = {
  requestId: string
  subjectType: string
  /** What people call this kind of item ("Launch"). */
  subjectLabel: string
  subjectId: string
  title: string
  teamId: string | null
  stageKey: string
  stageName: string
  /** Their place at this stage: the approver, or a backup (who may answer too). */
  role: 'approver' | 'backup'
  /** A backup who is asked right now because every approver of the stage is away. */
  covering: boolean
  /** It was answered on an older version of the item, and the new version needs an answer. */
  reopened: boolean
  askedAt: string
  path: string | null
}

/**
 * Every stage of every open request, of every kind of item, that waits on this person: the stage is reached (in-order workflows), has an approver, has no
 * answer on the item's current version (for a stage that needs everyone: this person has not answered), and this person approves or backs it up. Oldest
 * request first. Requests of a kind of item no app has registered are left out. Nothing is written.
 */
export async function approvalsWaitingOn(db: Queryable, ctx: RequestContext): Promise<WaitingItem[]> {
  if (ctx.anonymous) return []
  const requests = (
    await db.query(
      `${REQUEST_SQL} where workspace_id = $1 and status = 'open'
         and workflow_id in (select s.workflow_id from core.approval_reviewers r join core.approval_workflow_stages s on s.id = r.stage_id where r.workspace_id = $1 and r.user_id = $2)
       order by created_at, id`,
      [ctx.workspaceId, ctx.userId],
    )
  ).rows.map(toRequest)
  const versions = new Map<string, Map<string, string>>()
  for (const type of new Set(requests.map((r) => r.subjectType))) {
    const subject = SUBJECTS.get(type)
    if (subject?.currentVersions) versions.set(type, await subject.currentVersions(db, ctx.workspaceId, requests.filter((r) => r.subjectType === type).map((r) => r.subjectId)))
  }
  const assignmentsOf = new Map<string, Assignment[]>()
  const out: WaitingItem[] = []
  for (const request of requests) {
    const subject = SUBJECTS.get(request.subjectType)
    if (!subject) continue
    if (!assignmentsOf.has(request.workflowId)) assignmentsOf.set(request.workflowId, await loadAssignments(db, ctx.workspaceId, request.workflowId))
    const assignments = assignmentsOf.get(request.workflowId)!
    if (!canSee(ctx, request, assignments)) continue
    const version = versions.get(request.subjectType)?.get(request.subjectId) ?? request.subjectVersion
    const st = standing(await rulesNow(db, ctx.workspaceId, request), assignments, request.teamId, await loadDecisions(db, request.id), version)
    for (const stage of st.stages) {
      if (stage.state !== 'open') continue
      const approver = stage.reviewers.primary.includes(ctx.userId)
      const backup = !approver && stage.reviewers.alternate.includes(ctx.userId)
      if (!approver && !backup) continue
      if (stage.needs === 'all' && !stage.waitingOn.includes(ctx.userId) && !(backup && stage.waitingOn.length)) continue
      out.push({
        requestId: request.id, subjectType: request.subjectType, subjectLabel: subject.label, subjectId: request.subjectId, title: request.title, teamId: request.teamId,
        stageKey: stage.key, stageName: stage.name, role: approver ? 'approver' : 'backup', covering: backup && stage.active.includes(ctx.userId), reopened: stage.reopened,
        askedAt: request.createdAt, path: subject.path ? subject.path(publicRow(request), stage.key) : null,
      })
    }
  }
  return out
}

// What messages are due (slice A3b) ---------------------------------------------------------------------------------------------------------------------

export type ApprovalMessageKind = 'approval.requested' | 'approval.changes_requested' | 'approval.decided'
export const APPROVAL_MESSAGE_KINDS: ApprovalMessageKind[] = ['approval.requested', 'approval.changes_requested', 'approval.decided']
export type DueMessage = {
  kind: ApprovalMessageKind
  /** The recipient's user id. */
  to: string
  /** Once per recipient: the same key is never sent twice. */
  key: string
  /** Titles and names only, never the item's content. */
  payload: { requestId: string; subjectType: string; subjectLabel: string; subjectId: string; title: string; path: string | null; stageKey?: string; stageName?: string; reopened?: boolean; by?: string; outcome?: 'approved' | 'rejected' }
}

/** The kinds of item the service sends messages for: every registered kind that does not send its own. */
export function kindsWithMessages(): string[] {
  return [...SUBJECTS.values()].filter((s) => !s.sendsOwnMessages).map((s) => s.type)
}

/**
 * Every message this request calls for as it stands now, each with its once-only key; the sender drops those already sent, so this can run after any
 * change and again from the hourly job. While open: "your answer is needed" to each person a reached stage is asking now (its approvers, or the backups
 * covering for approvers who are away; for a stage that needs everyone, those who have not answered), again for a new version of the item. To the person
 * who asked: each request for changes on the current version, and the result when the request closes approved or rejected (not when they gave the closing
 * answer themselves). Nothing for a withdrawn request, nor for a kind of item that sends its own messages. Nothing is written.
 */
export async function approvalMessagesDue(db: Queryable, workspaceId: string, requestId: string): Promise<DueMessage[]> {
  const request = await loadRequest(db, workspaceId, requestId)
  const subject = request ? SUBJECTS.get(request.subjectType) : undefined
  if (!request || !subject || subject.sendsOwnMessages || request.status === 'withdrawn') return []
  const version = (await subject.currentVersions?.(db, workspaceId, [request.subjectId]))?.get(request.subjectId) ?? request.subjectVersion
  const decisions = await loadDecisions(db, request.id)
  const st = standing(await rulesNow(db, workspaceId, request), await loadAssignments(db, workspaceId, request.workflowId), request.teamId, decisions, version)
  const row = publicRow(request)
  const base = { requestId: request.id, subjectType: request.subjectType, subjectLabel: subject.label, subjectId: request.subjectId, title: request.title }
  const pathOf = (stageKey: string) => (subject.path ? subject.path(row, stageKey) : null)
  const out: DueMessage[] = []
  if (request.status === 'open') {
    for (const stage of st.stages) {
      if (stage.state !== 'open') continue
      for (const to of stage.needs === 'all' ? stage.waitingOn : stage.active) {
        out.push({ kind: 'approval.requested', to, key: `approval:${request.id}:${stage.key}:${version}:requested`, payload: { ...base, path: pathOf(stage.key), stageKey: stage.key, stageName: stage.name, reopened: stage.reopened } })
      }
    }
  }
  const asker = request.requestedBy
  if (asker) {
    const names = new Map(st.stages.map((x) => [x.key, x.name]))
    for (const d of decisions) {
      if (d.outcome !== 'request_changes' || d.subjectVersion !== version || d.userId === asker) continue
      out.push({ kind: 'approval.changes_requested', to: asker, key: `approval:${request.id}:changes:${d.id}`, payload: { ...base, path: pathOf(d.stageKey), stageKey: d.stageKey, stageName: names.get(d.stageKey) ?? d.stageKey, by: d.userName } })
    }
    if ((request.status === 'approved' || request.status === 'rejected') && decisions.at(-1)?.userId !== asker) {
      out.push({ kind: 'approval.decided', to: asker, key: `approval:${request.id}:${request.status}`, payload: { ...base, path: pathOf(decisions.at(-1)?.stageKey ?? ''), outcome: request.status } })
    }
  }
  return out
}

// Settings (slice A4) -----------------------------------------------------------------------------------------------------------------------------------

export type ApprovalSettingsPerson = { userId: string; name: string; email: string; external: boolean; away: boolean }
export type ApprovalSettings = {
  subjectType: string
  label: string
  /** False while the workspace uses the app's workflow as it is, unsaved (nobody has set a reviewer yet). */
  saved: boolean
  version: number | null
  decidedBy: WorkflowInput['decidedBy']
  inOrder: boolean
  stages: {
    key: string
    name: string
    needs: StageRule['needs']
    isFinal: boolean
    answers: string[]
    /** Who reviews it: every team (teamId null) and each team that has its own. */
    reviewers: { teamId: string | null; approvers: string[]; backups: string[] }[]
    /** The teams that turned it off. */
    notUsedBy: string[]
  }[]
  teams: { id: string; name: string }[]
  /** Everyone in the workspace, for the pickers. */
  people: ApprovalSettingsPerson[]
}

/** The kinds of item, for a settings menu: each with whether its settings are kept here or in its own app. Owners only. */
export function approvalKinds(ctx: RequestContext): { subjectType: string; label: string; settingsHere: boolean }[] {
  ownerOrThrow(ctx)
  return [...SUBJECTS.values()].map((s) => ({ subjectType: s.type, label: s.label, settingsHere: !s.ownSettings }))
}

/** Everything an owner sets for one kind of item: its stages (from the app), who reviews each, and which teams use each. Nothing is written. Owners only. */
export async function approvalSettings(db: Queryable, ctx: RequestContext, subjectType: string): Promise<ApprovalSettings> {
  ownerOrThrow(ctx)
  const subject = subjectFor(subjectType)
  if (subject.ownSettings) throw new SettingsElsewhere()
  const saved = await loadWorkflow(db, ctx.workspaceId, subjectType)
  // The app's workflow as it is in code: a saved copy catches up on the next change (syncWorkflowFromCode), and reading writes nothing.
  const workflow = subject.workflow ?? saved
  if (!workflow) throw new WorkflowNotFound()
  const reviewers = saved
    ? (
        await db.query(
          `select s.key, r.team_id, r.role, r.user_id from core.approval_reviewers r join core.approval_workflow_stages s on s.id = r.stage_id where s.workflow_id = $1 order by r.created_at, r.id`,
          [saved.id],
        )
      ).rows
    : []
  const off = saved
    ? (await db.query(`select s.key, t.team_id from core.approval_stage_teams t join core.approval_workflow_stages s on s.id = t.stage_id where s.workflow_id = $1 and not t.used`, [saved.id])).rows
    : []
  const teams = (await db.query(`select id, name from core.teams where workspace_id = $1 order by is_default desc, lower(name)`, [ctx.workspaceId])).rows
  const people = (
    await db.query(
      `select u.id, u.email, u.display_name, coalesce(m.is_external, false) as external, coalesce(m.reviewing_unavailable, false) as away
         from core.memberships m join core.users u on u.id = m.user_id where m.workspace_id = $1 order by lower(u.display_name), lower(u.email)`,
      [ctx.workspaceId],
    )
  ).rows
  return {
    subjectType,
    label: subject.label,
    saved: !!saved,
    version: saved?.version ?? null,
    decidedBy: workflow.decidedBy,
    inOrder: workflow.inOrder,
    stages: workflow.stages.map((st) => {
      const mine = reviewers.filter((r) => r.key === st.key)
      const scopes = [...new Set(mine.map((r) => (r.team_id as string | null) ?? null))].sort((a, b) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b)))
      return {
        key: st.key,
        name: st.name,
        needs: st.needs,
        isFinal: st.isFinal,
        answers: st.answers.map((a) => a.label),
        reviewers: scopes.map((teamId) => ({
          teamId,
          approvers: mine.filter((r) => (r.team_id ?? null) === teamId && r.role === 'primary').map((r) => r.user_id as string),
          backups: mine.filter((r) => (r.team_id ?? null) === teamId && r.role === 'alternate').map((r) => r.user_id as string),
        })),
        notUsedBy: off.filter((o) => o.key === st.key).map((o) => o.team_id as string),
      }
    }),
    teams: teams.map((t) => ({ id: t.id as string, name: t.name as string })),
    people: people.map((p) => ({ userId: p.id, name: p.display_name, email: p.email, external: !!p.external, away: !!p.away })),
  }
}

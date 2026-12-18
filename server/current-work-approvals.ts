// Harmonic Current work, slice 7: production approval and gallery approval of a final version (David's decisions, 2026-12-16).
//
//   Two kinds     production ("Is this design approved for this release?", product managers) and gallery ("Should this become a team-wide, reusable
//                 pattern?", design leadership). Independent: one never implies the other. Both run on the shared approvals service, one stage each,
//                 workspace-wide approvers and backups set in Settings, User Access. Asked for and answered on the design's page in Current work, so a
//                 team that uses Harmonic without Signal Flow's research and launches has everything it needs there.
//   Final only    only a final version can be asked for; a version with an open or approved request cannot be unflagged. Asking for a newer version
//                 withdraws the design's open request of that kind on an older one (one open request per design and kind).
//   Own ask       the person who asked does not approve it while another approver or backup could (as for rules moved to enforce).
//   Gallery       a gallery approval adds the design to the Prototype gallery, pointing at that exact version; a later gallery approval of the same
//                 design moves its entry to the newer version, in the same transaction (audited), never silently.
//   Required      production approval is optional by default (David, 2026-12-16); the workspace setting arrives with slice 9, the first thing it gates.
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import {
  decideApproval,
  latestApprovalRequestFor,
  openApprovalRequest,
  registerApprovalSubject,
  withdrawApprovalRequest,
  type ApprovalRequestRow,
  type ApprovalView,
} from './approvals.js'
import type { Outcome, WorkflowInput } from './approval-rules.js'
import { CurrentWorkNotFound, CurrentWorkRefused } from './current-work.js'
import { T } from '../shared/terms.mjs'
import { refusalText, versionGaps } from './design-gate.js'

export const WORK_KINDS = ['production', 'gallery'] as const
export type WorkApprovalKind = (typeof WORK_KINDS)[number]
export const WORK_SUBJECT: Record<WorkApprovalKind, string> = { production: 'work_production', gallery: 'work_gallery' }
const STAGE: Record<WorkApprovalKind, { key: string; name: string }> = {
  production: { key: 'product', name: 'Product' },
  gallery: { key: 'design_leadership', name: 'Design leadership' },
}
const LABEL: Record<WorkApprovalKind, string> = { production: 'Production approval', gallery: 'Gallery approval' }
export const isWorkKind = (v: string): v is WorkApprovalKind => (WORK_KINDS as readonly string[]).includes(v)

const ANSWERS: WorkflowInput['stages'][number]['answers'] = [
  { outcome: 'approve', label: 'Approve', needsReason: false },
  { outcome: 'request_changes', label: 'Request changes', needsReason: true },
  { outcome: 'reject', label: 'Reject', needsReason: true },
]
const workflow = (kind: WorkApprovalKind): WorkflowInput => ({
  name: LABEL[kind],
  decidedBy: 'every_stage',
  inOrder: false,
  stages: [{ key: STAGE[kind].key, name: STAGE[kind].name, needs: 'any', isFinal: false, answers: ANSWERS }],
})

const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

/** The app address of a version's approval (emails, the bell, the Approvals page): the client finds the design and opens its panel. */
export const approvalPath = (versionId: string, kind: WorkApprovalKind) => `/timbre/work/versions/${versionId}?panel=${kind}`

/** Gallery approval approved: the design's gallery entry points at this version (added the first time, moved after). Runs in the closing transaction. */
async function intoGallery(tx: Queryable, ctx: RequestContext, request: ApprovalRequestRow): Promise<void> {
  const v = (
    await tx.query(
      `select v.id, v.number, d.id as design_id, d.name, d.owner_id from core.work_versions v join core.work_designs d on d.id = v.design_id where v.workspace_id = $1 and v.id = $2`,
      [ctx.workspaceId, request.subjectId],
    )
  ).rows[0]
  if (!v) return
  const entry = (
    await tx.query(
      `select p.id, p.work_version_id, w.number from core.timbre_prototypes p join core.work_versions w on w.id = p.work_version_id
        where p.workspace_id = $1 and w.design_id = $2 order by p.created_at limit 1 for update of p`,
      [ctx.workspaceId, v.design_id],
    )
  ).rows[0]
  if (entry) {
    if (entry.work_version_id === v.id) return
    await tx.query('update core.timbre_prototypes set work_version_id = $3, updated_at = now() where workspace_id = $1 and id = $2', [ctx.workspaceId, entry.id, v.id])
    await audit(tx, ctx, 'core.timbre_prototypes', entry.id, 'moved', { title: v.name, from: entry.number, to: v.number })
    return
  }
  const id = (
    await tx.query(
      `insert into core.timbre_prototypes (workspace_id, title, url, status, owner_id, created_by, work_version_id) values ($1, $2, null, 'chosen', $3, $4, $5) returning id`,
      [ctx.workspaceId, v.name, v.owner_id ?? request.requestedBy, request.requestedBy ?? ctx.userId, v.id],
    )
  ).rows[0].id as string
  await audit(tx, ctx, 'core.timbre_prototypes', id, 'added', { title: v.name, version: v.number, automatic: true })
}

for (const kind of WORK_KINDS) {
  registerApprovalSubject({
    type: WORK_SUBJECT[kind],
    label: kind === 'production' ? 'Design for production' : 'Design for the gallery',
    workflow: workflow(kind),
    path: (request) => approvalPath(request.subjectId, kind),
    onClosed: kind === 'gallery' ? async (tx, ctx, request) => { if (request.status === 'approved') await intoGallery(tx, ctx, request) } : undefined,
  })
}

type Version = { id: string; number: number; design_id: string; name: string; final_at: string | null }
async function versionOf(db: Queryable, ctx: RequestContext, versionId: string): Promise<Version> {
  const v = (
    await db.query(
      `select v.id, v.number, v.design_id, v.final_at, d.name from core.work_versions v join core.work_designs d on d.id = v.design_id where v.workspace_id = $1 and v.id = $2`,
      [ctx.workspaceId, versionId],
    )
  ).rows[0] as Version | undefined
  if (!v) throw new CurrentWorkNotFound()
  return v
}

/** Whether the workspace has an approver for the kind's stage. Read from the tables, since anyone who may ask should know, not only owners. */
async function covered(db: Queryable, ctx: RequestContext, kind: WorkApprovalKind): Promise<boolean> {
  const r = await db.query(
    `select 1 from core.approval_reviewers r join core.approval_workflow_stages s on s.id = r.stage_id join core.approval_workflows w on w.id = s.workflow_id
      where w.workspace_id = $1 and w.subject_type = $2 and s.key = $3 and r.team_id is null and r.role = 'primary' limit 1`,
    [ctx.workspaceId, WORK_SUBJECT[kind], STAGE[kind].key],
  )
  return r.rows.length > 0
}

const requestsOn = async (db: Queryable, ctx: RequestContext, versionIds: string[]) =>
  (
    await db.query(
      `select id, subject_type, subject_id, status from core.approval_requests where workspace_id = $1 and subject_type = any($2::text[]) and subject_id = any($3::text[]) order by created_at`,
      [ctx.workspaceId, Object.values(WORK_SUBJECT), versionIds],
    )
  ).rows as { id: string; subject_type: string; subject_id: string; status: string }[]

const kindOf = (subjectType: string): WorkApprovalKind => (subjectType === WORK_SUBJECT.gallery ? 'gallery' : 'production')

/** Asks for one kind of approval of a final version. Returns the design's id. */
export async function askApproval(db: Db, ctx: RequestContext, versionId: string, kind: WorkApprovalKind): Promise<{ designId: string; requestId: string }> {
  const v = await versionOf(db, ctx, versionId)
  if (!v.final_at) throw new CurrentWorkRefused(`Mark version ${v.number} final first: only a final version can be sent for ${LABEL[kind].toLowerCase()}.`, 'not_final')
  // Nothing with a gap is promoted (2026-12-18): a Block stops both kinds; a Warn may go to production but never into the gallery, which holds only what Harmonic recommends.
  const gate = await versionGaps(db, ctx, versionId)
  if (!gate.checked) throw new CurrentWorkRefused(`Version ${v.number} has not been checked yet. Run its check first, so its gaps are known before it is sent for ${LABEL[kind].toLowerCase()}.`, 'not_checked')
  const stopping = gate.gaps.filter((g) => kind === 'gallery' || g.flag === 'block')
  if (stopping.length) {
    const what = kind === 'gallery' ? 'The gallery holds only designs with no gaps' : 'A Block stops a design going to production'
    throw new CurrentWorkRefused(`${what}. Version ${v.number} still has:\n${refusalText(stopping)}\nFix these, publish a new version and check it, then ask again.`, 'has_gaps', undefined, 422, { gaps: stopping })
  }
  if (!(await covered(db, ctx, kind))) {
    throw new CurrentWorkRefused(`Nobody approves ${STAGE[kind].name} yet. An owner chooses ${T.a('approver')} in Settings, under User Access.`, 'reviewers_missing')
  }
  const mine = await requestsOn(db, ctx, [versionId])
  if (mine.some((r) => r.subject_type === WORK_SUBJECT[kind] && r.status === 'approved')) throw new CurrentWorkRefused(`Version ${v.number} already has ${LABEL[kind].toLowerCase()}.`, 'already_approved', undefined, 409)
  if (mine.some((r) => r.subject_type === WORK_SUBJECT[kind] && r.status === 'open')) throw new CurrentWorkRefused(`Version ${v.number} is already waiting for ${LABEL[kind].toLowerCase()}.`, 'already_asked', undefined, 409)
  // One open request per design and kind: asking for a newer version replaces the request on an older one.
  const others = (
    await db.query(
      `select r.id from core.approval_requests r join core.work_versions v on v.id::text = r.subject_id
        where r.workspace_id = $1 and r.subject_type = $2 and r.status = 'open' and v.design_id = $3 and v.id <> $4`,
      [ctx.workspaceId, WORK_SUBJECT[kind], v.design_id, versionId],
    )
  ).rows
  for (const o of others) await withdrawApprovalRequest(db, ctx, o.id, { byApp: true })
  const requestId = await openApprovalRequest(db, ctx, { subjectType: WORK_SUBJECT[kind], subjectId: versionId, subjectVersion: versionId, title: `${v.name}, version ${v.number}`, teamId: null })
  await db.transaction((tx) => audit(tx, ctx, 'core.work_designs', v.design_id, 'approval_asked', { kind, version: v.number }))
  return { designId: v.design_id, requestId }
}

async function openRequest(db: Queryable, ctx: RequestContext, versionId: string, kind: WorkApprovalKind): Promise<{ version: Version; view: ApprovalView }> {
  const version = await versionOf(db, ctx, versionId)
  const view = await latestApprovalRequestFor(db, ctx, WORK_SUBJECT[kind], versionId)
  if (!view || view.status !== 'open') throw new CurrentWorkRefused(`Version ${version.number} is not waiting for ${LABEL[kind].toLowerCase()}.`, 'not_open', undefined, 409)
  return { version, view }
}

/** The person who asked does not answer while another approver or backup could; when they are the only one, they may. */
function ownAskBlocked(view: ApprovalView, userId: string | null | undefined): boolean {
  if (!userId || view.requestedBy !== userId) return false
  const stage = view.standing.stages[0]
  return [...(stage?.reviewers.primary ?? []), ...(stage?.reviewers.alternate ?? [])].some((id) => id !== userId)
}

export async function answerApproval(db: Db, ctx: RequestContext, versionId: string, kind: WorkApprovalKind, outcome: Outcome, reason: string): Promise<{ designId: string; status: string; requestId: string }> {
  const { version, view } = await openRequest(db, ctx, versionId, kind)
  if (ownAskBlocked(view, ctx.userId)) throw new CurrentWorkRefused(`You asked for this, so another ${STAGE[kind].name} ${T.approver} or ${T.backup} answers it.`, 'own_request', undefined, 409)
  const after = await decideApproval(db, ctx, view.id, STAGE[kind].key, { outcome, reason })
  return { designId: version.design_id, status: after.status, requestId: view.id }
}

export async function withdrawApproval(db: Db, ctx: RequestContext, versionId: string, kind: WorkApprovalKind): Promise<{ designId: string }> {
  const { version, view } = await openRequest(db, ctx, versionId, kind)
  await withdrawApprovalRequest(db, ctx, view.id)
  return { designId: version.design_id }
}

/** Refuses to clear a version's final flag while it is waiting for, or has, either approval. Runs inside unmarkFinal's transaction. */
export async function assertNoApproval(tx: Queryable, ctx: RequestContext, versionId: string, number: number): Promise<void> {
  const rs = (await requestsOn(tx, ctx, [versionId])).filter((r) => r.status === 'open' || r.status === 'approved')
  if (!rs.length) return
  const approved = rs.find((r) => r.status === 'approved')
  if (approved) throw new CurrentWorkRefused(`Version ${number} has ${LABEL[kindOf(approved.subject_type)].toLowerCase()}, so it stays final.`, 'final_approved', undefined, 409)
  throw new CurrentWorkRefused(`Version ${number} is waiting for ${LABEL[kindOf(rs[0].subject_type)].toLowerCase()}. Withdraw the request first.`, 'final_in_review', undefined, 409)
}

export type WorkApproval = {
  requestId: string
  status: 'open' | 'approved' | 'rejected' | 'withdrawn'
  /** Where its one stage stands: open, approved, changes_requested, rejected, or unassigned (nobody approves it now). */
  state: string
  askedBy: string | null
  askedAt: string
  closedAt: string | null
  /** Who may answer it (approvers, then backups), without the caller when they asked and someone else can. */
  approvers: string[]
  backups: string[]
  answers: { by: string; answer: string; reason: string; at: string }[]
  canAnswer: boolean
  canWithdraw: boolean
}
export type VersionApprovals = Record<WorkApprovalKind, WorkApproval | null>

/** Each version's latest request of each kind (open first), as the design page shows them. Versions never asked for have both null. */
export async function approvalsOf(db: Queryable, ctx: RequestContext, versionIds: string[]): Promise<Map<string, VersionApprovals>> {
  const out = new Map<string, VersionApprovals>()
  if (!versionIds.length) return out
  const asked = new Set((await requestsOn(db, ctx, versionIds)).map((r) => `${r.subject_type}|${r.subject_id}`))
  const names = new Map<string, string>()
  for (const versionId of versionIds) {
    const entry: VersionApprovals = { production: null, gallery: null }
    for (const kind of WORK_KINDS) {
      if (!asked.has(`${WORK_SUBJECT[kind]}|${versionId}`)) continue
      const view = await latestApprovalRequestFor(db, ctx, WORK_SUBJECT[kind], versionId)
      if (!view) continue
      if (view.requestedBy && !names.has(view.requestedBy)) {
        const u = (await db.query('select display_name, email from core.users where id = $1', [view.requestedBy])).rows[0]
        names.set(view.requestedBy, u?.display_name ?? u?.email ?? 'Someone')
      }
      entry[kind] = shapeView(ctx, view, view.requestedBy ? (names.get(view.requestedBy) ?? null) : null)
    }
    out.set(versionId, entry)
  }
  return out
}

function shapeView(ctx: RequestContext, view: ApprovalView, askedBy: string | null): WorkApproval {
  const stage = view.standing.stages[0]
  const blocked = ownAskBlocked(view, ctx.userId)
  const name = (id: string) => view.people[id] ?? 'Someone'
  const keep = (id: string) => !(blocked && id === ctx.userId)
  const label = (outcome: string) => view.rules.stages[0]?.answers.find((a) => a.outcome === outcome)?.label ?? outcome
  return {
    requestId: view.id,
    status: view.status,
    state: stage?.state ?? 'open',
    askedBy,
    askedAt: view.createdAt,
    closedAt: view.closedAt,
    approvers: (stage?.reviewers.primary ?? []).filter(keep).map(name),
    backups: (stage?.reviewers.alternate ?? []).filter(keep).map(name),
    answers: view.history.map((d) => ({ by: d.userName, answer: label(d.outcome), reason: d.reason, at: d.createdAt })),
    canAnswer: view.status === 'open' && view.canAnswer.length > 0 && !blocked,
    canWithdraw: view.status === 'open' && !ctx.anonymous && !ctx.external && (ctx.role === 'owner' || view.requestedBy === ctx.userId),
  }
}

/** The design a version belongs to, for the app's approval links (the request names the version, the page is the design's). */
export async function versionPlace(db: Queryable, ctx: RequestContext, versionId: string): Promise<{ designId: string; number: number }> {
  const v = await versionOf(db, ctx, versionId)
  return { designId: v.design_id, number: v.number }
}

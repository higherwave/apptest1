// Harmonic on the shared approvals service (slice A5): every design system release goes through approval (David, 2026-12-08). An owner asks; the Design,
// Engineering and Accessibility stages are all asked at once, each answered by one of its approvers or backups; the version is written by itself on the
// last approval. A restore of an older version is asked for the same way. What is asked for is a proposal (core.timbre_proposals): the layer to release.
// While a release is being approved, an edit to the draft updates the proposal and reopens every stage; an edit that puts the draft back to the released
// version withdraws the request, since there is nothing left to release. Only one proposal is open at a time.
import { createHash } from 'node:crypto'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import {
  approvalSettings,
  latestApprovalRequestFor,
  openApprovalRequest,
  registerApprovalSubject,
  setApprovalSubjectVersion,
  withdrawApprovalRequest,
  type ApprovalRequestRow,
  type ApprovalView,
} from './approvals.js'
import { diffOverrides } from './timbre-core.js'
import { draftOverrides, latestVersion, overridesOf, releaseBlockers, same, TimbreRefused, writeVersion } from './timbre.js'
import type { WorkflowInput } from './approval-rules.js'

export const DS_SUBJECT = 'design_system_version'

const ANSWERS: WorkflowInput['stages'][number]['answers'] = [
  { outcome: 'approve', label: 'Approve', needsReason: false },
  { outcome: 'request_changes', label: 'Request changes', needsReason: true },
  { outcome: 'reject', label: 'Reject', needsReason: true },
]
export const DS_WORKFLOW: WorkflowInput = {
  name: 'Design system version',
  decidedBy: 'every_stage',
  inOrder: false,
  stages: [
    { key: 'design', name: 'Design', needs: 'any', isFinal: false, answers: ANSWERS },
    { key: 'engineering', name: 'Engineering', needs: 'any', isFinal: false, answers: ANSWERS },
    { key: 'accessibility', name: 'Accessibility', needs: 'any', isFinal: false, answers: ANSWERS },
  ],
}

type Proposal = { id: string; overrides: Record<string, string>; note: string | null; restoredFrom: number | null; createdBy: string | null; releasedNumber: number | null }
const toProposal = (r: Record<string, any>): Proposal => ({
  id: r.id, overrides: r.overrides ?? {}, note: r.note ?? null, restoredFrom: r.restored_from ?? null, createdBy: r.created_by ?? null, releasedNumber: r.released_number ?? null,
})
async function proposal(db: Queryable, workspaceId: string, id: string): Promise<Proposal | null> {
  const r = (await db.query(`select * from core.timbre_proposals where workspace_id = $1 and id = $2`, [workspaceId, id])).rows[0]
  return r ? toProposal(r) : null
}

/** The item version: the layer itself, so any change to it is a new version (and reopens every stage). */
export const layerVersion = (overrides: Record<string, string>) => createHash('sha256').update(JSON.stringify(Object.entries(overrides).sort())).digest('hex').slice(0, 16)

registerApprovalSubject({
  type: DS_SUBJECT,
  label: 'Design system version',
  workflow: DS_WORKFLOW,
  path: () => '/timbre/system?panel=approval',
  // The last approval releases it: the version is written in the same transaction, as the person who asked.
  onClosed: async (tx: Queryable, ctx: RequestContext, request: ApprovalRequestRow) => {
    if (request.status !== 'approved') return
    const p = await proposal(tx, ctx.workspaceId, request.subjectId)
    if (!p) return
    const latest = await latestVersion(tx, ctx.workspaceId)
    if (latest && same(p.overrides, latest.overrides)) return
    const asker: RequestContext = { ...ctx, userId: p.createdBy ?? ctx.userId }
    const number = await writeVersion(tx, asker, p.overrides, p.note, p.restoredFrom)
    await tx.query(`update core.timbre_proposals set released_number = $2, updated_at = now() where id = $1`, [p.id, number])
    if (p.restoredFrom !== null) {
      // A restore also puts the draft back to that version, as a direct restore did.
      await tx.query(`delete from core.timbre_overrides where workspace_id = $1`, [ctx.workspaceId])
      for (const [item, value] of Object.entries(p.overrides)) {
        await tx.query(`insert into core.timbre_overrides (workspace_id, item, value, updated_by) values ($1, $2, $3, $4)`, [ctx.workspaceId, item, value, asker.userId])
      }
    }
  },
})

export async function openProposalId(db: Queryable, workspaceId: string): Promise<string | null> {
  return ((await db.query(`select subject_id from core.approval_requests where workspace_id = $1 and subject_type = $2 and status = 'open' limit 1`, [workspaceId, DS_SUBJECT])).rows[0]?.subject_id as string | undefined) ?? null
}

/** Refuses to ask while any stage has nobody to approve it, naming the stages, so a request can never wait on nobody. */
async function assertCovered(db: Queryable, ctx: RequestContext): Promise<void> {
  const settings = await approvalSettings(db, ctx, DS_SUBJECT)
  const missing = settings.stages.filter((s) => !s.reviewers.some((r) => r.teamId === null && r.approvers.length)).map((s) => s.name)
  if (missing.length) throw new TimbreRefused(`Choose who approves ${missing.join(', ')} first, in Settings, under User Access.`, 'reviewers_missing', undefined, { stages: missing })
}

async function ask(db: Db, ctx: RequestContext, overrides: Record<string, string>, note: string | null, restoredFrom: number | null): Promise<string> {
  if (await openProposalId(db, ctx.workspaceId)) throw new TimbreRefused('A version is already waiting for approval. Withdraw it first to ask for another.', 'already_asked')
  const latest = await latestVersion(db, ctx.workspaceId)
  if (latest ? same(overrides, latest.overrides) : Object.keys(overrides).length === 0) throw new TimbreRefused(restoredFrom ? `The latest version already matches version ${restoredFrom}.` : 'There is nothing new to release.', 'nothing_to_release')
  const blockers = releaseBlockers(overrides)
  if (blockers.length) throw new TimbreRefused(blockers[0], 'release_blocked', undefined, { blockers })
  await assertCovered(db, ctx)
  const id = (
    await db.query(`insert into core.timbre_proposals (workspace_id, overrides, note, restored_from, created_by) values ($1, $2::jsonb, $3, $4, $5) returning id`, [
      ctx.workspaceId, JSON.stringify(overrides), note, restoredFrom, ctx.userId,
    ])
  ).rows[0].id as string
  const next = (latest?.number ?? 0) + 1
  try {
    await openApprovalRequest(db, ctx, { subjectType: DS_SUBJECT, subjectId: id, subjectVersion: layerVersion(overrides), title: restoredFrom ? `Version ${next} (restores version ${restoredFrom})` : `Version ${next}`, teamId: null })
  } catch (err) {
    await db.query(`delete from core.timbre_proposals where id = $1`, [id])
    throw err
  }
  return id
}

/** An owner asks for the draft to be released. */
export const askToRelease = async (db: Db, ctx: RequestContext, note: string | null) => ask(db, ctx, await draftOverrides(db, ctx.workspaceId), note, null)

/** An owner asks for an older version to be brought back (as a new version). */
export const askToRestore = async (db: Db, ctx: RequestContext, n: number) => ask(db, ctx, await overridesOf(db, ctx.workspaceId, n), `Restored from version ${n}`, n)

/**
 * After any edit to the draft: an open release proposal follows it (every stage reopens on the new layer); a draft back to the released version withdraws
 * the request. A restore proposal does not follow the draft. Returns what happened, for the caller's messages.
 */
export async function followDraft(db: Db, ctx: RequestContext): Promise<'none' | 'updated' | 'withdrawn'> {
  const id = await openProposalId(db, ctx.workspaceId)
  const p = id ? await proposal(db, ctx.workspaceId, id) : null
  if (!p || p.restoredFrom !== null) return 'none'
  const draft = await draftOverrides(db, ctx.workspaceId)
  if (same(draft, p.overrides)) return 'none'
  const latest = await latestVersion(db, ctx.workspaceId)
  if (latest ? same(draft, latest.overrides) : Object.keys(draft).length === 0) {
    const view = await latestApprovalRequestFor(db, ctx, DS_SUBJECT, p.id)
    if (view) await withdrawApprovalRequest(db, ctx, view.id, { byApp: true })
    return 'withdrawn'
  }
  await db.query(`update core.timbre_proposals set overrides = $2::jsonb, updated_at = now() where id = $1`, [p.id, JSON.stringify(draft)])
  await setApprovalSubjectVersion(db, ctx, DS_SUBJECT, p.id, layerVersion(draft))
  return 'updated'
}

export type TimbreApproval = {
  requestId: string
  status: ApprovalView['status']
  title: string
  note: string | null
  restoredFrom: number | null
  releasedNumber: number | null
  askedBy: string | null
  askedAt: string
  closedAt: string | null
  /** While open: how many items it changes from the released version. */
  changes: number | null
  stages: { key: string; name: string; state: string; reopened: boolean; approvers: string[]; backups: string[] }[]
  /** Every answer, oldest first; `stale` when given on an earlier layer. */
  history: { id: string; stage: string; by: string; answer: string; reason: string; at: string; stale: boolean }[]
  canAnswer: string[]
  canWithdraw: boolean
}

/** The open request for a design system version, else the latest one, as the design system page shows it; null when none was ever asked. */
export async function currentApproval(db: Queryable, ctx: RequestContext): Promise<TimbreApproval | null> {
  const r = (
    await db.query(`select subject_id from core.approval_requests where workspace_id = $1 and subject_type = $2 order by (status = 'open') desc, created_at desc limit 1`, [ctx.workspaceId, DS_SUBJECT])
  ).rows[0]
  if (!r) return null
  const view = await latestApprovalRequestFor(db, ctx, DS_SUBJECT, r.subject_id)
  const p = await proposal(db, ctx.workspaceId, r.subject_id)
  if (!view || !p) return null
  const latest = await latestVersion(db, ctx.workspaceId)
  const name = (id: string | null) => (id ? (view.people[id] ?? 'Someone') : 'Someone')
  const label = (stage: string, outcome: string) => view.rules.stages.find((s) => s.key === stage)?.answers.find((a) => a.outcome === outcome)?.label ?? outcome
  const asker = p.createdBy ? ((await db.query(`select display_name from core.users where id = $1`, [p.createdBy])).rows[0]?.display_name as string | undefined) ?? null : null
  return {
    requestId: view.id,
    status: view.status,
    title: view.title,
    note: p.note,
    restoredFrom: p.restoredFrom,
    releasedNumber: p.releasedNumber,
    askedBy: asker,
    askedAt: view.createdAt,
    closedAt: view.closedAt,
    changes: view.status === 'open' ? diffOverrides(latest?.overrides ?? {}, p.overrides).length : null,
    stages: view.standing.stages.map((s) => ({ key: s.key, name: s.name, state: s.state, reopened: s.reopened, approvers: s.reviewers.primary.map(name), backups: s.reviewers.alternate.map(name) })),
    history: view.history.map((d) => ({ id: d.id, stage: view.standing.stages.find((s) => s.key === d.stageKey)?.name ?? d.stageKey, by: d.userName, answer: label(d.stageKey, d.outcome), reason: d.reason, at: d.createdAt, stale: d.stale })),
    canAnswer: view.canAnswer,
    canWithdraw: view.status === 'open' && !ctx.anonymous && (ctx.role === 'owner' || view.requestedBy === ctx.userId),
  }
}

/** For each released version that went through approval: who approved each stage, on the layer that was released. */
export async function versionApprovals(db: Queryable, ctx: RequestContext): Promise<Map<number, { stage: string; by: string; at: string }[]>> {
  const rows = (
    await db.query(
      `select p.released_number, d.stage_key, d.user_name, d.created_at
         from core.timbre_proposals p
         join core.approval_requests r on r.workspace_id = p.workspace_id and r.subject_type = $2 and r.subject_id = p.id::text
         join core.approval_decisions d on d.request_id = r.id and d.subject_version = r.subject_version and d.outcome = 'approve'
        where p.workspace_id = $1 and p.released_number is not null
        order by d.created_at`,
      [ctx.workspaceId, DS_SUBJECT],
    )
  ).rows
  const name = new Map(DS_WORKFLOW.stages.map((s) => [s.key, s.name]))
  const out = new Map<number, { stage: string; by: string; at: string }[]>()
  for (const r of rows) {
    const n = Number(r.released_number)
    // The latest approval per stage is the one that counted.
    const list = (out.get(n) ?? []).filter((x) => x.stage !== (name.get(r.stage_key) ?? r.stage_key))
    list.push({ stage: name.get(r.stage_key) ?? r.stage_key, by: r.user_name, at: new Date(r.created_at).toISOString() })
    out.set(n, list)
  }
  return out
}

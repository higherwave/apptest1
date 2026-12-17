// Harmonic Current work, slice 9b: handing a final version off to engineering (David's decisions, 2026-12-16).
//
//   How       the pull request is opened from the customer's own machine: `design-rules handoff <version id>` run in their repo pulls the final
//             version here (the bundle below), writes a branch, pushes it and opens the pull request with their own git and GitHub login.
//             Harmonic holds no GitHub credential. The command tells Harmonic the branch and pull request afterwards (recordHandoff).
//   What      the version's built files and its React source, and the facts a README needs (design system version, check, requirements).
//   Who/when  an owner or editor (a publish token stands for one) and only a FINAL version. When the workspace's setting
//             `production_required` is on (off by default), also only a version with an approved production request on that exact version.
//   Record    pulling the files out and the handoff itself are audited; the design page lists each version's handoffs.
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { sourceKey, storeKey, type FileStore } from './current-work-store.js'
import { CurrentWorkNotFound, CurrentWorkRefused } from './current-work.js'
import { requirementsOf } from './current-work-final.js'

const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

export type WorkSettings = { productionRequired: boolean }

export async function workSettings(db: Queryable, workspaceId: string): Promise<WorkSettings> {
  const r = (await db.query('select production_required from core.work_settings where workspace_id = $1', [workspaceId])).rows[0]
  return { productionRequired: !!r?.production_required }
}

/** Owners only. The audit verb says which way it went, so the log reads plainly. */
export async function setProductionRequired(db: Db, ctx: RequestContext, on: boolean): Promise<WorkSettings> {
  if (ctx.anonymous || ctx.external || ctx.role !== 'owner') throw new CurrentWorkRefused('Only a workspace owner can change this.', 'owner_only', undefined, 409)
  await db.transaction(async (tx) => {
    const before = await workSettings(tx, ctx.workspaceId)
    await tx.query(
      `insert into core.work_settings (workspace_id, production_required, updated_by) values ($1, $2, $3)
       on conflict (workspace_id) do update set production_required = $2, updated_by = $3, updated_at = now()`,
      [ctx.workspaceId, on, ctx.userId],
    )
    if (before.productionRequired !== on) await audit(tx, ctx, 'core.work_settings', ctx.workspaceId, on ? 'handoff_rule_on' : 'handoff_rule_off', {})
  })
  return { productionRequired: on }
}

export type Handoff = { at: string; by: string | null; branch: string; pullRequest: string | null }
export type HandoffState = {
  /** Whether Hand off is offered now, and if not why (in words for the person). */
  ready: boolean
  reason: string | null
  /** Each time the command reported a handoff of this version, newest first. */
  done: Handoff[]
}

type Basis = { final: boolean; production: string | null }
/** The one rule for whether a version can be handed off. `production` is the status of the version's latest production request, or null. */
export function handoffRule(basis: Basis, productionRequired: boolean, number: number): { ready: boolean; reason: string | null; code: 'not_final' | 'production_not_approved' | null } {
  if (!basis.final) return { ready: false, code: 'not_final', reason: `Only a final version can be handed off. Mark version ${number} final first.` }
  if (productionRequired && basis.production !== 'approved') {
    return { ready: false, code: 'production_not_approved', reason: `This workspace hands off only versions with an approved production request. Version ${number} has ${basis.production === 'open' ? 'one waiting' : 'none approved'}.` }
  }
  return { ready: true, code: null, reason: null }
}

/** Handoffs recorded for these versions, newest first, from the audit log (the command's own report; nothing else writes them). */
export async function handoffsOf(db: Queryable, workspaceId: string, designId: string): Promise<Map<string, Handoff[]>> {
  const rows = (
    await db.query(
      `select a.created_at, a.after, coalesce(u.display_name, u.email) as who from core.audit_log a left join core.users u on u.id = a.actor_id
        where a.workspace_id = $1 and a.entity = 'core.work_designs' and a.entity_id = $2 and a.verb = 'handed_off' order by a.created_at desc, a.id`,
      [workspaceId, designId],
    )
  ).rows
  const out = new Map<string, Handoff[]>()
  for (const r of rows) {
    const a = (typeof r.after === 'string' ? JSON.parse(r.after) : r.after) as { versionId?: string; branch?: string; pullRequest?: string | null; pushed?: boolean }
    if (!a.versionId || !a.branch || a.pushed === false) continue
    const list = out.get(a.versionId) ?? []
    list.push({ at: new Date(r.created_at as string).toISOString(), by: (r.who as string | null) ?? null, branch: a.branch, pullRequest: a.pullRequest ?? null })
    out.set(a.versionId, list)
  }
  return out
}

async function latestProduction(db: Queryable, workspaceId: string, versionId: string): Promise<string | null> {
  const r = (await db.query(`select status from core.approval_requests where workspace_id = $1 and subject_type = 'work_production' and subject_id = $2 order by created_at desc limit 1`, [workspaceId, versionId])).rows[0]
  return (r?.status as string | undefined) ?? null
}

async function assertReady(db: Queryable, ctx: RequestContext, versionId: string) {
  const v = (await db.query('select v.id, v.number, v.final_at, v.harmonic_version, v.note, v.files, v.source, v.design_id, d.name from core.work_versions v join core.work_designs d on d.id = v.design_id where v.workspace_id = $1 and v.id = $2', [ctx.workspaceId, versionId])).rows[0]
  if (!v) throw new CurrentWorkNotFound()
  const rule = handoffRule({ final: !!v.final_at, production: await latestProduction(db, ctx.workspaceId, versionId) }, (await workSettings(db, ctx.workspaceId)).productionRequired, v.number)
  if (!rule.ready) throw new CurrentWorkRefused(rule.reason!, rule.code!, undefined, 409)
  return v
}

export type HandoffBundle = {
  design: { id: string; name: string }
  version: { id: string; number: number; harmonicVersion: number | null; note: string | null }
  check: { score: number; errors: number; warnings: number } | null
  requirements: { title: string }[]
  files: { path: string; base64: string }[]
  source: { path: string; base64: string }[]
}

const list = (v: unknown) => ((typeof v === 'string' ? JSON.parse(v) : v) ?? []) as { path: string }[]

/** What the command writes into the customer's repo. Audited: files leave Harmonic. */
export async function handoffBundle(db: Db, store: FileStore, ctx: RequestContext, versionId: string): Promise<HandoffBundle> {
  const v = await assertReady(db, ctx, versionId)
  const read = async (files: { path: string }[], key: (path: string) => string) => {
    const out: { path: string; base64: string }[] = []
    for (const f of files) {
      const got = await store.get(key(f.path))
      if (!got) throw new Error('current work: a listed file is missing from the store')
      out.push({ path: f.path, base64: Buffer.from(got.body).toString('base64') })
    }
    return out
  }
  const files = await read(list(v.files), (p) => storeKey(ctx.workspaceId, versionId, p))
  const source = await read(list(v.source), (p) => sourceKey(ctx.workspaceId, versionId, p))
  const check = (await db.query('select check_score, check_errors, check_warnings, checked_at from core.work_versions where id = $1', [versionId])).rows[0]
  const requirements = (await requirementsOf(db, ctx, v.design_id)).byVersion.get(versionId) ?? []
  await db.transaction((tx) => audit(tx, ctx, 'core.work_designs', v.design_id, 'handoff_pulled', { version: v.number, versionId, files: files.length, source: source.length }))
  return {
    design: { id: v.design_id, name: v.name },
    version: { id: versionId, number: v.number, harmonicVersion: v.harmonic_version ?? null, note: v.note ?? null },
    check: check?.checked_at ? { score: check.check_score, errors: check.check_errors, warnings: check.check_warnings } : null,
    requirements: requirements.map((r) => ({ title: r.title })),
    files, source,
  }
}

/** The command's report of where the files went. Needs the same rule to hold (a version cannot become un-final or un-approved mid-handoff, but check anyway). */
export async function recordHandoff(db: Db, ctx: RequestContext, versionId: string, report: { branch: string; pullRequest?: string | null; pushed?: boolean }): Promise<{ designId: string }> {
  const v = await assertReady(db, ctx, versionId)
  await db.transaction((tx) => audit(tx, ctx, 'core.work_designs', v.design_id, 'handed_off', { version: v.number, versionId, branch: report.branch, pullRequest: report.pullRequest ?? null, pushed: report.pushed !== false }))
  return { designId: v.design_id }
}

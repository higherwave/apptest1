// Harmonic Current work, slice 6: final versions, and what follows from them (David's decisions, 2026-12-16).
//
//   Final         a flag per version, set and cleared by owners and editors. A design can have several finals over time; its newest is its current
//                 final. A final version that a requirement uses cannot be unflagged (choose another version there first). Audited; the design's
//                 owner hears when someone else flags it; a reply in the version's Slack thread says so (current-work-slack.ts).
//   Requirements  Signal Flow's Design step chooses a requirement's design from final versions (linkRequirement). The requirement keeps the version
//                 it was given until someone chooses another; the step shows when a newer final exists. Notes stay per requirement in the step.
//   Monitoring    a design's first final adds one watched page that follows the design's newest final (timbre-monitor.ts opens it through a
//                 fresh expiring link on each check, so no link is stored). Skipped when the workspace already watches the most pages it may.
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { CurrentWorkNotFound, CurrentWorkRefused } from './current-work.js'
import { tellOwner } from './current-work-slack.js'
import { MAX_MONITORED, addDarkSibling, darkChecksOn } from './timbre-monitor.js'
import { assertNoApproval } from './current-work-approvals.js'
import { visibleTeamIds } from './teams.js'

export const WORK_MARKED_FINAL = 'work.marked_final'

const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

/** The address a watched Current work page shows: the design's page in the app. What is opened is the newest final version, through a fresh link. */
export const monitorAddress = (designId: string) => `/timbre/work/${designId}`

/** Flags a version final. Returns whether it changed (false when it already was). */
export async function markFinal(db: Db, ctx: RequestContext, versionId: string): Promise<{ designId: string; number: number; changed: boolean }> {
  return db.transaction(async (tx) => {
    const v = (
      await tx.query(
        `select v.design_id, v.number, v.final_at, d.name from core.work_versions v join core.work_designs d on d.id = v.design_id where v.workspace_id = $1 and v.id = $2 for update of v`,
        [ctx.workspaceId, versionId],
      )
    ).rows[0]
    if (!v) throw new CurrentWorkNotFound()
    if (v.final_at) return { designId: v.design_id, number: v.number, changed: false }
    await tx.query('update core.work_versions set final_at = now(), final_by = $2 where id = $1', [versionId, ctx.userId])
    await tx.query('update core.work_designs set updated_at = now() where id = $1', [v.design_id])
    await audit(tx, ctx, 'core.work_designs', v.design_id, 'marked_final', { version: v.number })
    await tellOwner(tx, { workspaceId: ctx.workspaceId, actorId: ctx.userId, actorName: ctx.displayName ?? null, designId: v.design_id, kind: WORK_MARKED_FINAL, key: `work:final:${versionId}`, payload: { version: v.number } })
    // Monitoring follows the design from its first final on (one page, desktop width; Monitoring can add the tablet width by hand).
    const watched = (await tx.query('select count(*)::int as n from core.timbre_monitor_pages where workspace_id = $1', [ctx.workspaceId])).rows[0].n as number
    if (watched < MAX_MONITORED) {
      const page = (
        await tx.query(
          `insert into core.timbre_monitor_pages (workspace_id, name, url, width, created_by, work_design_id) values ($1, $2, $3, 1280, $4, $5) on conflict do nothing returning id`,
          [ctx.workspaceId, v.name, monitorAddress(v.design_id), ctx.userId, v.design_id],
        )
      ).rows[0]
      if (page) await audit(tx, ctx, 'core.timbre_monitor_pages', page.id, 'added', { name: v.name, width: 1280, automatic: true })
      if (page && watched + 1 < MAX_MONITORED && (await darkChecksOn(tx, ctx.workspaceId))) await addDarkSibling(tx, ctx, { name: v.name, url: monitorAddress(v.design_id), width: 1280, workDesignId: v.design_id })
    }
    return { designId: v.design_id, number: v.number, changed: true }
  })
}

/** Clears a version's final flag, unless a requirement uses it or it is waiting for or has an approval. */
export async function unmarkFinal(db: Db, ctx: RequestContext, versionId: string): Promise<{ designId: string }> {
  return db.transaction(async (tx) => {
    const v = (await tx.query('select design_id, number, final_at from core.work_versions where workspace_id = $1 and id = $2 for update', [ctx.workspaceId, versionId])).rows[0]
    if (!v) throw new CurrentWorkNotFound()
    if (!v.final_at) return { designId: v.design_id }
    const used = (await tx.query('select count(*)::int as n from delivery.design_items where workspace_id = $1 and work_version_id = $2', [ctx.workspaceId, versionId])).rows[0].n as number
    if (used > 0) {
      throw new CurrentWorkRefused(
        `Version ${v.number} is the design of ${used === 1 ? 'a requirement' : `${used} requirements`} in Signal Flow. Choose another version there first.`,
        'final_in_use', undefined, 409, { requirements: used },
      )
    }
    // Slice 7: a version waiting for, or holding, production or gallery approval stays final.
    await assertNoApproval(tx, ctx, versionId, v.number)
    await tx.query('update core.work_versions set final_at = null, final_by = null where id = $1', [versionId])
    await audit(tx, ctx, 'core.work_designs', v.design_id, 'unmarked_final', { version: v.number })
    return { designId: v.design_id }
  })
}

export type FinalDesign = {
  id: string; name: string; status: string; owner: string | null
  versions: { id: string; number: number; finalAt: string; harmonicVersion: number | null; note: string | null }[]
}

/** Designs with at least one final version, newest first, for the Design step's chooser. */
export async function listFinals(db: Queryable, ctx: RequestContext): Promise<FinalDesign[]> {
  const rows = (
    await db.query(
      `select d.id, d.name, d.status, coalesce(o.display_name, o.email) as owner, v.id as version_id, v.number, v.final_at, v.harmonic_version, v.note
         from core.work_designs d join core.work_versions v on v.design_id = d.id and v.final_at is not null left join core.users o on o.id = d.owner_id
        where d.workspace_id = $1 order by d.name, v.number desc`,
      [ctx.workspaceId],
    )
  ).rows
  const out = new Map<string, FinalDesign>()
  for (const r of rows) {
    const d: FinalDesign = out.get(r.id) ?? { id: r.id, name: r.name, status: r.status, owner: r.owner ?? null, versions: [] }
    d.versions.push({ id: r.version_id, number: r.number, finalAt: new Date(r.final_at).toISOString(), harmonicVersion: r.harmonic_version ?? null, note: r.note ?? null })
    out.set(r.id, d)
  }
  return [...out.values()]
}

export class NotFinal extends Error {}

/**
 * Chooses a requirement's design (a final version), or clears it (null). The requirement's row in the Design step is made if it is not there yet.
 * Audited on the row, like the step's other changes.
 */
export async function linkRequirement(db: Db, ctx: RequestContext, storyId: string, versionId: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    const story = (await tx.query(`select id from delivery.stories where id = $1 and workspace_id = $2 and kind = 'requirement' for update`, [storyId, ctx.workspaceId])).rows[0]
    if (!story) throw new CurrentWorkNotFound()
    type Chosen = { number: number; design_id: string; final_at: string | null }
    let version: Chosen | null = null
    if (versionId) {
      version = ((await tx.query('select number, design_id, final_at from core.work_versions where workspace_id = $1 and id = $2', [ctx.workspaceId, versionId])).rows[0] as Chosen | undefined) ?? null
      if (!version) throw new CurrentWorkNotFound()
      if (!version.final_at) throw new NotFinal()
    }
    const row = (await tx.query('select id from delivery.design_items where story_id = $1 for update', [storyId])).rows[0]
    if (row) await tx.query('update delivery.design_items set work_version_id = $2, updated_by = $3 where id = $1', [row.id, versionId, ctx.userId])
    else await tx.query('insert into delivery.design_items (workspace_id, story_id, work_version_id, created_by, updated_by) values ($1, $2, $3, $4, $4)', [ctx.workspaceId, storyId, versionId, ctx.userId])
    await audit(tx, ctx, 'delivery.design_items', storyId, versionId ? 'design_chosen' : 'design_cleared', version ? { design: version.design_id, version: version.number } : {})
  })
}

export type LinkedRequirement = { storyId: string; key: string; title: string; projectId: string; projectName: string }

/** The requirements each version of a design serves, in the teams the caller can see (a requirement in another team is counted, never named). */
export async function requirementsOf(db: Queryable, ctx: RequestContext, designId: string): Promise<{ byVersion: Map<string, LinkedRequirement[]>; hidden: Map<string, number> }> {
  const visible = visibleTeamIds(ctx)
  const rows = (
    await db.query(
      `select i.work_version_id, s.id as story_id, s.key, s.title, p.id as project_id, p.name as project_name, p.team_id
         from delivery.design_items i join core.work_versions v on v.id = i.work_version_id join delivery.stories s on s.id = i.story_id
         join delivery.specs sp on sp.id = s.spec_id join core.projects p on p.id = sp.project_id
        where i.workspace_id = $1 and v.design_id = $2 order by p.name, s.key`,
      [ctx.workspaceId, designId],
    )
  ).rows
  const byVersion = new Map<string, LinkedRequirement[]>()
  const hidden = new Map<string, number>()
  for (const r of rows) {
    if (visible !== null && !visible.includes(r.team_id)) {
      hidden.set(r.work_version_id, (hidden.get(r.work_version_id) ?? 0) + 1)
      continue
    }
    const list = byVersion.get(r.work_version_id) ?? []
    list.push({ storyId: r.story_id, key: r.key, title: r.title, projectId: r.project_id, projectName: r.project_name })
    byVersion.set(r.work_version_id, list)
  }
  return { byVersion, hidden }
}

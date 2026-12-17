// Harmonic Current work, slice 8: what an owner manages (David's decisions, 2026-12-16).
//
//   Storage    one allowance per workspace (designs have no team yet): the workspace's own `work_storage_mb`, else the deployment's
//              CURRENT_WORK_STORAGE_MB (default 1024). Used = the files of every live version; what is in the Trash still sits in the store until it
//              is removed for good, and is not counted. An upload that would pass the allowance is refused (409 storage_full) before anything is stored.
//   Delete     only a workspace owner, and only a whole design; it goes to the Trash for 90 days like other content (server/trash.ts) and its files
//              stay in the store until the entry is removed for good (purgeWorkFiles). Nothing protected can be deleted: a version that is final,
//              waiting for or holding an approval, pointed at by a gallery entry or used by a requirement blocks it, and the answer says which.
//   Log        a read of the audit log, for owners, over what Current work records (uploads, links, final flags, approvals, gallery changes,
//              exports, deletions and restores, allowance changes).
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { moveToTrash } from './trash.js'
import { CurrentWorkNotFound, CurrentWorkRefused } from './current-work.js'
import { picturePrefix, sourcePrefix, type FileStore } from './current-work-store.js'
import { WORK_SUBJECT } from './current-work-approvals.js'

export const DEFAULT_STORAGE_MB = 1024
const MB = 1024 * 1024

export type StorageState = { usedBytes: number; limitBytes: number }

/** The workspace's allowance and what its live versions use. `fallbackMb`: the deployment's default (CURRENT_WORK_STORAGE_MB). */
export async function storageState(db: Queryable, workspaceId: string, fallbackMb?: number): Promise<StorageState> {
  const w = (await db.query('select work_storage_mb from core.workspaces where id = $1', [workspaceId])).rows[0]
  const mb = (w?.work_storage_mb as number | null | undefined) ?? (Number.isFinite(fallbackMb) && fallbackMb! >= 0 ? fallbackMb! : DEFAULT_STORAGE_MB)
  const used = (await db.query('select coalesce(sum(total_bytes + source_bytes), 0)::bigint as n from core.work_versions where workspace_id = $1', [workspaceId])).rows[0].n
  return { usedBytes: Number(used), limitBytes: mb * MB }
}

/** Refuses an upload of `incoming` bytes that would pass the allowance. */
export async function assertRoom(db: Queryable, workspaceId: string, incoming: number, fallbackMb?: number): Promise<void> {
  const s = await storageState(db, workspaceId, fallbackMb)
  if (s.usedBytes + incoming > s.limitBytes) {
    const left = Math.max(0, s.limitBytes - s.usedBytes)
    throw new CurrentWorkRefused(
      `This workspace's design storage is full: ${(s.usedBytes / MB).toFixed(1)} of ${Math.round(s.limitBytes / MB)} MB used, ${(left / MB).toFixed(1)} MB left and this upload is ${(incoming / MB).toFixed(1)} MB. An owner can delete a design that is no longer needed.`,
      'storage_full', undefined, 409, { usedBytes: s.usedBytes, limitBytes: s.limitBytes },
    )
  }
}

const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

/** For each version of the design, why it cannot be deleted (empty when it can). */
async function protections(db: Queryable, ctx: RequestContext, designId: string): Promise<{ number: number; reasons: string[] }[]> {
  const versions = (await db.query('select id, number, final_at from core.work_versions where workspace_id = $1 and design_id = $2 order by number', [ctx.workspaceId, designId])).rows
  const ids = versions.map((v) => v.id as string)
  const reqs = (
    await db.query(`select subject_id, subject_type from core.approval_requests where workspace_id = $1 and subject_type = any($2::text[]) and subject_id = any($3::text[]) and status in ('open', 'approved')`, [ctx.workspaceId, Object.values(WORK_SUBJECT), ids])
  ).rows
  const gallery = new Set((await db.query('select work_version_id from core.timbre_prototypes where workspace_id = $1 and work_version_id = any($2::uuid[])', [ctx.workspaceId, ids])).rows.map((r) => r.work_version_id as string))
  const used = new Set((await db.query('select work_version_id from delivery.design_items where workspace_id = $1 and work_version_id = any($2::uuid[])', [ctx.workspaceId, ids])).rows.map((r) => r.work_version_id as string))
  return versions
    .map((v) => ({
      number: v.number as number,
      reasons: [
        v.final_at ? 'it is final' : '',
        reqs.some((r) => r.subject_id === v.id) ? 'it is waiting for or has an approval' : '',
        gallery.has(v.id) ? 'the Prototype gallery shows it' : '',
        used.has(v.id) ? 'a requirement in Signal Flow uses it' : '',
      ].filter(Boolean),
    }))
    .filter((v) => v.reasons.length)
}

/** Moves a whole design to the Trash. Owners only. Files stay in the store until the Trash entry is removed for good. */
export async function deleteDesign(db: Db, ctx: RequestContext, designId: string): Promise<{ trashId: string; name: string; versionIds: string[] }> {
  if (ctx.anonymous || ctx.external || ctx.role !== 'owner') throw new CurrentWorkRefused('Only a workspace owner can delete a design.', 'owner_only', undefined, 409)
  return db.transaction(async (tx) => {
    const d = (await tx.query('select id, name from core.work_designs where workspace_id = $1 and id = $2 for update', [ctx.workspaceId, designId])).rows[0]
    if (!d) throw new CurrentWorkNotFound()
    const blocked = await protections(tx, ctx, designId)
    if (blocked.length) {
      const first = blocked[0]
      throw new CurrentWorkRefused(
        `${d.name} cannot be deleted while version ${first.number} is protected (${first.reasons.join(', ')}).${blocked.length > 1 ? ` ${blocked.length - 1} more ${blocked.length === 2 ? 'version is' : 'versions are'} protected too.` : ''} Clear those first.`,
        'design_protected', undefined, 409, { versions: blocked },
      )
    }
    const versionIds = (await tx.query('select id from core.work_versions where design_id = $1', [designId])).rows.map((r) => r.id as string)
    const trashId = await moveToTrash(tx, { workspaceId: ctx.workspaceId, userId: ctx.userId }, 'design', designId, d.name as string)
    await audit(tx, ctx, 'core.work_designs', designId, 'deleted', { name: d.name, versions: versionIds.length })
    return { trashId, name: d.name as string, versionIds }
  })
}

/** Removes the files of versions that are gone for good. A failure is logged and never stops the caller (the Trash entry is already gone; the next run cannot find the files, so they would stay: it is reported). */
export async function purgeWorkFiles(store: FileStore, workspaceId: string, versionIds: string[]): Promise<number> {
  let failed = 0
  for (const id of versionIds) {
    try {
      await store.deletePrefix(`${workspaceId}/${id}`)
      await store.deletePrefix(sourcePrefix(workspaceId, id))
      await store.deletePrefix(picturePrefix(workspaceId, id))
    } catch (err) {
      failed++
      console.error('work files not removed', err instanceof Error ? err.name : 'error')
    }
  }
  return failed
}

/** The version ids a Trash entry's snapshot holds (a design's versions), for purgeWorkFiles. */
export function trashedVersionIds(e: { root_table: string; payload: unknown }): string[] {
  if (e.root_table !== 'core.work_designs') return []
  const p = (typeof e.payload === 'string' ? JSON.parse(e.payload) : e.payload) as { tables?: Record<string, { id: string }[]> } | null
  return (p?.tables?.['core.work_versions'] ?? []).map((r) => String(r.id))
}

// ---- the log ----------------------------------------------------------------------------------------------------------------

export type LogEntry = { id: string; at: string; by: string | null; what: string; subject: string | null; designId: string | null }
const PHRASE: Record<string, string> = {
  uploaded: 'uploaded a version', added: 'added', changed: 'changed the details of', checked: 'checked a version of',
  marked_final: 'marked a version final', unmarked_final: 'cleared the final flag of a version of', link_created: 'made a link to a version of', link_revoked: 'revoked a link to a version of',
  token_created: 'made a publish token', token_revoked: 'revoked a publish token', exported: 'downloaded a version of', approval_asked: 'sent a version for approval of',
  design_chosen: 'chose a version as the design of a requirement:', design_cleared: 'cleared the design of a requirement:', moved: 'moved the gallery entry for', removed: 'removed',
  deleted: 'deleted the design', restored: 'restored the design', 'deleted permanently': 'removed for good the design', 'removed after 90 days': 'removed after 90 days the design', quota_changed: 'changed the storage allowance',
  sent_to_figma: 'sent to Figma a version of', handoff_pulled: 'pulled for handoff a version of', handed_off: 'handed off a version of', handoff_rule_on: 'required production approval before handoff', handoff_rule_off: 'stopped requiring production approval before handoff',
  requested: 'asked for approval of', approved: 'approved', rejected: 'rejected', withdrawn: 'withdrew the request for',
}
const WORK_ENTITIES = ['core.work_designs', 'core.work_links', 'core.work_publish_tokens', 'core.timbre_prototypes', 'core.timbre_monitor_pages', 'core.work_settings']

/** The newest `limit` entries of what Current work records, newest first. Owners only. */
export async function workLog(db: Queryable, ctx: RequestContext, limit = 200): Promise<LogEntry[]> {
  if (ctx.anonymous || ctx.external || ctx.role !== 'owner') throw new CurrentWorkRefused('Only a workspace owner can read the log.', 'owner_only', undefined, 409)
  const rows = (
    await db.query(
      `select a.id, a.created_at, a.entity, a.entity_id, a.verb, a.before, a.after, coalesce(u.display_name, u.email) as who, d.id as design_id, d.name as design_name
         from core.audit_log a left join core.users u on u.id = a.actor_id left join core.work_designs d on a.entity = 'core.work_designs' and d.id = a.entity_id
        where a.workspace_id = $1
          and (a.entity = any($2::text[])
               or (a.entity = 'delivery.design_items' and a.verb in ('design_chosen', 'design_cleared'))
               or (a.entity = 'core.approval_requests' and a.after->>'subjectType' = any($3::text[])))
        order by a.created_at desc, a.id limit $4`,
      [ctx.workspaceId, WORK_ENTITIES, Object.values(WORK_SUBJECT), Math.min(Math.max(limit, 1), 500)],
    )
  ).rows
  const obj = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v) as Record<string, any> | null
  return rows.map((r) => {
    const after = obj(r.after) ?? {}
    const before = obj(r.before) ?? {}
    const subject = (r.design_name as string | null) ?? after.name ?? after.title ?? before.name ?? null
    const version = typeof after.version === 'number' ? ` (version ${after.version})` : ''
    return {
      id: r.id as string,
      at: new Date(r.created_at as string).toISOString(),
      by: (r.who as string | null) ?? null,
      what: `${PHRASE[r.verb as string] ?? r.verb}${version}`,
      subject,
      designId: (r.design_id as string | null) ?? null,
    }
  })
}

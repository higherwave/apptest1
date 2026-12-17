// Harmonic Current work, slice 10: Figma as a one-way backup (the plan's "Figma as a backup consumer").
//
//   Snapshot  a final version goes to Figma for the specificity and archive a vector file gives. The first version is manual: the designer imports
//             the page with the free html.to.design plugin, from an expiring link the app gives. Harmonic never calls Figma and holds no Figma
//             credential, so there is nothing here to leak and nothing that can fail a design.
//   Tokens    each released design system version downloads as a design-tokens file (the W3C format Figma's variables import and Tokens Studio read),
//             so colours bind to variables where they can. Values come from the version itself, never from the current draft.
//   Record    a person says they sent a version (with the Figma file address if they like); it is audited and listed on the version. Edits made
//             in Figma stay there: nothing flows back.
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { CORE_ITEMS } from './timbre-core.js'
import { versionTokens } from './timbre.js'
import { CurrentWorkNotFound, CurrentWorkRefused } from './current-work.js'

const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

type Leaf = { $type: string; $value: string | number; $description: string }
export type FigmaTokens = { $description: string } & Record<string, Record<string, Leaf> | string>

const TYPE: Record<string, string> = { color: 'color', font: 'fontFamily', length: 'dimension', number: 'number', enum: 'string' }

/** One released version's tokens in the design tokens format, grouped as the design system groups them (Color, Type, Shape, Spacing). */
export async function figmaTokens(db: Queryable, ctx: RequestContext, n: number): Promise<FigmaTokens> {
  const file = await versionTokens(db, ctx, n)
  const out: FigmaTokens = { $description: `Harmonic design system version ${file.version} (core release ${file.coreRelease}), released ${file.publishedAt.slice(0, 10)}. A snapshot: change tokens in Harmonic, not here.` }
  for (const item of CORE_ITEMS) {
    if (item.kind !== 'token' || !item.type) continue
    const raw = file.values[item.id]
    if (raw === undefined) continue
    const group = (out[item.category] ??= {}) as Record<string, Leaf>
    const value: string | number = item.type === 'number' && Number.isFinite(Number(raw)) ? Number(raw) : raw
    group[item.id] = { $type: TYPE[item.type] ?? 'string', $value: value, $description: `${item.name}. ${item.description}` }
  }
  return out
}

export type FigmaSend = { at: string; by: string | null; url: string | null }

/** Each version's "sent to Figma" records, newest first, from the audit log. */
export async function figmaSendsOf(db: Queryable, workspaceId: string, designId: string): Promise<Map<string, FigmaSend[]>> {
  const rows = (
    await db.query(
      `select a.created_at, a.after, coalesce(u.display_name, u.email) as who from core.audit_log a left join core.users u on u.id = a.actor_id
        where a.workspace_id = $1 and a.entity = 'core.work_designs' and a.entity_id = $2 and a.verb = 'sent_to_figma' order by a.created_at desc, a.id`,
      [workspaceId, designId],
    )
  ).rows
  const out = new Map<string, FigmaSend[]>()
  for (const r of rows) {
    const a = (typeof r.after === 'string' ? JSON.parse(r.after) : r.after) as { versionId?: string; url?: string | null }
    if (!a.versionId) continue
    const list = out.get(a.versionId) ?? []
    list.push({ at: new Date(r.created_at as string).toISOString(), by: (r.who as string | null) ?? null, url: a.url ?? null })
    out.set(a.versionId, list)
  }
  return out
}

/** Owners and editors say a final version was sent to Figma. Only final versions are backed up. */
export async function recordFigmaSend(db: Db, ctx: RequestContext, versionId: string, url: string | null): Promise<{ designId: string }> {
  const v = (await db.query('select design_id, number, final_at from core.work_versions where workspace_id = $1 and id = $2', [ctx.workspaceId, versionId])).rows[0]
  if (!v) throw new CurrentWorkNotFound()
  if (!v.final_at) throw new CurrentWorkRefused(`Only a final version goes to Figma. Mark version ${v.number} final first.`, 'not_final', undefined, 409)
  await db.transaction((tx) => audit(tx, ctx, 'core.work_designs', v.design_id, 'sent_to_figma', { version: v.number, versionId, url }))
  return { designId: v.design_id }
}

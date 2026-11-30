// Timbre, slice 1: a team's version of the core design system (draft overrides, immutable numbered versions, a diff and a restore) and a stand-alone gallery of prototypes.
//
// Who can do what is decided in ONE place, `timbreAccess`: nobody while an owner has not switched Timbre on (the answer is the one a page that does not exist gives); then every
// signed-in member can read; owners and editors change the draft and the gallery; only an owner releases or restores a version. The read-only demo visitor and external members
// see nothing yet. A release never touches any running page: it only writes a new version. (The approval flow that lets someone other than an owner release arrives in slice 3.)
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { evaluate, RULE_PACK, type Finding, type Snapshot } from './timbre-rules.js'
import { CORE_ITEMS, ALL_ITEMS, CONTRAST_PAIRS, CORE_RELEASE, checkOverride, contrastReport, diffOverrides, itemById, needsApproval, resolve, type Change, type ContrastResult, type CoreItem, type Overrides } from './timbre-core.js'

export type TimbreAccess = 'owner' | 'edit' | 'view'
export class TimbreRefused extends Error {
  constructor(message: string, public code: string, public field?: string, public extra?: Record<string, unknown>) {
    super(message)
  }
}
export class TimbreNotFound extends Error {}

export async function timbreEnabled(db: Queryable, workspaceId: string): Promise<boolean> {
  const row = (await db.query(`select enabled from core.workspace_features where workspace_id = $1 and feature = 'timbre'`, [workspaceId])).rows[0]
  return !!row?.enabled
}

/** What this caller may do in Timbre: nothing (null), read, edit the draft and the gallery, or also release. ONE place decides; every /timbre route and the menu (through /me) ask it. */
export async function timbreAccess(db: Queryable, ctx: RequestContext): Promise<TimbreAccess | null> {
  if (ctx.external || ctx.anonymous) return null
  if (!(await timbreEnabled(db, ctx.workspaceId))) return null
  if (ctx.role === 'owner') return 'owner'
  if (ctx.role === 'editor') return 'edit'
  return 'view'
}

export async function setTimbrePreview(db: Db, ctx: RequestContext, enabled: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const was = await timbreEnabled(tx, ctx.workspaceId)
    await tx.query(
      `insert into core.workspace_features (workspace_id, feature, enabled, updated_by) values ($1, 'timbre', $2, $3)
       on conflict (workspace_id, feature) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now()`,
      [ctx.workspaceId, enabled, ctx.userId],
    )
    if (was !== enabled) await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.workspace_features', entity_id: null, verb: enabled ? 'turned on' : 'turned off', after: { feature: 'timbre' } }])
  })
}

// ---- the design system -------------------------------------------------------------------------------------------------------

export type VersionRow = { number: number; baseCore: string; parentNumber: number | null; note: string | null; restoredFrom: number | null; publishedAt: string; publishedBy: string | null; changes: number }
export type SystemItem = CoreItem & { value: string | null; overridden: boolean; releasedValue: string | null }
export type DesignSystem = {
  coreRelease: string
  items: SystemItem[]
  /** The values in force in the draft, for the preview. */
  values: Record<string, string>
  contrast: ContrastResult[]
  latest: number | null
  /** Whether the draft differs from the latest version (or from the core, when nothing is released yet). */
  unreleased: boolean
  /** Why a release would be refused right now, in words; empty when it can go ahead. */
  blockers: string[]
}

const asOverrides = (v: unknown): Overrides => (v && typeof v === 'object' ? (v as Overrides) : {})

async function draftOverrides(db: Queryable, workspaceId: string): Promise<Overrides> {
  const rows = (await db.query(`select item, value from core.timbre_overrides where workspace_id = $1`, [workspaceId])).rows
  return Object.fromEntries(rows.map((r) => [r.item as string, r.value as string]))
}
async function latestVersion(db: Queryable, workspaceId: string): Promise<{ number: number; overrides: Overrides } | null> {
  const r = (await db.query(`select number, overrides from core.timbre_versions where workspace_id = $1 order by number desc limit 1`, [workspaceId])).rows[0]
  return r ? { number: Number(r.number), overrides: asOverrides(r.overrides) } : null
}
const same = (a: Overrides, b: Overrides) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())

/** Why this layer cannot be released: a color pair that is hard to read, or a change that needs the larger approval. */
export function releaseBlockers(overrides: Overrides): string[] {
  const out: string[] = []
  for (const r of contrastReport(resolve(overrides))) if (!r.pass) out.push(`${r.label} has a contrast of ${r.ratio} to 1; it needs ${r.needs} to 1.`)
  const gated = needsApproval(overrides)
  if (gated.length) out.push(`${gated.map((i) => i.name).join(', ')} ${gated.length === 1 ? 'is a bounded item' : 'are bounded items'}: a change to ${gated.length === 1 ? 'it' : 'them'} needs the larger approval, which is not available yet. Reset ${gated.length === 1 ? 'it' : 'them'} to release.`)
  return out
}

export async function getDesignSystem(db: Queryable, ctx: RequestContext): Promise<DesignSystem> {
  const [draft, latest] = await Promise.all([draftOverrides(db, ctx.workspaceId), latestVersion(db, ctx.workspaceId)])
  const released = latest?.overrides ?? {}
  const values = resolve(draft)
  const releasedValues = resolve(released)
  return {
    coreRelease: CORE_RELEASE,
    items: ALL_ITEMS.map((i) => ({ ...i, value: i.kind === 'token' ? values[i.id] : null, overridden: i.id in draft, releasedValue: i.kind === 'token' ? releasedValues[i.id] : null })),
    values,
    contrast: contrastReport(values),
    latest: latest?.number ?? null,
    unreleased: !same(draft, released),
    blockers: releaseBlockers(draft),
  }
}

/** Sets one item in the draft. A value equal to the core default clears the override, so the layer stays the difference. */
export async function setOverride(db: Db, ctx: RequestContext, item: string, value: string): Promise<void> {
  const c = checkOverride(item, value)
  if (!c.ok) throw new TimbreRefused(c.reason, 'invalid_value', 'value')
  const core = itemById(item)!
  await db.transaction(async (tx) => {
    if (c.value === core.default) await tx.query(`delete from core.timbre_overrides where workspace_id = $1 and item = $2`, [ctx.workspaceId, item])
    else
      await tx.query(
        `insert into core.timbre_overrides (workspace_id, item, value, updated_by) values ($1, $2, $3, $4)
         on conflict (workspace_id, item) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
        [ctx.workspaceId, item, c.value, ctx.userId],
      )
  })
}

export async function clearOverride(db: Db, ctx: RequestContext, item: string): Promise<void> {
  if (!itemById(item)) throw new TimbreNotFound()
  await db.query(`delete from core.timbre_overrides where workspace_id = $1 and item = $2`, [ctx.workspaceId, item])
}

/** Puts the draft back to the latest release (or to the core, when nothing is released). */
export async function discardDraft(db: Db, ctx: RequestContext): Promise<void> {
  await db.transaction(async (tx) => {
    const latest = await latestVersion(tx, ctx.workspaceId)
    await tx.query(`delete from core.timbre_overrides where workspace_id = $1`, [ctx.workspaceId])
    const rows = Object.entries(latest?.overrides ?? {}).map(([item, value]) => ({ workspace_id: ctx.workspaceId, item, value, updated_by: ctx.userId }))
    if (rows.length) await insertMany(tx, 'core.timbre_overrides', rows)
  })
}

async function writeVersion(tx: Queryable, ctx: RequestContext, overrides: Overrides, note: string | null, restoredFrom: number | null): Promise<number> {
  const latest = await latestVersion(tx, ctx.workspaceId)
  const number = (latest?.number ?? 0) + 1
  await tx.query(
    `insert into core.timbre_versions (workspace_id, number, base_core, parent_number, overrides, note, restored_from, published_by) values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)`,
    [ctx.workspaceId, number, CORE_RELEASE, latest?.number ?? null, JSON.stringify(overrides), note, restoredFrom, ctx.userId],
  )
  await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_versions', entity_id: null, verb: restoredFrom ? 'restored' : 'released', after: { version: number, from: restoredFrom, note } }])
  return number
}

/** Releases the draft as the next version. Refused when nothing changed, when a color pair fails contrast, or when the draft holds a bounded change. */
export async function release(db: Db, ctx: RequestContext, note: string | null): Promise<number> {
  return db.transaction(async (tx) => {
    const draft = await draftOverrides(tx, ctx.workspaceId)
    const latest = await latestVersion(tx, ctx.workspaceId)
    if (latest ? same(draft, latest.overrides) : Object.keys(draft).length === 0) throw new TimbreRefused('There is nothing new to release.', 'nothing_to_release')
    const blockers = releaseBlockers(draft)
    if (blockers.length) throw new TimbreRefused(blockers[0], 'release_blocked', undefined, { blockers })
    return writeVersion(tx, ctx, draft, note, null)
  })
}

export async function listVersions(db: Queryable, ctx: RequestContext): Promise<VersionRow[]> {
  const rows = (
    await db.query(
      `select v.number, v.base_core, v.parent_number, v.note, v.restored_from, v.published_at, u.display_name, u.email, v.overrides,
              (select p.overrides from core.timbre_versions p where p.workspace_id = v.workspace_id and p.number = v.parent_number) as parent_overrides
         from core.timbre_versions v left join core.users u on u.id = v.published_by
        where v.workspace_id = $1 order by v.number desc`,
      [ctx.workspaceId],
    )
  ).rows
  return rows.map((r) => ({
    number: Number(r.number), baseCore: r.base_core, parentNumber: r.parent_number === null ? null : Number(r.parent_number), note: r.note ?? null, restoredFrom: r.restored_from === null ? null : Number(r.restored_from),
    publishedAt: new Date(r.published_at).toISOString(), publishedBy: r.display_name ?? r.email ?? null,
    changes: diffOverrides(asOverrides(r.parent_overrides), asOverrides(r.overrides)).length,
  }))
}

async function overridesOf(db: Queryable, workspaceId: string, n: number): Promise<Overrides> {
  const r = (await db.query(`select overrides from core.timbre_versions where workspace_id = $1 and number = $2`, [workspaceId, n])).rows[0]
  if (!r) throw new TimbreNotFound()
  return asOverrides(r.overrides)
}

/** What changed from version `from` to version `to`; `to` may be 'draft'. `from` of 0 means the core as shipped. */
export async function compareVersions(db: Queryable, ctx: RequestContext, from: number, to: number | 'draft'): Promise<{ from: number; to: number | 'draft'; changes: Change[] }> {
  const a = from === 0 ? {} : await overridesOf(db, ctx.workspaceId, from)
  const b = to === 'draft' ? await draftOverrides(db, ctx.workspaceId) : await overridesOf(db, ctx.workspaceId, to)
  return { from, to, changes: diffOverrides(a, b) }
}

/** Makes a new version that is a copy of an older one, and sets the draft to match. History is never rewritten. */
export async function restore(db: Db, ctx: RequestContext, n: number): Promise<number> {
  return db.transaction(async (tx) => {
    const overrides = await overridesOf(tx, ctx.workspaceId, n)
    const latest = await latestVersion(tx, ctx.workspaceId)
    if (latest && same(overrides, latest.overrides)) throw new TimbreRefused(`The latest version already matches version ${n}.`, 'nothing_to_release')
    const number = await writeVersion(tx, ctx, overrides, `Restored from version ${n}`, n)
    await tx.query(`delete from core.timbre_overrides where workspace_id = $1`, [ctx.workspaceId])
    const rows = Object.entries(overrides).map(([item, value]) => ({ workspace_id: ctx.workspaceId, item, value, updated_by: ctx.userId }))
    if (rows.length) await insertMany(tx, 'core.timbre_overrides', rows)
    return number
  })
}

export { CONTRAST_PAIRS }

// ---- the gallery -------------------------------------------------------------------------------------------------------------

export const PROTOTYPE_STATUSES = ['exploring', 'chosen', 'built', 'retired'] as const
export type PrototypeStatus = (typeof PROTOTYPE_STATUSES)[number]
export type Prototype = { id: string; title: string; url: string; product: string | null; pattern: string | null; usageNotes: string | null; status: PrototypeStatus; tags: string[]; ownerId: string | null; ownerName: string | null; createdAt: string; updatedAt: string; check: CheckSummary | null }
export type PrototypeFilter = { status?: string; owner?: string; product?: string; pattern?: string; tag?: string; q?: string }
export type PrototypeInput = { title: string; url: string; product: string | null; pattern: string | null; usageNotes: string | null; status: PrototypeStatus; tags: string[]; ownerId: string | null }

export type CheckSummary = { id: string; score: number; errors: number; warnings: number; checkedAt: string; dsVersion: number | null; rulePack: string }
const shape = (r: Record<string, any>): Prototype => ({
  id: r.id, title: r.title, url: r.url, product: r.product ?? null, pattern: r.pattern ?? null, usageNotes: r.usage_notes ?? null, status: r.status, tags: r.tags ?? [],
  ownerId: r.owner_id ?? null, ownerName: r.display_name ?? r.email ?? null, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString(),
  check: r.check_id ? { id: r.check_id, score: r.check_score, errors: r.check_errors, warnings: r.check_warnings, checkedAt: new Date(r.check_at).toISOString(), dsVersion: r.check_ds_version ?? null, rulePack: r.check_pack } : null,
})
const SELECT = `select p.*, u.display_name, u.email, c.id as check_id, c.score as check_score, c.errors as check_errors, c.warnings as check_warnings, c.checked_at as check_at, c.ds_version as check_ds_version, c.rule_pack as check_pack
  from core.timbre_prototypes p left join core.users u on u.id = p.owner_id
  left join lateral (select id, score, errors, warnings, checked_at, ds_version, rule_pack from core.timbre_checks k where k.prototype_id = p.id order by k.checked_at desc, k.id limit 1) c on true`

/** The gallery, filtered, plus the values each filter can take (from everything in the gallery, so a filter never hides its own other choices). */
export async function listPrototypes(db: Queryable, ctx: RequestContext, f: PrototypeFilter): Promise<{ prototypes: Prototype[]; facets: { statuses: string[]; owners: { id: string; name: string }[]; products: string[]; patterns: string[]; tags: string[] } }> {
  const where = ['p.workspace_id = $1']
  const params: unknown[] = [ctx.workspaceId]
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)) }
  if (f.status && (PROTOTYPE_STATUSES as readonly string[]).includes(f.status)) add('p.status = ?', f.status)
  if (f.owner && /^[0-9a-f-]{36}$/i.test(f.owner)) add('p.owner_id = ?', f.owner)
  if (f.product) add('p.product = ?', f.product)
  if (f.pattern) add('p.pattern = ?', f.pattern)
  if (f.tag) add('? = any(p.tags)', f.tag)
  if (f.q?.trim()) {
    params.push(`%${f.q.trim().replace(/[%_\\]/g, (m) => '\\' + m)}%`)
    const n = `$${params.length}`
    where.push(`(p.title ilike ${n} or coalesce(p.pattern, '') ilike ${n} or coalesce(p.usage_notes, '') ilike ${n})`)
  }
  const rows = (await db.query(`${SELECT} where ${where.join(' and ')} order by p.updated_at desc, p.title`, params)).rows
  const all = (await db.query(`${SELECT} where p.workspace_id = $1`, [ctx.workspaceId])).rows
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b))
  const owners = new Map<string, string>()
  for (const r of all) if (r.owner_id) owners.set(r.owner_id, r.display_name ?? r.email)
  return {
    prototypes: rows.map(shape),
    facets: {
      statuses: PROTOTYPE_STATUSES.filter((s) => all.some((r) => r.status === s)),
      owners: [...owners].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      products: uniq(all.map((r) => r.product)),
      patterns: uniq(all.map((r) => r.pattern)),
      tags: uniq(all.flatMap((r) => r.tags ?? [])),
    },
  }
}

export async function getPrototype(db: Queryable, ctx: RequestContext, id: string): Promise<Prototype> {
  const r = (await db.query(`${SELECT} where p.workspace_id = $1 and p.id = $2`, [ctx.workspaceId, id])).rows[0]
  if (!r) throw new TimbreNotFound()
  return shape(r)
}

export async function createPrototype(db: Db, ctx: RequestContext, input: PrototypeInput): Promise<Prototype> {
  const id = await db.transaction(async (tx) => {
    const row = (
      await tx.query(
        `insert into core.timbre_prototypes (workspace_id, title, url, product, pattern, usage_notes, status, tags, owner_id, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
        [ctx.workspaceId, input.title, input.url, input.product, input.pattern, input.usageNotes, input.status, input.tags, input.ownerId ?? ctx.userId, ctx.userId],
      )
    ).rows[0]
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_prototypes', entity_id: row.id, verb: 'added', after: { title: input.title } }])
    return row.id as string
  })
  return getPrototype(db, ctx, id)
}

export async function updatePrototype(db: Db, ctx: RequestContext, id: string, input: Partial<PrototypeInput>): Promise<Prototype> {
  const sets: string[] = []
  const params: unknown[] = [ctx.workspaceId, id]
  const col: Record<keyof PrototypeInput, string> = { title: 'title', url: 'url', product: 'product', pattern: 'pattern', usageNotes: 'usage_notes', status: 'status', tags: 'tags', ownerId: 'owner_id' }
  for (const [k, v] of Object.entries(input) as [keyof PrototypeInput, unknown][]) {
    if (v === undefined) continue
    params.push(v)
    sets.push(`${col[k]} = $${params.length}`)
  }
  if (!sets.length) return getPrototype(db, ctx, id)
  await db.transaction(async (tx) => {
    const r = await tx.query(`update core.timbre_prototypes set ${sets.join(', ')}, updated_at = now() where workspace_id = $1 and id = $2 returning id`, params)
    if (!r.rows[0]) throw new TimbreNotFound()
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_prototypes', entity_id: id, verb: 'changed', after: { fields: Object.keys(input) } }])
  })
  return getPrototype(db, ctx, id)
}

export async function deletePrototype(db: Db, ctx: RequestContext, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query(`delete from core.timbre_prototypes where workspace_id = $1 and id = $2 returning title`, [ctx.workspaceId, id])
    if (!r.rows[0]) throw new TimbreNotFound()
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_prototypes', entity_id: id, verb: 'removed', after: { title: r.rows[0].title } }])
  })
}


// ---- rendered checks ---------------------------------------------------------------------------------------------------------

/** What a check needs from a browser: the facts off the page and a picture of its first screen. A test passes a stand-in; the real one is in timbre-check.ts. */
export type CheckService = (url: string) => Promise<{ snapshot: Snapshot; image: { type: 'image/jpeg'; data: Buffer } }>
export type CheckRow = CheckSummary & { findings: Finding[]; truncated: boolean; hasImage: boolean; checkedByName: string | null }
const KEEP_CHECKS = 10

/** The colors and typeface a page is held to: the workspace's latest RELEASED version (what new pages use), or the core defaults while it has none. */
export async function palette(db: Queryable, ctx: RequestContext): Promise<{ colors: string[]; fontFamily: string; version: number | null }> {
  const row = (await db.query('select number, overrides from core.timbre_versions where workspace_id = $1 order by number desc limit 1', [ctx.workspaceId])).rows[0]
  const values = resolve((row?.overrides ?? {}) as Overrides)
  return { colors: CORE_ITEMS.filter((i) => i.type === 'color').map((i) => values[i.id]), fontFamily: values['font-sans'], version: row?.number ?? null }
}

/** Opens the prototype in the browser seam, applies the core rules and keeps the result. The browser is called BEFORE any transaction opens (it is slow and must not hold one). */
export async function runCheck(db: Db, ctx: RequestContext, prototypeId: string, service: CheckService): Promise<CheckRow> {
  const proto = await getPrototype(db, ctx, prototypeId)
  const pal = await palette(db, ctx)
  const { snapshot, image } = await service(proto.url)
  const result = evaluate(snapshot, pal.colors, pal.fontFamily)
  const id = await db.transaction(async (tx) => {
    const row = (
      await tx.query(
        `insert into core.timbre_checks (workspace_id, prototype_id, rule_pack, ds_version, score, errors, warnings, findings, truncated, image, image_type, checked_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12) returning id`,
        [ctx.workspaceId, prototypeId, RULE_PACK, pal.version, result.score, result.errors, result.warnings, JSON.stringify(result.findings), snapshot.truncated, image.data, image.type, ctx.userId],
      )
    ).rows[0]
    // Only the newest few checks are kept, so a page that is checked every day does not fill the database with pictures.
    await tx.query(
      `delete from core.timbre_checks where prototype_id = $1 and workspace_id = $2 and id not in (select id from core.timbre_checks where prototype_id = $1 and workspace_id = $2 order by checked_at desc, id limit ${KEEP_CHECKS})`,
      [prototypeId, ctx.workspaceId],
    )
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_checks', entity_id: row.id, verb: 'checked', after: { prototype: prototypeId, score: result.score, errors: result.errors, warnings: result.warnings } }])
    return row.id as string
  })
  return (await getCheck(db, ctx, prototypeId, id))!
}

const checkShape = (r: Record<string, any>): CheckRow => ({
  id: r.id, score: r.score, errors: r.errors, warnings: r.warnings, checkedAt: new Date(r.checked_at).toISOString(), dsVersion: r.ds_version ?? null, rulePack: r.rule_pack,
  findings: r.findings ?? [], truncated: !!r.truncated, hasImage: !!r.has_image, checkedByName: r.display_name ?? r.email ?? null,
})
const CHECK_SELECT = `select k.id, k.score, k.errors, k.warnings, k.checked_at, k.ds_version, k.rule_pack, k.findings, k.truncated, k.image is not null as has_image, u.display_name, u.email
  from core.timbre_checks k left join core.users u on u.id = k.checked_by`

/** One check of a prototype (the newest when `id` is left out), or null if it has never been checked. */
export async function getCheck(db: Queryable, ctx: RequestContext, prototypeId: string, id?: string): Promise<CheckRow | null> {
  await getPrototype(db, ctx, prototypeId)
  const params: unknown[] = [ctx.workspaceId, prototypeId]
  if (id) params.push(id)
  const r = (await db.query(`${CHECK_SELECT} where k.workspace_id = $1 and k.prototype_id = $2 ${id ? 'and k.id = $3' : ''} order by k.checked_at desc, k.id limit 1`, params)).rows[0]
  return r ? checkShape(r) : null
}

/** The checks kept for a prototype, newest first (findings included: they are small). */
export async function listChecks(db: Queryable, ctx: RequestContext, prototypeId: string): Promise<CheckRow[]> {
  await getPrototype(db, ctx, prototypeId)
  const rows = (await db.query(`${CHECK_SELECT} where k.workspace_id = $1 and k.prototype_id = $2 order by k.checked_at desc, k.id`, [ctx.workspaceId, prototypeId])).rows
  return rows.map(checkShape)
}

export async function checkImage(db: Queryable, ctx: RequestContext, prototypeId: string, id: string): Promise<{ type: string; data: Buffer }> {
  const r = (await db.query('select image, image_type from core.timbre_checks where workspace_id = $1 and prototype_id = $2 and id = $3', [ctx.workspaceId, prototypeId, id])).rows[0]
  if (!r?.image) throw new TimbreNotFound()
  return { type: r.image_type, data: Buffer.from(r.image) }
}

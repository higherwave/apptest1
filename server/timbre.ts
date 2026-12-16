// Harmonic, slice 1: a team's version of the core design system (draft overrides, immutable numbered versions, a diff and a restore) and a stand-alone gallery of prototypes.
//
// Who can do what is decided in ONE place, `timbreAccess`: nobody while an owner has not switched Harmonic on (the answer is the one a page that does not exist gives); then every
// signed-in member can read; owners and editors change the draft and the gallery; only an owner releases or restores a version. The read-only demo visitor and external members
// see nothing yet. A release never touches any running page: it only writes a new version. (The approval flow that lets someone other than an owner release arrives in slice 3.)
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { chartBlockers, checkChartColours, type ChartCheck } from '@higherwave/design-rules'
import { CORE_RULES, checkRuleParams, evaluate, RULE_PACK, runCustom, TEMPLATES, type CustomRule, type Extra, type Finding, type Severity, type Snapshot } from './timbre-rules.js'
import { CORE_ITEMS, ALL_ITEMS, CONTRAST_PAIRS, CORE_RELEASE, checkOverride, contrastReport, diffOverrides, itemById, resolve, type Change, type ContrastResult, type CoreItem, type Overrides } from './timbre-core.js'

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

/** What this caller may do in Harmonic: nothing (null), read, edit the draft and the gallery, or also release. ONE place decides; every /timbre route and the menu (through /me) ask it. */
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
  /** The chart colour checks: an error stops a release, a warning is only said. */
  chartChecks: ChartCheck[]
  latest: number | null
  /** Whether the draft differs from the latest version (or from the core, when nothing is released yet). */
  unreleased: boolean
  /** Why a release would be refused right now, in words; empty when it can go ahead. */
  blockers: string[]
}

const asOverrides = (v: unknown): Overrides => (v && typeof v === 'object' ? (v as Overrides) : {})

export async function draftOverrides(db: Queryable, workspaceId: string): Promise<Overrides> {
  const rows = (await db.query(`select item, value from core.timbre_overrides where workspace_id = $1`, [workspaceId])).rows
  return Object.fromEntries(rows.map((r) => [r.item as string, r.value as string]))
}
export async function latestVersion(db: Queryable, workspaceId: string): Promise<{ number: number; overrides: Overrides } | null> {
  const r = (await db.query(`select number, overrides from core.timbre_versions where workspace_id = $1 order by number desc limit 1`, [workspaceId])).rows[0]
  return r ? { number: Number(r.number), overrides: asOverrides(r.overrides) } : null
}
export const same = (a: Overrides, b: Overrides) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())

/** Why this layer cannot be asked for: a color pair that is hard to read, or chart colours that fail an error-level check. (Bounded items no longer block: every release is approved, slice A5.) */
export function releaseBlockers(overrides: Overrides): string[] {
  const out: string[] = []
  const values = resolve(overrides)
  for (const r of contrastReport(values)) if (!r.pass) out.push(`${r.label} has a contrast of ${r.ratio} to 1; it needs ${r.needs} to 1.`)
  out.push(...chartBlockers(checkChartColours(values)))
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
    chartChecks: checkChartColours(values),
    latest: latest?.number ?? null,
    unreleased: !same(draft, released),
    blockers: releaseBlockers(draft),
  }
}

/** Sets one item in the draft. A value equal to the core default clears the override, so the layer stays the difference. */
/** Checks a batch of edits against the draft as it would stand: each value on its own (range, type, tier), then the color pairs the batch touches. Returns a plain-words message per item id; empty means every edit may be saved. */
export async function checkChanges(db: Queryable, ctx: RequestContext, changes: Record<string, string>): Promise<{ errors: Record<string, string>; clean: Overrides; fromContrast: boolean }> {
  const errors: Record<string, string> = {}
  const clean: Overrides = {}
  let fromContrast = false
  for (const [id, raw] of Object.entries(changes)) {
    if (!itemById(id)) {
      errors[id] = 'There is no such item.'
      continue
    }
    const c = checkOverride(id, raw)
    if (c.ok) clean[id] = c.value
    else errors[id] = c.reason
  }
  // Refused until fixed: an edit that leaves any color pair it touches unreadable is not saved, so a batch of edits can never pile up failures.
  const next = resolve({ ...(await draftOverrides(db, ctx.workspaceId)), ...clean })
  for (const r of contrastReport(next)) {
    if (r.pass) continue
    for (const id of [r.text, r.on]) {
      if (!(id in clean)) continue
      const say = `${r.label}: ${r.ratio} to 1, needs ${r.needs}`
      errors[id] = errors[id] ? `${errors[id]}; ${say}` : say
      fromContrast = true
    }
  }
  // The same for chart colours: an edit that makes an error-level chart check fail is refused on the tokens it names; warnings never refuse.
  for (const c of checkChartColours(next)) {
    if (c.level !== 'error' || c.pass) continue
    for (const id of c.tokens) {
      if (!(id in clean)) continue
      const say = `${c.label}: ${c.detail}`
      errors[id] = errors[id] ? `${errors[id]}; ${say}` : say
      fromContrast = true
    }
  }
  return { errors, clean, fromContrast }
}

/** Saves a batch of edits all together or not at all. */
export async function setOverrides(db: Db, ctx: RequestContext, changes: Record<string, string>): Promise<void> {
  const { errors, clean, fromContrast } = await checkChanges(db, ctx, changes)
  const ids = Object.keys(errors)
  if (ids.length) {
    const first = errors[ids[0]]
    throw new TimbreRefused(ids.length === 1 ? first : `${ids.length} changes are not allowed, so nothing was saved.`, fromContrast && ids.every((i) => i in clean) ? 'contrast' : 'invalid_value', 'value', { errors })
  }
  await db.transaction(async (tx) => {
    for (const [item, value] of Object.entries(clean)) {
      if (value === itemById(item)!.default) await tx.query(`delete from core.timbre_overrides where workspace_id = $1 and item = $2`, [ctx.workspaceId, item])
      else
        await tx.query(
          `insert into core.timbre_overrides (workspace_id, item, value, updated_by) values ($1, $2, $3, $4)
           on conflict (workspace_id, item) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
          [ctx.workspaceId, item, value, ctx.userId],
        )
    }
  })
}

export const setOverride = (db: Db, ctx: RequestContext, item: string, value: string) => setOverrides(db, ctx, { [item]: value })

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

export async function writeVersion(tx: Queryable, ctx: RequestContext, overrides: Overrides, note: string | null, restoredFrom: number | null): Promise<number> {
  const latest = await latestVersion(tx, ctx.workspaceId)
  const number = (latest?.number ?? 0) + 1
  await tx.query(
    `insert into core.timbre_versions (workspace_id, number, base_core, parent_number, overrides, note, restored_from, published_by) values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)`,
    [ctx.workspaceId, number, CORE_RELEASE, latest?.number ?? null, JSON.stringify(overrides), note, restoredFrom, ctx.userId],
  )
  await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_versions', entity_id: null, verb: restoredFrom ? 'restored' : 'released', after: { version: number, from: restoredFrom, note } }])
  return number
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

export async function overridesOf(db: Queryable, workspaceId: string, n: number): Promise<Overrides> {
  const r = (await db.query(`select overrides from core.timbre_versions where workspace_id = $1 and number = $2`, [workspaceId, n])).rows[0]
  if (!r) throw new TimbreNotFound()
  return asOverrides(r.overrides)
}

export type VersionTokens = { format: 'harmonic-version-tokens/1'; version: number; coreRelease: string; publishedAt: string; overrides: Overrides; values: Record<string, string> }

/** One released version as a file a product builds its theme from (Signal Flow's theme:sync): the layer and every token's value in force. */
export async function versionTokens(db: Queryable, ctx: RequestContext, n: number): Promise<VersionTokens> {
  const r = (await db.query(`select number, base_core, overrides, published_at from core.timbre_versions where workspace_id = $1 and number = $2`, [ctx.workspaceId, n])).rows[0]
  if (!r) throw new TimbreNotFound()
  const overrides = asOverrides(r.overrides)
  return { format: 'harmonic-version-tokens/1', version: Number(r.number), coreRelease: r.base_core, publishedAt: new Date(r.published_at).toISOString(), overrides, values: resolve(overrides) }
}

/** What changed from version `from` to version `to`; `to` may be 'draft'. `from` of 0 means the core as shipped. */
export async function compareVersions(db: Queryable, ctx: RequestContext, from: number, to: number | 'draft'): Promise<{ from: number; to: number | 'draft'; changes: Change[] }> {
  const a = from === 0 ? {} : await overridesOf(db, ctx.workspaceId, from)
  const b = to === 'draft' ? await draftOverrides(db, ctx.workspaceId) : await overridesOf(db, ctx.workspaceId, to)
  return { from, to, changes: diffOverrides(a, b) }
}

export { CONTRAST_PAIRS }

// ---- the gallery -------------------------------------------------------------------------------------------------------------

export const PROTOTYPE_STATUSES = ['exploring', 'chosen', 'built', 'retired'] as const
export type PrototypeStatus = (typeof PROTOTYPE_STATUSES)[number]
/**
 * A gallery entry. `url` is the address it opens, or null for an entry that points at a Current work version (slice 7: added by a gallery approval);
 * `work` is that version, opened through the app and never through a stored link.
 */
export type Prototype = { id: string; title: string; url: string | null; work: { designId: string; designName: string; versionId: string; number: number } | null; product: string | null; pattern: string | null; usageNotes: string | null; why: string | null; principles: string[]; waysToExtend: string[]; status: PrototypeStatus; tags: string[]; ownerId: string | null; ownerName: string | null; createdAt: string; updatedAt: string; check: CheckSummary | null }
export type PrototypeFilter = { status?: string; owner?: string; product?: string; pattern?: string; tag?: string; q?: string }
export type PrototypeInput = { title: string; url: string; product: string | null; pattern: string | null; usageNotes: string | null; why?: string | null; principles?: string[]; waysToExtend?: string[]; status: PrototypeStatus; tags: string[]; ownerId: string | null }

/** `hasImage`: the check kept a picture of the page's first screen (the gallery's thumbnail). */
export type CheckSummary = { id: string; score: number; errors: number; warnings: number; checkedAt: string; dsVersion: number | null; rulePack: string; hasImage: boolean }
const shape = (r: Record<string, any>): Prototype => ({
  id: r.id, title: r.title, url: r.url ?? null, work: r.work_version_id ? { designId: r.work_design_id, designName: r.work_design_name, versionId: r.work_version_id, number: r.work_number } : null, product: r.product ?? null, pattern: r.pattern ?? null, usageNotes: r.usage_notes ?? null, why: r.why ?? null, principles: r.principles ?? [], waysToExtend: r.ways_to_extend ?? [], status: r.status, tags: r.tags ?? [],
  ownerId: r.owner_id ?? null, ownerName: r.display_name ?? r.email ?? null, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString(),
  check: r.check_id ? { id: r.check_id, score: r.check_score, errors: r.check_errors, warnings: r.check_warnings, checkedAt: new Date(r.check_at).toISOString(), dsVersion: r.check_ds_version ?? null, rulePack: r.check_pack, hasImage: !!r.check_has_image } : null,
})
const SELECT = `select p.*, u.display_name, u.email, wv.design_id as work_design_id, wv.number as work_number, wd.name as work_design_name, c.id as check_id, c.score as check_score, c.errors as check_errors, c.warnings as check_warnings, c.checked_at as check_at, c.ds_version as check_ds_version, c.rule_pack as check_pack, c.has_image as check_has_image
  from core.timbre_prototypes p left join core.users u on u.id = p.owner_id
  left join core.work_versions wv on wv.id = p.work_version_id left join core.work_designs wd on wd.id = wv.design_id
  left join lateral (select id, score, errors, warnings, checked_at, ds_version, rule_pack, image is not null as has_image from core.timbre_checks k where k.prototype_id = p.id order by k.checked_at desc, k.id limit 1) c on true`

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
        `insert into core.timbre_prototypes (workspace_id, title, url, product, pattern, usage_notes, status, tags, owner_id, created_by, why, principles, ways_to_extend) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
        [ctx.workspaceId, input.title, input.url, input.product, input.pattern, input.usageNotes, input.status, input.tags, input.ownerId ?? ctx.userId, ctx.userId, input.why ?? null, input.principles ?? [], input.waysToExtend ?? []],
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
  const col: Record<keyof PrototypeInput, string> = { title: 'title', url: 'url', product: 'product', pattern: 'pattern', usageNotes: 'usage_notes', why: 'why', principles: 'principles', waysToExtend: 'ways_to_extend', status: 'status', tags: 'tags', ownerId: 'owner_id' }
  for (const [k, v] of Object.entries(input) as [keyof PrototypeInput, unknown][]) {
    if (v === undefined) continue
    params.push(v)
    sets.push(`${col[k]} = $${params.length}`)
  }
  if (!sets.length) return getPrototype(db, ctx, id)
  if (input.url !== undefined && (await getPrototype(db, ctx, id)).work) {
    throw new TimbreRefused('This entry shows a version from Current work, so it has no address to change. A new gallery approval moves it to a newer version.', 'address_fixed', 'url')
  }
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
export type CheckService = (url: string, view?: { width?: number }) => Promise<{ snapshot: Snapshot; image: { type: 'image/jpeg'; data: Buffer } }>
export type CheckRow = CheckSummary & { findings: Finding[]; truncated: boolean; hasImage: boolean; checkedByName: string | null }
const KEEP_CHECKS = 10

/** The colors and typeface a page is held to: the workspace's latest RELEASED version (what new pages use), or the core defaults while it has none. `version` asks for one released version instead. */
export async function palette(db: Queryable, ctx: RequestContext, version?: number | null): Promise<{ colors: string[]; fontFamily: string; version: number | null }> {
  const row = (
    version === undefined
      ? await db.query('select number, overrides from core.timbre_versions where workspace_id = $1 order by number desc limit 1', [ctx.workspaceId])
      : await db.query('select number, overrides from core.timbre_versions where workspace_id = $1 and number = $2', [ctx.workspaceId, version ?? -1])
  ).rows[0]
  const values = resolve((row?.overrides ?? {}) as Overrides)
  return { colors: CORE_ITEMS.filter((i) => i.type === 'color').map((i) => values[i.id]), fontFamily: values['font-sans'], version: row?.number ?? null }
}

/** What the owner's rules and the exceptions add to a check of this prototype. An exception counts until its expiry. */
export async function rulesFor(db: Queryable, ctx: RequestContext, prototypeId: string, product: string | null): Promise<Extra> {
  const custom = (await db.query('select * from core.timbre_rules where workspace_id = $1 and enabled order by created_at', [ctx.workspaceId])).rows.map(ruleShape)
  const ex = (await db.query('select rule_ref, reason, expires_at from core.timbre_exceptions where workspace_id = $1 and prototype_id = $2 and expires_at > now()', [ctx.workspaceId, prototypeId])).rows
  return { custom, product, exceptions: Object.fromEntries(ex.map((e) => [e.rule_ref, { reason: e.reason, until: new Date(e.expires_at).toISOString() }])) }
}

/**
 * Opens the prototype in the browser seam, applies the core rules and keeps the result. The browser is called BEFORE any transaction opens (it is slow and must not hold one).
 * An entry that points at a Current work version is opened through `workAddress` (a fresh expiring link, made for this check and never stored).
 */
export async function runCheck(db: Db, ctx: RequestContext, prototypeId: string, service: CheckService, opts: { workAddress?: (versionId: string) => Promise<string> } = {}): Promise<CheckRow> {
  const proto = await getPrototype(db, ctx, prototypeId)
  const pal = await palette(db, ctx)
  let address = proto.url
  if (proto.work) {
    if (!opts.workAddress) throw new TimbreRefused('Current work is not set up on this deployment, so this entry cannot be opened.', 'work_unavailable')
    address = await opts.workAddress(proto.work.versionId)
  }
  if (!address) throw new TimbreNotFound()
  const { snapshot, image } = await service(address)
  const result = evaluate(snapshot, pal.colors, pal.fontFamily, await rulesFor(db, ctx, prototypeId, proto.product))
  const id = await db.transaction(async (tx) => {
    const row = (
      await tx.query(
        `insert into core.timbre_checks (workspace_id, prototype_id, rule_pack, ds_version, score, errors, warnings, findings, truncated, image, image_type, checked_by, snapshot)
         values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13::jsonb) returning id`,
        [ctx.workspaceId, prototypeId, RULE_PACK, pal.version, result.score, result.errors, result.warnings, JSON.stringify(result.findings), snapshot.truncated, image.data, image.type, ctx.userId, JSON.stringify(snapshot)],
      )
    ).rows[0]
    // Only the newest check keeps its snapshot (the rest are history as they were), and only the newest few checks are kept, so a page that is checked every day does not fill the database with pictures.
    await tx.query('update core.timbre_checks set snapshot = null where prototype_id = $1 and workspace_id = $2 and id <> $3 and snapshot is not null', [prototypeId, ctx.workspaceId, row.id])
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


// ---- an owner's rules, exceptions and the dry run -----------------------------------------------------------------------------

export type RuleRow = { id: string; name: string; template: string; params: Record<string, number | string[]>; severity: Severity; product: string | null; enabled: boolean; createdAt: string }
export type ExceptionRow = { id: string; rule: string; prototypeId: string; prototypeTitle: string; reason: string; expiresAt: string; active: boolean; createdByName: string | null }
export type RuleInput = { name: string; template: string; params: unknown; severity: Severity; product: string | null; enabled?: boolean }

export const ruleShape = (r: Record<string, any>): RuleRow => ({ id: r.id, name: r.name, template: r.template, params: r.params ?? {}, severity: r.severity, product: r.product ?? null, enabled: !!r.enabled, createdAt: new Date(r.created_at).toISOString() })

export async function listRules(db: Queryable, ctx: RequestContext): Promise<{ pack: string; rules: typeof CORE_RULES; templates: typeof TEMPLATES; custom: RuleRow[]; exceptions: ExceptionRow[] }> {
  const custom = (await db.query('select * from core.timbre_rules where workspace_id = $1 order by created_at, id', [ctx.workspaceId])).rows.map(ruleShape)
  const ex = (
    await db.query(
      `select e.id, e.rule_ref, e.prototype_id, p.title, e.reason, e.expires_at, e.expires_at > now() as active, u.display_name, u.email
         from core.timbre_exceptions e join core.timbre_prototypes p on p.id = e.prototype_id left join core.users u on u.id = e.created_by
        where e.workspace_id = $1 order by e.expires_at, e.id`,
      [ctx.workspaceId],
    )
  ).rows
  return {
    pack: RULE_PACK, rules: CORE_RULES, templates: TEMPLATES, custom,
    exceptions: ex.map((e) => ({ id: e.id, rule: e.rule_ref, prototypeId: e.prototype_id, prototypeTitle: e.title, reason: e.reason, expiresAt: new Date(e.expires_at).toISOString(), active: !!e.active, createdByName: e.display_name ?? e.email ?? null })),
  }
}

function checkedRule(input: RuleInput): { params: Record<string, number | string[]> } {
  const name = input.name.trim()
  if (!name) throw new TimbreRefused('Give the rule a name.', 'invalid_value', 'name')
  const p = checkRuleParams(input.template, input.params)
  if (!p.ok) throw new TimbreRefused(p.reason, 'invalid_value', p.field)
  return { params: p.params }
}

/** The rules one watched page (drift monitoring) is held to: the same as a prototype's, with the page's own exceptions. */
export async function monitorRules(db: Queryable, ctx: RequestContext, pageId: string): Promise<Extra> {
  const rules = await rulesFor(db, ctx, pageId, null)
  const ex = (await db.query('select rule_ref, reason, expires_at from core.timbre_monitor_exceptions where workspace_id = $1 and page_id = $2 and expires_at > now()', [ctx.workspaceId, pageId])).rows
  return { ...rules, exceptions: Object.fromEntries(ex.map((e) => [e.rule_ref, { reason: e.reason, until: new Date(e.expires_at).toISOString() }])) }
}

/** The same for watched pages: each one's newest findings, worked out again from what that check read. The totals kept for the history stay as they were. */
export async function reevaluatePages(db: Queryable, ctx: RequestContext, pageId?: string): Promise<void> {
  const rows = (
    await db.query(`select id, ds_version, snapshot from core.timbre_monitor_pages where workspace_id = $1 and snapshot is not null ${pageId ? 'and id = $2' : ''}`, pageId ? [ctx.workspaceId, pageId] : [ctx.workspaceId])
  ).rows
  for (const r of rows) {
    const pal = await palette(db, ctx, r.ds_version ?? null)
    const result = evaluate(r.snapshot as Snapshot, pal.colors, pal.fontFamily, await monitorRules(db, ctx, r.id))
    await db.query('update core.timbre_monitor_pages set findings = $2::jsonb, score = $3, errors = $4, warnings = $5, evaluated_at = now() where id = $1', [r.id, JSON.stringify(result.findings), result.score, result.errors, result.warnings])
  }
}

/** Works every prototype's newest check out again from the snapshot it kept, with today's rules and exceptions. Older checks are history and stay as they were. */
export async function reevaluate(db: Queryable, ctx: RequestContext, prototypeId?: string): Promise<void> {
  const rows = (
    await db.query(
      `select distinct on (k.prototype_id) k.id, k.prototype_id, k.ds_version, k.snapshot, p.product
         from core.timbre_checks k join core.timbre_prototypes p on p.id = k.prototype_id
        where k.workspace_id = $1 and k.snapshot is not null ${prototypeId ? 'and k.prototype_id = $2' : ''}
        order by k.prototype_id, k.checked_at desc, k.id`,
      prototypeId ? [ctx.workspaceId, prototypeId] : [ctx.workspaceId],
    )
  ).rows
  for (const r of rows) {
    const pal = await palette(db, ctx, r.ds_version ?? null)
    const result = evaluate(r.snapshot as Snapshot, pal.colors, pal.fontFamily, await rulesFor(db, ctx, r.prototype_id, r.product ?? null))
    await db.query('update core.timbre_checks set findings = $2::jsonb, score = $3, errors = $4, warnings = $5, evaluated_at = now() where id = $1', [r.id, JSON.stringify(result.findings), result.score, result.errors, result.warnings])
  }
  if (!prototypeId) await reevaluatePages(db, ctx)
}

/** An exception that has run out stops counting: before reading, any newest check worked out before an expiry that has since passed is worked out again. */
export async function refreshExpired(db: Db, ctx: RequestContext): Promise<void> {
  const stale = (
    await db.query(
      `select 1 from core.timbre_exceptions e
         join lateral (select evaluated_at from core.timbre_checks k where k.prototype_id = e.prototype_id and k.snapshot is not null order by k.checked_at desc, k.id limit 1) c on true
        where e.workspace_id = $1 and e.expires_at <= now() and c.evaluated_at < e.expires_at limit 1`,
      [ctx.workspaceId],
    )
  ).rows.length
  if (stale) await db.transaction((tx) => reevaluate(tx, ctx))
  const pages = (
    await db.query(
      `select distinct p.id from core.timbre_monitor_exceptions e join core.timbre_monitor_pages p on p.id = e.page_id
        where e.workspace_id = $1 and e.expires_at <= now() and p.snapshot is not null and p.evaluated_at < e.expires_at`,
      [ctx.workspaceId],
    )
  ).rows
  if (pages.length) await db.transaction(async (tx) => { for (const p of pages) await reevaluatePages(tx, ctx, p.id) })
}

const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string | null, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

export async function createRule(db: Db, ctx: RequestContext, input: RuleInput): Promise<RuleRow> {
  const { params } = checkedRule(input)
  return db.transaction(async (tx) => {
    const r = (
      await tx.query(
        `insert into core.timbre_rules (workspace_id, name, template, params, severity, product, enabled, created_by) values ($1, $2, $3, $4::jsonb, $5, $6, $7, $8) returning *`,
        [ctx.workspaceId, input.name.trim(), input.template, JSON.stringify(params), input.severity, input.product, input.enabled ?? true, ctx.userId],
      )
    ).rows[0]
    await audit(tx, ctx, 'core.timbre_rules', r.id, 'added', { name: input.name.trim(), template: input.template })
    await reevaluate(tx, ctx)
    return ruleShape(r)
  })
}

export async function updateRule(db: Db, ctx: RequestContext, id: string, input: RuleInput): Promise<RuleRow> {
  const { params } = checkedRule(input)
  return db.transaction(async (tx) => {
    const r = (
      await tx.query(
        `update core.timbre_rules set name = $3, template = $4, params = $5::jsonb, severity = $6, product = $7, enabled = $8, updated_at = now() where workspace_id = $1 and id = $2 returning *`,
        [ctx.workspaceId, id, input.name.trim(), input.template, JSON.stringify(params), input.severity, input.product, input.enabled ?? true],
      )
    ).rows[0]
    if (!r) throw new TimbreNotFound()
    await audit(tx, ctx, 'core.timbre_rules', id, 'changed', { name: input.name.trim(), template: input.template, enabled: input.enabled ?? true })
    await reevaluate(tx, ctx)
    return ruleShape(r)
  })
}

export async function deleteRule(db: Db, ctx: RequestContext, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query('delete from core.timbre_rules where workspace_id = $1 and id = $2 returning name', [ctx.workspaceId, id])
    if (!r.rows[0]) throw new TimbreNotFound()
    await tx.query('delete from core.timbre_exceptions where workspace_id = $1 and rule_ref = $2', [ctx.workspaceId, `custom:${id}`])
    await tx.query('delete from core.timbre_monitor_exceptions where workspace_id = $1 and rule_ref = $2', [ctx.workspaceId, `custom:${id}`])
    await audit(tx, ctx, 'core.timbre_rules', id, 'removed', { name: r.rows[0].name })
    await reevaluate(tx, ctx)
  })
}

const DAY_MS = 86_400_000
export const MAX_EXCEPTION_DAYS = 365

/** The reason and end date of an exception, checked: a reason, and a date in the future at most a year away. */
export function checkedException(input: { reason: string; expiresOn: string }): { reason: string; until: Date } {
  const reason = input.reason.trim()
  if (reason.length < 3) throw new TimbreRefused('Say why the rule is set aside.', 'invalid_value', 'reason')
  const until = /^\d{4}-\d{2}-\d{2}$/.test(input.expiresOn) ? new Date(`${input.expiresOn}T23:59:59Z`) : null
  if (!until || Number.isNaN(until.getTime())) throw new TimbreRefused('Choose the date the exception ends.', 'invalid_value', 'expiresOn')
  const days = (until.getTime() - Date.now()) / DAY_MS
  if (days <= 0) throw new TimbreRefused('The date must be in the future.', 'invalid_value', 'expiresOn')
  if (days > MAX_EXCEPTION_DAYS) throw new TimbreRefused(`An exception can last at most ${MAX_EXCEPTION_DAYS} days. Choose an earlier date and renew it if you still need it.`, 'invalid_value', 'expiresOn')
  return { reason, until }
}

/** A core rule, or one of this workspace's own. */
export async function assertRule(db: Queryable, ctx: RequestContext, rule: string): Promise<void> {
  const known = CORE_RULES.some((r) => r.id === rule) || (rule.startsWith('custom:') && (await db.query('select 1 from core.timbre_rules where workspace_id = $1 and id::text = $2', [ctx.workspaceId, rule.slice(7)])).rows.length > 0)
  if (!known) throw new TimbreRefused('That is not a rule.', 'invalid_value', 'rule')
}

/** Sets one rule aside for one prototype until a date, with the reason. The date is required and at most a year away: an exception is a promise to come back, not a way to switch a rule off. */
export async function setException(db: Db, ctx: RequestContext, input: { rule: string; prototypeId: string; reason: string; expiresOn: string }): Promise<ExceptionRow> {
  const { reason, until } = checkedException(input)
  return db.transaction(async (tx) => {
    await assertRule(tx, ctx, input.rule)
    await getPrototype(tx, ctx, input.prototypeId)
    const r = (
      await tx.query(
        `insert into core.timbre_exceptions (workspace_id, rule_ref, prototype_id, reason, expires_at, created_by) values ($1, $2, $3, $4, $5, $6)
         on conflict (prototype_id, rule_ref) do update set reason = excluded.reason, expires_at = excluded.expires_at, created_by = excluded.created_by, created_at = now() returning id`,
        [ctx.workspaceId, input.rule, input.prototypeId, reason, until.toISOString(), ctx.userId],
      )
    ).rows[0]
    await audit(tx, ctx, 'core.timbre_exceptions', r.id, 'added', { rule: input.rule, prototype: input.prototypeId, until: until.toISOString() })
    await reevaluate(tx, ctx, input.prototypeId)
    const all = await listRules(tx, ctx)
    return all.exceptions.find((e) => e.id === r.id)!
  })
}

export async function deleteException(db: Db, ctx: RequestContext, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query('delete from core.timbre_exceptions where workspace_id = $1 and id = $2 returning rule_ref, prototype_id', [ctx.workspaceId, id])
    if (!r.rows[0]) throw new TimbreNotFound()
    await audit(tx, ctx, 'core.timbre_exceptions', id, 'removed', { rule: r.rows[0].rule_ref, prototype: r.rows[0].prototype_id })
    await reevaluate(tx, ctx, r.rows[0].prototype_id)
  })
}

export type DryRun = { inScope: number; checked: number; flagged: number; prototypes: { id: string; title: string; count: number; examples: string[] }[]; notChecked: { id: string; title: string }[] }

/** What a rule WOULD flag, worked out over the snapshot each prototype's newest check kept, without saving anything or opening a browser. Prototypes never checked are listed apart: they cannot be counted. */
export async function dryRun(db: Queryable, ctx: RequestContext, input: { template: string; params: unknown; severity: Severity; product: string | null; name?: string }): Promise<DryRun> {
  const p = checkRuleParams(input.template, input.params)
  if (!p.ok) throw new TimbreRefused(p.reason, 'invalid_value', p.field)
  const rows = (
    await db.query(
      `select p.id, p.title, (select snapshot from core.timbre_checks k where k.prototype_id = p.id and k.snapshot is not null order by k.checked_at desc, k.id limit 1) as snapshot
         from core.timbre_prototypes p where p.workspace_id = $1 and ($2::text is null or p.product = $2) order by p.title`,
      [ctx.workspaceId, input.product],
    )
  ).rows
  const rule: CustomRule = { id: 'dry-run', name: input.name?.trim() || 'Dry run', template: input.template, params: p.params, severity: input.severity, product: input.product }
  const out: DryRun = { inScope: rows.length, checked: 0, flagged: 0, prototypes: [], notChecked: [] }
  for (const r of rows) {
    if (!r.snapshot) { out.notChecked.push({ id: r.id, title: r.title }); continue }
    out.checked++
    const f = runCustom(rule, r.snapshot as Snapshot)
    if (f) { out.flagged++; out.prototypes.push({ id: r.id, title: r.title, count: f.count, examples: f.examples }) }
  }
  return out
}

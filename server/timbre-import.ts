// Harmonic step 2b: connecting a team's design system and importing it (David's decisions, 2026-12-09).
//
// A team's code never reaches us. `design-rules import` reads their token files, package and component folder on their machine and writes a results file
// (token values, component names and import paths, problems); that file is all that is uploaded, and it is read strictly (readImportFile: the wrong shape or
// anything but plain design data refuses it whole). Uploading it records what it read as the team's sources, with their health. Storybook is a saved link
// Harmonic never fetches; a GitHub repo comes with the hand-off step.
//
// Submitting an import makes its token values the workspace's draft (one system per workspace: the draft becomes exactly what was imported) and asks for
// version approval, as any release does (slice A5). Who may: anyone who can edit uploads and reviews; only an owner submits, because only an owner asks for a
// release. The import keeps which known system it was (Carbon, the shadcn starter), so the slot mappings that system has are offered.
import { chartBlockers, checkChartColours, importProblems, readImportFile, type ChartCheck, type ImportFile } from '@higherwave/design-rules'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { askToRelease, openProposalId } from './timbre-approval.js'
import { checkOverride, contrastReportBoth, darkId, defaultOf, CORE_ITEMS, itemById, resolve, resolveDark, type ContrastResult, type Overrides } from './timbre-core.js'
import { draftOverrides, TimbreNotFound, TimbreRefused } from './timbre.js'

export const MAX_IMPORT_BYTES = 1_000_000

export type SourceRow = {
  id: string
  kind: 'tokens' | 'package' | 'folder' | 'storybook'
  name: string
  url: string | null
  summary: { version?: string; read?: number; components?: number; problems?: number }
  lastImportId: string | null
  lastImportedAt: string | null
  updatedAt: string
}
export type ImportSummary = { id: string; system: string | null; problems: number; status: 'uploaded' | 'submitted'; uploadedAt: string; uploadedBy: string | null; submittedAt: string | null; tokenCount: number; componentCount: number }
export type TokenReview = { id: string; name: string; value: string; how: string; from: string | null; note: string | null; current: string; changes: boolean; refused: string | null }
export type ImportDetail = ImportSummary & {
  file: ImportFile
  /** Problems the file still has; it cannot be submitted while there are any. */
  fileProblems: string[]
  /** Each imported core token: the value, where it came from, the draft's value now, and why it would be refused. */
  tokens: TokenReview[]
  /** The colour pairs as the draft would stand after submitting. */
  contrast: ContrastResult[]
  chartChecks: ChartCheck[]
  /** Why submitting would be refused right now, in words; empty when it can go ahead. */
  blockers: string[]
}

const summaryOf = (r: Record<string, unknown>): ImportSummary => {
  const file = r.file as ImportFile
  return {
    id: r.id as string,
    system: (r.system as string | null) ?? null,
    problems: Number(r.problems),
    status: r.status as ImportSummary['status'],
    uploadedAt: new Date(r.uploaded_at as string).toISOString(),
    uploadedBy: (r.uploaded_by_name as string | null) ?? null,
    submittedAt: r.submitted_at ? new Date(r.submitted_at as string).toISOString() : null,
    tokenCount: file.tokens ? Object.values(file.tokens.core).filter((v) => v.how !== 'default').length : 0,
    componentCount: file.components.reduce((n, c) => n + c.items.filter((i) => i.kind === 'component').length, 0),
  }
}

/** The layer an import would make: every core token it found (not the ones it left at the core default), checked like any edit. */
function layerOf(file: ImportFile): { layer: Overrides; refused: Record<string, string> } {
  const layer: Overrides = {}
  const refused: Record<string, string> = {}
  for (const [id, v] of Object.entries(file.tokens?.core ?? {})) {
    if (v.how === 'default') continue
    const c = checkOverride(id, v.value)
    if (c.ok) { if (c.value !== itemById(id)!.default) layer[id] = c.value }
    else refused[id] = c.reason
  }
  // The dark theme the files set (older imports have none): colours only, checked like any edit, kept when it differs from Harmonic's dark default.
  for (const [id, v] of Object.entries(file.tokens?.dark ?? {})) {
    const key = darkId(id)
    const c = checkOverride(key, v.value)
    if (c.ok) { if (c.value !== defaultOf(key)) layer[key] = c.value }
    else refused[key] = c.reason
  }
  return { layer, refused }
}

function blockersOf(file: ImportFile, refused: Record<string, string>, contrast: ContrastResult[], charts: ChartCheck[]): string[] {
  const out = importProblems(file).map((p) => `The import file says: ${p}`)
  if (!file.tokens) out.push('The import has no tokens: run design-rules import with --tokens to read them.')
  for (const [id, reason] of Object.entries(refused)) out.push(`${itemById(id)?.name ?? id}: ${reason}`)
  for (const r of contrast) if (!r.pass) out.push(`${r.label} has a contrast of ${r.ratio} to 1; it needs ${r.needs} to 1.`)
  out.push(...chartBlockers(charts))
  return out
}

const SOURCE_COLUMNS = `s.id, s.kind, s.name, s.url, s.summary, s.last_import_id, s.updated_at, i.uploaded_at last_imported_at`
const sourceOf = (r: Record<string, unknown>): SourceRow => ({
  id: r.id as string,
  kind: r.kind as SourceRow['kind'],
  name: r.name as string,
  url: (r.url as string | null) ?? null,
  summary: (r.summary as SourceRow['summary']) ?? {},
  lastImportId: (r.last_import_id as string | null) ?? null,
  lastImportedAt: r.last_imported_at ? new Date(r.last_imported_at as string).toISOString() : null,
  updatedAt: new Date(r.updated_at as string).toISOString(),
})

export async function listTimbreSources(db: Queryable, ctx: RequestContext): Promise<{ sources: SourceRow[]; imports: ImportSummary[]; current: ImportSummary | null }> {
  const [sources, imports] = await Promise.all([
    db.query(`select ${SOURCE_COLUMNS} from core.timbre_sources s left join core.timbre_imports i on i.id = s.last_import_id where s.workspace_id = $1 order by s.kind, s.name`, [ctx.workspaceId]),
    db.query(
      `select i.*, u.display_name uploaded_by_name from core.timbre_imports i left join core.users u on u.id = i.uploaded_by where i.workspace_id = $1 order by i.uploaded_at desc limit 10`,
      [ctx.workspaceId],
    ),
  ])
  const all = imports.rows.map(summaryOf)
  // The system in force: the latest import that was submitted.
  return { sources: sources.rows.map(sourceOf), imports: all, current: all.find((i) => i.status === 'submitted') ?? null }
}

/** Keeps an uploaded results file, after reading it strictly, and records the sources it read with what it found in each. */
export async function uploadImport(db: Db, ctx: RequestContext, body: unknown): Promise<ImportDetail> {
  const read = readImportFile(body)
  if (!read.file) throw new TimbreRefused(read.problems[0], 'invalid_import', undefined, { problems: read.problems })
  const file = read.file
  const id = await db.transaction(async (tx) => {
    const row = (
      await tx.query(`insert into core.timbre_imports (workspace_id, file, system, problems, uploaded_by) values ($1, $2::jsonb, $3, $4, $5) returning id`, [
        ctx.workspaceId, JSON.stringify(file), file.system, importProblems(file).length, ctx.userId,
      ])
    ).rows[0].id as string
    const seen: { kind: SourceRow['kind']; name: string; summary: SourceRow['summary'] }[] = []
    for (const name of file.tokens?.files ?? []) seen.push({ kind: 'tokens', name, summary: { read: file.tokens!.read, problems: file.tokens!.problems.length } })
    for (const c of file.components) {
      const at = c.source === 'package' ? c.from.lastIndexOf('@') : -1
      const name = at > 0 ? c.from.slice(0, at) : c.from
      seen.push({ kind: c.source, name, summary: { ...(at > 0 ? { version: c.from.slice(at + 1) } : {}), components: c.items.filter((i) => i.kind === 'component').length, problems: c.problems.length } })
    }
    for (const s of seen)
      await tx.query(
        `insert into core.timbre_sources (workspace_id, kind, name, last_import_id, summary, created_by) values ($1, $2, $3, $4, $5::jsonb, $6)
         on conflict (workspace_id, kind, name) do update set last_import_id = excluded.last_import_id, summary = excluded.summary, updated_at = now()`,
        [ctx.workspaceId, s.kind, s.name, row, JSON.stringify(s.summary), ctx.userId],
      )
    return row
  })
  return getImport(db, ctx, id)
}

export async function getImport(db: Queryable, ctx: RequestContext, id: string): Promise<ImportDetail> {
  const r = (
    await db.query(`select i.*, u.display_name uploaded_by_name from core.timbre_imports i left join core.users u on u.id = i.uploaded_by where i.workspace_id = $1 and i.id = $2`, [ctx.workspaceId, id])
  ).rows[0]
  if (!r) throw new TimbreNotFound()
  const file = r.file as ImportFile
  const { layer, refused } = layerOf(file)
  const draft = resolve(await draftOverrides(db, ctx.workspaceId))
  const contrast = contrastReportBoth(layer)
  const chartChecks = checkChartColours(resolve(layer))
  // In the order the Design system page lists them.
  const core = file.tokens?.core ?? {}
  const tokens: TokenReview[] = CORE_ITEMS.filter((i) => i.id in core).map((i) => [i.id, core[i.id]] as const).map(([tid, v]) => ({
    id: tid,
    name: itemById(tid)?.name ?? tid,
    value: v.value,
    how: v.how,
    from: v.from,
    note: v.note ?? null,
    current: draft[tid] ?? '',
    changes: v.how !== 'default' && !(tid in refused) && (layer[tid] ?? itemById(tid)?.default) !== draft[tid],
    refused: refused[tid] ?? null,
  }))
  // The dark colours the files set follow the light ones, named as the dark theme.
  const darkNow = resolveDark(await draftOverrides(db, ctx.workspaceId))
  const dark = file.tokens?.dark ?? {}
  for (const i of CORE_ITEMS.filter((x) => x.id in dark)) {
    const v = dark[i.id]
    const key = darkId(i.id)
    tokens.push({ id: key, name: `${i.name} (dark theme)`, value: v.value, how: v.how, from: v.from, note: v.note ?? null, current: darkNow[i.id] ?? '', changes: !(key in refused) && (layer[key] ?? defaultOf(key)) !== darkNow[i.id], refused: refused[key] ?? null })
  }
  return { ...summaryOf(r), file, fileProblems: importProblems(file), tokens, contrast, chartChecks, blockers: r.status === 'submitted' ? [] : blockersOf(file, refused, contrast, chartChecks) }
}

/**
 * An owner submits an import: its token values become the draft, whole (one system per workspace), and version approval is asked for. If asking is
 * refused (nobody named to approve a stage, say), the draft goes back to what it was, so a refused submit changes nothing.
 */
export async function submitImport(db: Db, ctx: RequestContext, id: string): Promise<ImportDetail> {
  const detail = await getImport(db, ctx, id)
  if (detail.status === 'submitted') throw new TimbreRefused('This import was already submitted.', 'already_submitted')
  if (detail.blockers.length) throw new TimbreRefused(detail.blockers[0], 'import_blocked', undefined, { blockers: detail.blockers })
  if (await openProposalId(db, ctx.workspaceId)) throw new TimbreRefused('A version is already waiting for approval. Withdraw it first to submit an import.', 'already_asked')
  const { layer } = layerOf(detail.file)
  const before = await draftOverrides(db, ctx.workspaceId)
  const replace = async (overrides: Overrides) =>
    db.transaction(async (tx) => {
      await tx.query(`delete from core.timbre_overrides where workspace_id = $1`, [ctx.workspaceId])
      const rows = Object.entries(overrides).map(([item, value]) => ({ workspace_id: ctx.workspaceId, item, value, updated_by: ctx.userId }))
      if (rows.length) await insertMany(tx, 'core.timbre_overrides', rows)
    })
  await replace(layer)
  const what = detail.system === 'carbon' ? 'Harmonic' : detail.system === 'shadcn' ? 'the shadcn/ui starter' : 'an imported design system'
  const from = [...(detail.file.tokens?.files ?? []), ...detail.file.components.map((c) => c.from)].join(', ')
  let proposal: string
  try {
    proposal = await askToRelease(db, ctx, `Imported from ${what}${from ? ` (${from})` : ''}`.slice(0, 500))
  } catch (err) {
    await replace(before)
    throw err
  }
  await db.transaction(async (tx) => {
    await tx.query(`update core.timbre_imports set status = 'submitted', submitted_by = $3, submitted_at = now(), proposal_id = $4 where workspace_id = $1 and id = $2`, [ctx.workspaceId, id, ctx.userId, proposal])
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_imports', entity_id: id, verb: 'submitted', after: { system: detail.system, tokens: Object.keys(layer).length } }])
  })
  return getImport(db, ctx, id)
}

/** A Storybook link, saved so people can find it. Harmonic never fetches it. */
export async function addStorybook(db: Db, ctx: RequestContext, input: { name: string; url: string }): Promise<SourceRow> {
  const r = (
    await db.query(
      `insert into core.timbre_sources (workspace_id, kind, name, url, created_by) values ($1, 'storybook', $2, $3, $4)
       on conflict (workspace_id, kind, name) do update set url = excluded.url, updated_at = now() returning id`,
      [ctx.workspaceId, input.name.trim(), input.url.trim(), ctx.userId],
    )
  ).rows[0]
  const row = (await db.query(`select ${SOURCE_COLUMNS} from core.timbre_sources s left join core.timbre_imports i on i.id = s.last_import_id where s.id = $1`, [r.id])).rows[0]
  return sourceOf(row)
}

export async function removeTimbreSource(db: Db, ctx: RequestContext, id: string): Promise<void> {
  const r = await db.query(`delete from core.timbre_sources where workspace_id = $1 and id = $2 returning id`, [ctx.workspaceId, id])
  if (!r.rows.length) throw new TimbreNotFound()
}

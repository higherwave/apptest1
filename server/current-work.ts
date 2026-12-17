// Harmonic Current work, slice 1: a team uploads a built static page (a folder), gets versions of it, and opens a version through a link on
// the preview host (current-work-serve.ts). Files go to the file store (current-work-store.ts); the database keeps designs, versions with
// their file lists, and links. Only a hash of a link's token is kept: the token is shown once, when the link is made.
//
// Two kinds of link, one mechanism (a 256-bit random token as the first path segment, so a page's relative links keep working):
//   permanent  until revoked; made by owners and editors, for sharing
//   expiring   one hour; made for anyone in the workspace who opens the version in Harmonic (the "signed-in" link)
import { randomBytes, randomUUID } from 'node:crypto'
import { tokenHash } from './current-work-links.js'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { sourceKey, sourcePrefix, storeKey, typeOf, type FileStore, pictureKey } from './current-work-store.js'
import { zip } from './current-work-zip.js'
import { draftOverrides, latestVersion, same } from './timbre.js'
import { openProposalId } from './timbre-approval.js'
import { scanForData, type DataFlag } from './current-work-scan.js'
import type { Finding } from './timbre-rules.js'
import { tellOwner, WORK_STATUS_CHANGED, WORK_VERSION_ADDED } from './current-work-slack.js'
import { requirementsOf, type LinkedRequirement } from './current-work-final.js'
import { approvalsOf, type VersionApprovals } from './current-work-approvals.js'
import { figmaSendsOf, type FigmaSend } from './current-work-figma.js'
import { handoffRule, handoffsOf, workSettings, type HandoffState } from './current-work-handoff.js'

// A Vercel function takes at most 4.5 MB in one request; a design's own files are far smaller when it points at its design system's bundle
// (the plan's sizing). Larger uploads go straight to the store from the browser once the Blob store exists.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
export const MAX_FILES = 500
export const LINK_HOURS = 1

export class CurrentWorkRefused extends Error {
  constructor(message: string, public code: string, public field?: string, public status: 409 | 422 = 422, public extra?: Record<string, unknown>) {
    super(message)
  }
}
export class CurrentWorkNotFound extends Error {}

export type UploadFile = { path: string; body: Uint8Array; type: string }
/** pin: the released Harmonic version the design was built on, as the uploader says (undefined: the latest released one). note: what this version changes. */
export type Upload = { files: UploadFile[]; skipped: string[]; pin?: number; note: string | null; source: UploadFile[] }
// Slice 9a: the page's source, kept apart from the built files and never served. Text files only, so the personal-data scan can read them.
export const MAX_SOURCE_FILES = 300
export const MAX_SOURCE_BYTES = 1024 * 1024
const SOURCE_EXT = new Set(['tsx', 'ts', 'jsx', 'js', 'mjs', 'cjs', 'css', 'scss', 'json', 'md', 'html', 'svg', 'txt', 'yml', 'yaml'])
const SOURCE_TYPE = 'text/plain; charset=utf-8'

const hash = tokenHash
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._@+~-]*$/

/** A file's path inside the folder, or null when it is not a plain relative path. Hidden files (.DS_Store, .git/...) come back as 'hidden'. */
export function filePath(raw: string): string | 'hidden' | null {
  const parts = raw.replace(/^\.\//, '').split('/')
  if (!raw || raw.startsWith('/') || raw.includes('\\') || raw.includes('\0') || parts.some((p) => p === '' || p === '.' || p === '..')) return null
  if (parts.some((p) => p.startsWith('.'))) return 'hidden'
  return parts.every((p) => SEGMENT.test(p)) ? parts.join('/') : null
}

/**
 * Reads an upload: a multipart form whose file fields are named `file:<path in the folder>` (curl -F "file:css/app.css=@css/app.css").
 * Refuses anything that is not a web file, a path that tries to leave the folder, a folder with no index.html at its top, and more than the limits.
 */
export async function readUpload(form: FormData): Promise<Upload> {
  const files: UploadFile[] = []
  const skipped: string[] = []
  const refusedTypes: string[] = []
  let total = 0
  for (const [field, value] of form.entries()) {
    if (!field.startsWith('file:')) continue
    if (typeof value === 'string') throw new CurrentWorkRefused(`${field.slice(5)} is not a file.`, 'invalid_upload', 'files')
    const path = filePath(field.slice(5))
    if (path === null) throw new CurrentWorkRefused(`"${field.slice(5).slice(0, 120)}" is not a path inside the folder.`, 'invalid_upload', 'files')
    if (path === 'hidden') { skipped.push(field.slice(5)); continue }
    const type = typeOf(path)
    if (!type) { refusedTypes.push(path); continue }
    const body = new Uint8Array(await value.arrayBuffer())
    total += body.byteLength
    files.push({ path, body, type })
  }
  // The source folder (fields `source:<path>`): text files of the page's source, with dependencies and hidden files left out.
  const source: UploadFile[] = []
  const refusedSource: string[] = []
  let sourceTotal = 0
  for (const [field, value] of form.entries()) {
    if (!field.startsWith('source:')) continue
    const raw = field.slice(7)
    if (typeof value === 'string') throw new CurrentWorkRefused(`${raw} is not a file.`, 'invalid_upload', 'source')
    const path = filePath(raw)
    if (path === null) throw new CurrentWorkRefused(`"${raw.slice(0, 120)}" is not a path inside the source folder.`, 'invalid_upload', 'source')
    if (path === 'hidden' || path.split('/').includes('node_modules')) { skipped.push(`source/${raw}`); continue }
    if (!SOURCE_EXT.has(path.split('.').pop()?.toLowerCase() ?? '')) { refusedSource.push(path); continue }
    const body = new Uint8Array(await value.arrayBuffer())
    sourceTotal += body.byteLength
    source.push({ path, body, type: SOURCE_TYPE })
  }
  if (refusedSource.length) throw new CurrentWorkRefused(`Only text source files can be uploaded as source (TypeScript, JavaScript, styles, JSON, Markdown, HTML, SVG). Not: ${refusedSource.slice(0, 5).join(', ')}${refusedSource.length > 5 ? ` and ${refusedSource.length - 5} more` : ''}.`, 'invalid_upload', 'source')
  if (source.length > MAX_SOURCE_FILES) throw new CurrentWorkRefused(`The source can hold up to ${MAX_SOURCE_FILES} files.`, 'too_large', 'source')
  if (sourceTotal > MAX_SOURCE_BYTES) throw new CurrentWorkRefused(`The source can be up to ${MAX_SOURCE_BYTES / 1024 / 1024} MB.`, 'too_large', 'source')
  if (new Set(source.map((f) => f.path)).size !== source.length) throw new CurrentWorkRefused('The same source file is in the upload twice.', 'invalid_upload', 'source')
  source.sort((a, b) => (a.path < b.path ? -1 : 1))
  if (refusedTypes.length) throw new CurrentWorkRefused(`Only the files of a built web page can be uploaded (HTML, CSS, JavaScript, JSON, images and fonts). Not: ${refusedTypes.slice(0, 5).join(', ')}${refusedTypes.length > 5 ? ` and ${refusedTypes.length - 5} more` : ''}.`, 'invalid_upload', 'files')
  if (!files.length) throw new CurrentWorkRefused('The upload has no files.', 'invalid_upload', 'files')
  if (files.length > MAX_FILES) throw new CurrentWorkRefused(`A version can hold up to ${MAX_FILES} files.`, 'too_large', 'files')
  if (total + sourceTotal > MAX_UPLOAD_BYTES) throw new CurrentWorkRefused(`A version can be up to ${MAX_UPLOAD_BYTES / 1024 / 1024} MB, source included. Point the page at its design system's bundle instead of including it.`, 'too_large', 'files')
  if (new Set(files.map((f) => f.path)).size !== files.length) throw new CurrentWorkRefused('The same file is in the upload twice.', 'invalid_upload', 'files')
  if (!files.some((f) => f.path === 'index.html')) throw new CurrentWorkRefused('The folder needs an index.html at its top.', 'invalid_upload', 'files')
  files.sort((a, b) => (a.path < b.path ? -1 : 1))
  const pinRaw = form.get('harmonic_version')
  let pin: number | undefined
  if (typeof pinRaw === 'string' && pinRaw.trim()) {
    pin = Number(pinRaw.trim())
    if (!Number.isInteger(pin) || pin < 1) throw new CurrentWorkRefused('harmonic_version is the number of a released design system version.', 'invalid_upload', 'harmonic_version')
  }
  const noteRaw = form.get('note')
  const note = typeof noteRaw === 'string' && noteRaw.trim() ? noteRaw.trim() : null
  if (note && note.length > 500) throw new CurrentWorkRefused('Keep the note to 500 characters.', 'invalid_upload', 'note')
  return { files, skipped, pin, note, source }
}

/** The version a new upload is pinned to: the one it names, which must have been released, else the latest released one (null when there is none). */
async function pinFor(tx: Queryable, ctx: RequestContext, pin: number | undefined): Promise<number | null> {
  if (pin === undefined) return (await latestVersion(tx, ctx.workspaceId))?.number ?? null
  if (!(await tx.query('select 1 from core.timbre_versions where workspace_id = $1 and number = $2', [ctx.workspaceId, pin])).rows[0]) {
    throw new CurrentWorkRefused(`Design system version ${pin} has not been released.`, 'invalid_upload', 'harmonic_version')
  }
  return pin
}

const audit = (tx: Queryable, ctx: RequestContext, entity: string, id: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity, entity_id: id, verb, after }])

/** Writes the files first, then records the version; if recording fails, the files are removed again, so the store never keeps an unlisted version. */
async function storeVersion(db: Db, store: FileStore, ctx: RequestContext, upload: Upload, record: (tx: Queryable, versionId: string, files: unknown[], bytes: number, flags: string) => Promise<void>) {
  const versionId = randomUUID()
  // The source is scanned with the built files (its paths say so), so a name, address or key left in it is flagged too.
  const flags = JSON.stringify(scanForData([...upload.files, ...upload.source.map((f) => ({ ...f, path: `source/${f.path}` }))]))
  const listed = upload.files.map((f) => ({ path: f.path, bytes: f.body.byteLength, type: f.type }))
  const bytes = listed.reduce((n, f) => n + f.bytes, 0)
  const listedSource = upload.source.map((f) => ({ path: f.path, bytes: f.body.byteLength, type: f.type }))
  const sourceBytes = listedSource.reduce((n, f) => n + f.bytes, 0)
  try {
    for (const f of upload.files) await store.put(storeKey(ctx.workspaceId, versionId, f.path), f.body, f.type)
    for (const f of upload.source) await store.put(sourceKey(ctx.workspaceId, versionId, f.path), f.body, f.type)
    await db.transaction(async (tx) => {
      await record(tx, versionId, listed, bytes, flags)
      if (listedSource.length) await tx.query('update core.work_versions set source = $2::jsonb, source_bytes = $3 where id = $1', [versionId, JSON.stringify(listedSource), sourceBytes])
    })
  } catch (err) {
    await store.deletePrefix(`${ctx.workspaceId}/${versionId}`).catch(() => undefined)
    await store.deletePrefix(sourcePrefix(ctx.workspaceId, versionId)).catch(() => undefined)
    throw err
  }
  return { versionId, flags: JSON.parse(flags) as DataFlag[] }
}

/** A design's name as it is kept: trimmed, with single spaces. */
export const designName = (raw: string) => raw.trim().replace(/\s+/g, ' ')

// A name belongs to one design in a workspace (capitals and spacing aside), so publishing that name again can only mean another version of it
// (design-rules publish asks first). Designs that already shared a name before this rule keep it until one is renamed.
async function assertNameFree(db: Queryable, ctx: RequestContext, name: string, except: string | null = null) {
  const taken = (await db.query(
    `select d.id, d.name, coalesce(o.display_name, o.email) as owner_name, (select count(*)::int from core.work_versions v where v.design_id = d.id) as versions
       from core.work_designs d left join core.users o on o.id = d.owner_id
      where d.workspace_id = $1 and lower(regexp_replace(btrim(d.name), '\\s+', ' ', 'g')) = lower($2) and ($3::uuid is null or d.id <> $3::uuid)
      order by d.created_at limit 1`,
    [ctx.workspaceId, designName(name), except],
  )).rows[0]
  if (!taken) return
  throw new CurrentWorkRefused(
    `“${taken.name}” is already in Current work (${taken.versions} ${taken.versions === 1 ? 'version' : 'versions'}, owner ${taken.owner_name ?? 'nobody'}). Add a version to it, or use another name.`,
    'name_taken', 'name', 409, { designId: taken.id },
  )
}

/** Held to the end of the transaction, so two people cannot take the same name at once. */
const lockName = (tx: Queryable, ctx: RequestContext, name: string) => tx.query('select pg_advisory_xact_lock(hashtext($1))', [`work-name:${ctx.workspaceId}:${designName(name).toLowerCase()}`])

export async function createDesign(db: Db, store: FileStore, ctx: RequestContext, name: string, upload: Upload): Promise<DesignDetail> {
  const designId = randomUUID()
  name = designName(name)
  // Asked before any file is stored, and again under the lock below.
  await assertNameFree(db, ctx, name)
  await storeVersion(db, store, ctx, upload, async (tx, versionId, files, bytes, flags) => {
    await lockName(tx, ctx, name)
    await assertNameFree(tx, ctx, name)
    const pin = await pinFor(tx, ctx, upload.pin)
    await tx.query('insert into core.work_designs (id, workspace_id, name, created_by, owner_id) values ($1, $2, $3, $4, $4)', [designId, ctx.workspaceId, name, ctx.userId])
    await tx.query(
      'insert into core.work_versions (id, workspace_id, design_id, number, files, file_count, total_bytes, uploaded_by, harmonic_version, note, data_flags) values ($1, $2, $3, 1, $4, $5, $6, $7, $8, $9, $10::jsonb)',
      [versionId, ctx.workspaceId, designId, JSON.stringify(files), files.length, bytes, ctx.userId, pin, upload.note, flags],
    )
    await audit(tx, ctx, 'core.work_designs', designId, 'uploaded', { name, version: 1, files: files.length, bytes, harmonicVersion: pin })
  })
  return getDesign(db, ctx, designId)
}

export async function addVersion(db: Db, store: FileStore, ctx: RequestContext, designId: string, upload: Upload): Promise<DesignDetail> {
  if (!(await db.query('select 1 from core.work_designs where workspace_id = $1 and id = $2', [ctx.workspaceId, designId])).rows[0]) throw new CurrentWorkNotFound()
  await storeVersion(db, store, ctx, upload, async (tx, versionId, files, bytes, flags) => {
    // The design row is locked so two uploads at once cannot take the same number.
    await tx.query('select id from core.work_designs where workspace_id = $1 and id = $2 for update', [ctx.workspaceId, designId])
    const n = (await tx.query('select coalesce(max(number), 0)::int + 1 as n from core.work_versions where design_id = $1', [designId])).rows[0].n as number
    const pin = await pinFor(tx, ctx, upload.pin)
    await tx.query(
      'insert into core.work_versions (id, workspace_id, design_id, number, files, file_count, total_bytes, uploaded_by, harmonic_version, note, data_flags) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)',
      [versionId, ctx.workspaceId, designId, n, JSON.stringify(files), files.length, bytes, ctx.userId, pin, upload.note, flags],
    )
    await tx.query('update core.work_designs set updated_at = now() where id = $1', [designId])
    await audit(tx, ctx, 'core.work_designs', designId, 'uploaded', { version: n, files: files.length, bytes, harmonicVersion: pin })
    await tellOwner(tx, { workspaceId: ctx.workspaceId, actorId: ctx.userId, actorName: ctx.displayName ?? null, designId, kind: WORK_VERSION_ADDED, key: `work:version:${versionId}`, payload: { version: n } })
  })
  return getDesign(db, ctx, designId)
}

export type LinkSummary = { id: string; kind: 'permanent' | 'expiring'; expiresAt: string | null; revokedAt: string | null; createdAt: string }
/** The rendered check's result on a version (current-work-publish.ts), or null before it is checked. */
export type VersionCheckSummary = { score: number; errors: number; warnings: number; findings: Finding[]; checkedAt: string; checkedBy: string | null }
export type VersionSummary = {
  /** Whether its check kept a picture of it. */
  picture: boolean
  id: string; number: number; fileCount: number; totalBytes: number; files: { path: string; bytes: number; type: string }[]; uploadedBy: string | null; createdAt: string; harmonicVersion: number | null; note: string | null; links: LinkSummary[]
  check: VersionCheckSummary | null
  /** What the personal-data scan found (kind, file, count); null for a version uploaded before the scan existed. */
  dataFlags: DataFlag[] | null
  /** The version's post in its design's Slack channel (slice 5), where people comment on it; null when it was not posted. */
  slackThread: string | null
  /** Slice 6: when the version was flagged final, and by whom; null when it is not final. */
  final: { at: string; by: string | null } | null
  /** Slice 9a: the page's source kept with the version (never served); null when none was uploaded. */
  source: { fileCount: number; totalBytes: number; files: { path: string; bytes: number }[] } | null
  /** Slice 9b: whether the version can be handed off to engineering now (and if not why), and its handoffs so far. */
  handoff: HandoffState
  /** Slice 10: when people said they sent the version to Figma (newest first), with the Figma address if they gave one. */
  figma: FigmaSend[]
  /** The Signal Flow requirements whose design this version is, in teams the caller can see; hiddenRequirements counts the others. */
  requirements: LinkedRequirement[]
  hiddenRequirements: number
  /** Slice 7: the version's latest production and gallery approval requests (open first), each null when never asked for. */
  approvals: VersionApprovals
  /** Slice 7: the Prototype gallery entry that points at this version, or null. */
  galleryEntry: string | null
}
// Slice 3: a design's status (David, 2026-12-15). Set aside keeps it out of the default list; nothing is deleted (only the workspace owner deletes, slice 8).
export const DESIGN_STATUSES = ['exploring', 'in_review', 'set_aside'] as const
export type DesignStatus = (typeof DESIGN_STATUSES)[number]
export type Person = { id: string; name: string }
export type DesignSummary = { latestVersionId: string | null; latestPicture: boolean;
  id: string; name: string; status: DesignStatus; tags: string[]; owner: Person | null; createdBy: string | null
  versions: number; latestVersion: number | null; latestAt: string | null; latestNote: string | null; harmonicVersion: number | null
  /** The newest version flagged final (slice 6), or null. */
  finalVersion: number | null
}
/** status: one status, 'all', or nothing for the working list (everything but set aside). q: words in the name, the owner, a tag or a version's note. */
export type DesignFilter = { q?: string; status?: string; owner?: string; tag?: string }
export type DesignList = { designs: DesignSummary[]; facets: { statuses: DesignStatus[]; owners: Person[]; tags: string[] }; setAside: number }
/**
 * Where the workspace's design system stands, so a screen can warn a version pinned to an older one: the latest released version, the number
 * an open approval would release (null when none is open), and whether the draft has changes not yet asked for.
 */
export type DesignSystemState = { released: number | null; inReview: number | null; draftChanged: boolean }
export type DesignDetail = {
  id: string; name: string; status: DesignStatus; tags: string[]; owner: Person | null; createdBy: string | null; createdAt: string; designSystem: DesignSystemState; versions: VersionSummary[]
  /** Where the design's conversation is (slice 5): the channel name, and whether the workspace has Slack connected (filled in by the API). */
  slack: { channel: string | null; connected: boolean }
}

export async function designSystemState(db: Queryable, workspaceId: string): Promise<DesignSystemState> {
  const latest = await latestVersion(db, workspaceId)
  const released = latest?.number ?? null
  const inReview = (await openProposalId(db, workspaceId)) ? (released ?? 0) + 1 : null
  const draft = await draftOverrides(db, workspaceId)
  const draftChanged = latest ? !same(draft, latest.overrides) : Object.keys(draft).length > 0
  return { released, inReview, draftChanged }
}

const sourceOf = (v: Record<string, any>): VersionSummary['source'] => {
  const files = (typeof v.source === 'string' ? JSON.parse(v.source) : v.source) as { path: string; bytes: number }[] | null
  return files?.length ? { fileCount: files.length, totalBytes: Number(v.source_bytes), files: files.map((f) => ({ path: f.path, bytes: f.bytes })) } : null
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

const LIST = `
  select d.id, d.name, d.status, d.tags, d.owner_id, coalesce(o.display_name, o.email) as owner_name, c.display_name as created_by_name, d.updated_at,
         (select count(*)::int from core.work_versions v where v.design_id = d.id) as versions,
         l.id as latest_id, l.picture_type as latest_picture, l.number as latest_number, l.created_at as latest_at, l.note as latest_note, l.harmonic_version,
         (select max(number) from core.work_versions f where f.design_id = d.id and f.final_at is not null) as final_number
    from core.work_designs d
    left join core.users o on o.id = d.owner_id
    left join core.users c on c.id = d.created_by
    left join lateral (select id, picture_type, number, created_at, note, harmonic_version from core.work_versions v where v.design_id = d.id order by number desc limit 1) l on true`

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const like = (q: string) => `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`

export async function listDesigns(db: Queryable, ctx: RequestContext, f: DesignFilter = {}): Promise<DesignList> {
  const where = ['d.workspace_id = $1']
  const params: unknown[] = [ctx.workspaceId]
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replaceAll('?', `$${params.length}`)) }
  if (f.status !== 'all') {
    if (f.status === 'set_aside') where.push(`d.status = 'set_aside'`)
    else {
      where.push(`d.status <> 'set_aside'`)
      // A design is in review until one of its versions is marked final.
      const final = 'exists (select 1 from core.work_versions fv where fv.design_id = d.id and fv.final_at is not null)'
      if (f.status === 'final') where.push(final)
      else if (f.status === 'in_review') where.push(`not ${final}`)
    }
  }
  if (f.owner && UUID.test(f.owner)) add('d.owner_id = ?', f.owner)
  if (f.tag) add('? = any(d.tags)', f.tag)
  if (f.q?.trim()) {
    add(
      `(d.name ilike ? or coalesce(o.display_name, o.email, '') ilike ? or exists (select 1 from unnest(d.tags) t where t ilike ?)
        or exists (select 1 from core.work_versions v where v.design_id = d.id and v.note ilike ?))`,
      like(f.q.trim()),
    )
  }
  const rows = (await db.query(`${LIST} where ${where.join(' and ')} order by coalesce(l.created_at, d.updated_at) desc, d.name`, params)).rows
  const all = (
    await db.query(`select d.status, d.tags, d.owner_id, coalesce(o.display_name, o.email) as owner_name from core.work_designs d left join core.users o on o.id = d.owner_id where d.workspace_id = $1`, [ctx.workspaceId])
  ).rows
  const owners = new Map<string, string>()
  for (const r of all) if (r.owner_id) owners.set(r.owner_id, r.owner_name ?? 'Someone')
  return {
    designs: rows.map(summary),
    facets: {
      statuses: DESIGN_STATUSES.filter((st) => all.some((r) => r.status === st)),
      owners: [...owners].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      tags: [...new Set(all.flatMap((r) => (r.tags ?? []) as string[]))].sort((a, b) => a.localeCompare(b)),
    },
    setAside: all.filter((r) => r.status === 'set_aside').length,
  }
}

const person = (id: unknown, name: unknown): Person | null => (id ? { id: id as string, name: (name as string | null) ?? 'Someone' } : null)
function summary(r: Record<string, any>): DesignSummary {
  return {
    id: r.id, name: r.name, status: r.status, tags: r.tags ?? [], owner: person(r.owner_id, r.owner_name), createdBy: r.created_by_name ?? null,
    versions: r.versions, latestVersion: r.latest_number ?? null, latestVersionId: r.latest_id ?? null, latestPicture: !!r.latest_picture, latestAt: iso(r.latest_at), latestNote: r.latest_note ?? null, harmonicVersion: r.harmonic_version ?? null,
    finalVersion: r.final_number ?? null,
  }
}

/** confirmChecks: the person has seen that the latest version has errors, or was never checked, and sends it to review anyway. */
export type DesignChange = { name?: string; status?: DesignStatus; tags?: string[]; takeOwnership?: boolean; confirmChecks?: boolean; slackChannel?: string | null }

/** Owners and editors change a design's name, status and tags, or take it over (a design left by someone who has gone). Audited. */
export async function updateDesign(db: Db, ctx: RequestContext, id: string, change: DesignChange): Promise<DesignDetail> {
  const sets: string[] = []
  const params: unknown[] = [ctx.workspaceId, id]
  const set = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`) }
  const renamed = change.name === undefined ? undefined : designName(change.name)
  if (renamed !== undefined) set('name', renamed)
  if (change.status !== undefined) set('status', change.status)
  if (change.tags !== undefined) set('tags', [...new Set(change.tags)])
  if (change.takeOwnership) set('owner_id', ctx.userId)
  if (change.slackChannel !== undefined) set('slack_channel', change.slackChannel)
  if (sets.length) {
    await db.transaction(async (tx) => {
      // Into review: a version with errors, or one never checked, goes only once the person has confirmed it (David, 2026-12-16: warn, never block).
      const prior = (await tx.query('select status from core.work_designs where workspace_id = $1 and id = $2 for update', [ctx.workspaceId, id])).rows[0]
      if (!prior) throw new CurrentWorkNotFound()
      if (renamed !== undefined) {
        await lockName(tx, ctx, renamed)
        await assertNameFree(tx, ctx, renamed, id)
      }
      const concern = change.status === 'in_review' && prior.status !== 'in_review' ? await reviewConcern(tx, ctx.workspaceId, id) : null
      if (concern && !change.confirmChecks) {
        const msg = concern.errors === null ? `Version ${concern.version} has not been checked yet.` : `Version ${concern.version} has ${concern.errors} ${concern.errors === 1 ? 'error' : 'errors'} from its check.`
        throw new CurrentWorkRefused(`${msg} Confirm to send it to review anyway.`, 'check_concern', 'status', 409, concern)
      }
      const r = await tx.query(`update core.work_designs set ${sets.join(', ')}, updated_at = now() where workspace_id = $1 and id = $2 returning id`, params)
      if (!r.rows[0]) throw new CurrentWorkNotFound()
      const fields = Object.keys(change).filter((k) => k !== 'confirmChecks' && change[k as keyof DesignChange] !== undefined && change[k as keyof DesignChange] !== false)
      await audit(tx, ctx, 'core.work_designs', id, 'changed', {
        fields, ...(change.status ? { status: change.status } : {}), ...(change.slackChannel !== undefined ? { slackChannel: change.slackChannel } : {}), ...(concern ? { reviewedDespite: concern } : {}),
      })
      if (change.status && change.status !== prior.status) {
        await tellOwner(tx, { workspaceId: ctx.workspaceId, actorId: ctx.userId, actorName: ctx.displayName ?? null, designId: id, kind: WORK_STATUS_CHANGED, key: `work:status:${id}:${randomUUID()}`, payload: { status: change.status } })
      }
    })
  }
  return getDesign(db, ctx, id)
}

/** Why moving a design to In review needs a confirmation, or null when it does not: its latest version has errors, or was never checked. */
export async function reviewConcern(db: Queryable, workspaceId: string, designId: string): Promise<{ version: number; errors: number | null } | null> {
  const v = (await db.query('select number, check_errors, checked_at from core.work_versions where workspace_id = $1 and design_id = $2 order by number desc limit 1', [workspaceId, designId])).rows[0]
  if (!v) return null
  if (!v.checked_at) return { version: v.number, errors: null }
  return v.check_errors > 0 ? { version: v.number, errors: v.check_errors } : null
}

export async function getDesign(db: Queryable, ctx: RequestContext, id: string): Promise<DesignDetail> {
  const d = (
    await db.query(
      `select d.id, d.name, d.status, d.tags, d.owner_id, coalesce(o.display_name, o.email) as owner_name, d.created_at, u.display_name, d.slack_channel
         from core.work_designs d left join core.users u on u.id = d.created_by left join core.users o on o.id = d.owner_id where d.workspace_id = $1 and d.id = $2`,
      [ctx.workspaceId, id],
    )
  ).rows[0]
  if (!d) throw new CurrentWorkNotFound()
  const versions = (
    await db.query(
      `select v.*, u.display_name, c.display_name as checker_name, f.display_name as final_name from core.work_versions v left join core.users u on u.id = v.uploaded_by
         left join core.users c on c.id = v.checked_by left join core.users f on f.id = v.final_by where v.design_id = $1 order by v.number desc`,
      [id],
    )
  ).rows
  const links = (await db.query('select id, version_id, kind, expires_at, revoked_at, created_at from core.work_links where workspace_id = $1 and version_id = any($2::uuid[]) order by created_at desc', [ctx.workspaceId, versions.map((v) => v.id)])).rows
  const linked = await requirementsOf(db, ctx, id)
  const approvals = await approvalsOf(db, ctx, versions.map((v) => v.id as string))
  const gallery = new Map<string, string>()
  for (const g of (await db.query('select id, work_version_id from core.timbre_prototypes where workspace_id = $1 and work_version_id = any($2::uuid[])', [ctx.workspaceId, versions.map((v) => v.id)])).rows) gallery.set(g.work_version_id, g.id)
  const settings = await workSettings(db, ctx.workspaceId)
  const handoffs = await handoffsOf(db, ctx.workspaceId, id)
  const figmas = await figmaSendsOf(db, ctx.workspaceId, id)
  const threads = new Map<string, string>()
  for (const p of (await db.query(`select version_id, permalink from core.work_slack_posts where workspace_id = $1 and design_id = $2 and kind = 'version' and status = 'sent' and permalink is not null`, [ctx.workspaceId, id])).rows) threads.set(p.version_id, p.permalink)
  return {
    id: d.id, name: d.name, status: d.status, tags: d.tags ?? [], owner: person(d.owner_id, d.owner_name), createdBy: d.display_name ?? null, createdAt: iso(d.created_at)!, designSystem: await designSystemState(db, ctx.workspaceId),
    slack: { channel: d.slack_channel ?? null, connected: false },
    versions: versions.map((v) => ({
      id: v.id, number: v.number, fileCount: v.file_count, totalBytes: Number(v.total_bytes), files: typeof v.files === 'string' ? JSON.parse(v.files) : v.files, uploadedBy: v.display_name ?? null, createdAt: iso(v.created_at)!,
      harmonicVersion: v.harmonic_version ?? null, note: v.note ?? null,
      check: v.checked_at
        ? { score: v.check_score, errors: v.check_errors, warnings: v.check_warnings, findings: (typeof v.check_findings === 'string' ? JSON.parse(v.check_findings) : v.check_findings) ?? [], checkedAt: iso(v.checked_at)!, checkedBy: v.checker_name ?? null }
        : null,
      dataFlags: v.data_flags == null ? null : typeof v.data_flags === 'string' ? JSON.parse(v.data_flags) : v.data_flags,
      slackThread: threads.get(v.id) ?? null,
      source: sourceOf(v),
      picture: !!v.picture_type,
      figma: figmas.get(v.id) ?? [],
      handoff: (() => { const r = handoffRule({ final: !!v.final_at, production: approvals.get(v.id)?.production?.status ?? null }, settings.productionRequired, v.number); return { ready: r.ready, reason: r.reason, done: handoffs.get(v.id) ?? [] } })(),
      final: v.final_at ? { at: iso(v.final_at)!, by: v.final_name ?? null } : null,
      requirements: linked.byVersion.get(v.id) ?? [],
      hiddenRequirements: linked.hidden.get(v.id) ?? 0,
      approvals: approvals.get(v.id) ?? { production: null, gallery: null },
      galleryEntry: gallery.get(v.id) ?? null,
      // Expiring links are short-lived and made on every open; only the permanent ones are worth listing.
      links: links.filter((l) => l.version_id === v.id && l.kind === 'permanent').map((l) => ({ id: l.id, kind: l.kind, expiresAt: iso(l.expires_at), revokedAt: iso(l.revoked_at), createdAt: iso(l.created_at)! })),
    })),
  }
}

/** The picture a version's check kept. */
export async function versionPicture(db: Queryable, store: FileStore, ctx: RequestContext, versionId: string): Promise<{ type: string; data: Uint8Array }> {
  if (!UUID.test(versionId)) throw new CurrentWorkNotFound()
  const v = (await db.query('select picture_type from core.work_versions where workspace_id = $1 and id = $2', [ctx.workspaceId, versionId])).rows[0]
  const file = v?.picture_type ? await store.get(pictureKey(ctx.workspaceId, versionId)) : null
  if (!file) throw new CurrentWorkNotFound()
  return { type: v.picture_type as string, data: file.body }
}

/** Makes a link to one version. The token is in the answer and nowhere else. */
export async function createLink(db: Db, ctx: RequestContext, versionId: string, kind: 'permanent' | 'expiring', previewUrl: string): Promise<{ id: string; kind: string; url: string; expiresAt: string | null }> {
  const token = randomBytes(32).toString('base64url')
  const id = await db.transaction(async (tx) => {
    const v = (await tx.query('select design_id from core.work_versions where workspace_id = $1 and id = $2', [ctx.workspaceId, versionId])).rows[0]
    if (!v) throw new CurrentWorkNotFound()
    const r = (
      await tx.query(
        `insert into core.work_links (workspace_id, version_id, token_hash, kind, expires_at, created_by)
         values ($1, $2, $3, $4, case when $4 = 'expiring' then now() + make_interval(hours => $5) end, $6) returning id, expires_at`,
        [ctx.workspaceId, versionId, hash(token), kind, LINK_HOURS, ctx.userId],
      )
    ).rows[0]
    // Who may see a version changes when a permanent link is made: that is audited. An expiring link is the person's own way in, like opening a page.
    if (kind === 'permanent') await audit(tx, ctx, 'core.work_links', r.id, 'link_created', { version: versionId, kind })
    return { id: r.id as string, expiresAt: iso(r.expires_at) }
  })
  return { id: id.id, kind, url: `${previewUrl.replace(/\/+$/, '')}/p/${token}/`, expiresAt: id.expiresAt }
}

/**
 * A version as a zip of its files, for owners and editors (no lock-in: every version can leave as a plain folder). Taking files out is audited.
 * The zip is a download (an attachment), never a page: the files inside are only ever opened by the preview host.
 */
export async function versionZip(db: Db, store: FileStore, ctx: RequestContext, versionId: string): Promise<{ name: string; body: Uint8Array }> {
  const v = (
    await db.query('select v.number, v.files, v.source, d.name, d.id as design_id from core.work_versions v join core.work_designs d on d.id = v.design_id where v.workspace_id = $1 and v.id = $2', [ctx.workspaceId, versionId])
  ).rows[0]
  if (!v) throw new CurrentWorkNotFound()
  const listed = (typeof v.files === 'string' ? JSON.parse(v.files) : v.files) as { path: string }[]
  const entries = []
  for (const f of listed) {
    const got = await store.get(storeKey(ctx.workspaceId, versionId, f.path))
    if (!got) throw new Error('current work: a listed file is missing from the store')
    entries.push({ path: f.path, body: got.body })
  }
  // The source goes in a folder of its own, for owners and editors (this route is theirs alone).
  const source = (typeof v.source === 'string' ? JSON.parse(v.source) : v.source) as { path: string }[]
  for (const f of source ?? []) {
    const got = await store.get(sourceKey(ctx.workspaceId, versionId, f.path))
    if (!got) throw new Error('current work: a listed source file is missing from the store')
    entries.push({ path: `source/${f.path}`, body: got.body })
  }
  await db.transaction((tx) => audit(tx, ctx, 'core.work_designs', v.design_id, 'exported', { version: v.number, files: entries.length }))
  const slug = String(v.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'design'
  return { name: `${slug}-v${v.number}.zip`, body: zip(entries) }
}

export async function revokeLink(db: Db, ctx: RequestContext, linkId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.query('update core.work_links set revoked_at = now() where workspace_id = $1 and id = $2 and revoked_at is null returning id', [ctx.workspaceId, linkId])
    if (!r.rows[0]) throw new CurrentWorkNotFound()
    await audit(tx, ctx, 'core.work_links', linkId, 'link_revoked', {})
  })
}

// The lookup the preview host makes lives in current-work-links.ts, so the preview host's deployment bundles only that.
export { versionForToken } from './current-work-links.js'

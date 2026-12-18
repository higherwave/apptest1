// The Block gate (slice D, 2026-12-18). A Block refuses: before a design is stored when the files themselves show it (precheckFiles), and before it is promoted
// (a gallery or production request) when its newest check has a gap. Each refusal says what to change, in words an AI helper can act on, and is counted by rule only;
// nothing a refusal keeps names a person's files or page text. A Warn is allowed into production but never into the gallery: what Harmonic recommends has no gaps.
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { CurrentWorkRefused, type Upload } from './current-work.js'
import type { RequestContext } from './context.js'
import { flagFor, ruleFor, type Flag } from './timbre-rules.js'
import { teamFlags } from './timbre.js'

export type GateFinding = { rule: string; title: string; flag: Flag; fix: string; count: number; where: string[] }

const describe = (rule: string, flags: Record<string, string>, fallback: Flag, name?: string): { rule: string; title: string; flag: Flag; fix: string } => {
  const u = ruleFor(rule)
  if (u) return { rule: u.id, title: u.title, flag: flagFor(u.id, flags), fix: u.fix }
  return { rule, title: name ?? 'A rule of your own', flag: fallback, fix: `Change the page so it meets your rule “${name ?? rule}”.` }
}

/** What the words of a refusal say: each rule once, with how many places and what to do. */
export const refusalText = (findings: GateFinding[]): string =>
  findings.map((f) => `- ${f.title}${f.count > 1 ? ` (${f.count} places${f.where.length ? `, for example ${f.where.slice(0, 2).join(', ')}` : ''})` : f.where.length ? ` (${f.where[0]})` : ''}. To fix: ${f.fix}`).join('\n')

// ---- Before it is stored ------------------------------------------------------------------------------------------------------------------

type File = { path: string; content: string; encoding?: 'text' | 'base64' }
const tags = (html: string, name: string) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0])

/**
 * The few rules that can be read from the files alone, in HTML pages: a picture with no alt attribute, a page with no language. The rest (colors, sizes, names read
 * from the rendered page) are checked in a browser after it is stored; this is the part that can refuse before. An empty alt="" is a decorative picture and passes.
 */
export async function precheckFiles(db: Queryable, ctx: RequestContext, files: File[]): Promise<GateFinding[]> {
  const flags = await teamFlags(db, ctx.workspaceId)
  const found = new Map<string, { count: number; where: string[] }>()
  const note = (rule: string, path: string) => {
    const f = found.get(rule) ?? { count: 0, where: [] }
    f.count++
    if (!f.where.includes(path) && f.where.length < 3) f.where.push(path)
    found.set(rule, f)
  }
  for (const f of files) {
    if (f.encoding === 'base64' || !/\.html?$/i.test(f.path)) continue
    const html = f.content.replace(/<!--[\s\S]*?-->/g, '')
    for (const img of tags(html, 'img')) if (!/\salt\s*=/i.test(img)) note('image-alt', f.path)
    if (/<html\b/i.test(html) && !tags(html, 'html').some((t) => /\slang\s*=\s*["']?[a-z]/i.test(t))) note('page-language', f.path)
  }
  return [...found.entries()].map(([rule, v]) => ({ ...describe(rule, flags, 'block'), count: v.count, where: v.where }))
}

// ---- Before it is promoted ---------------------------------------------------------------------------------------------------------------

type Raw = { rule: string; severity?: string; count?: number; examples?: string[]; title?: string }

/** A version's newest check as gaps with today's flags; `checked` is false when it has never been checked. */
export async function versionGaps(db: Queryable, ctx: RequestContext, versionId: string): Promise<{ checked: boolean; gaps: GateFinding[] }> {
  const v = (await db.query('select check_findings, checked_at from core.work_versions where workspace_id = $1 and id = $2', [ctx.workspaceId, versionId])).rows[0]
  if (!v?.checked_at) return { checked: false, gaps: [] }
  const flags = await teamFlags(db, ctx.workspaceId)
  const raw: Raw[] = (typeof v.check_findings === 'string' ? JSON.parse(v.check_findings) : v.check_findings) ?? []
  const gaps = raw.map((f) => ({ ...describe(f.rule, flags, f.severity === 'error' ? 'block' : 'warn', f.title), count: f.count ?? 1, where: (f.examples ?? []).slice(0, 2) }))
  gaps.sort((a, b) => (a.flag === b.flag ? b.count - a.count : a.flag === 'block' ? -1 : 1))
  return { checked: true, gaps }
}

/**
 * The refusal at upload: a Block that the files themselves show stops the upload with what to change. Only counts by rule are kept (an audit row with no file names
 * or text), so Harmonic can see how often it refuses without keeping anyone's work. Used by every way in: the page, the command and the connector.
 */
export async function assertUploadAllowed(db: Db, ctx: RequestContext, upload: Upload): Promise<void> {
  const text = new TextDecoder()
  const files = upload.files.filter((f) => /\.html?$/i.test(f.path)).map((f) => ({ path: f.path, content: text.decode(f.body) }))
  const blocks = (await precheckFiles(db, ctx, files)).filter((f) => f.flag === 'block')
  if (!blocks.length) return
  await insertMany(db, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.work_publish_refusals', entity_id: null, verb: 'refused', after: { rules: Object.fromEntries(blocks.map((b) => [b.rule, b.count])) } }])
  throw new CurrentWorkRefused(`Not stored: a Block rule is broken in the files.\n${refusalText(blocks)}\nFix these and upload again.`, 'blocked', undefined, 422, { gaps: blocks })
}

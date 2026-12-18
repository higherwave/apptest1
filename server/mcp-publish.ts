// The hosted connector's one writing tool (David's decision, 2026-12-17): a designer in claude.ai publishes a design to Current work without a
// repo, a token or an address. It publishes as the signed-in person, through the same upload reading, allowance, scan and name rules as the
// design-rules publish command; it can create a design or add a version, and nothing else. A name belongs to one design, so adding a version
// waits for the person's yes (add_version), asked in the conversation with the design's owner named.
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import type { RequestContext } from './context.js'
import type { Db } from './db.js'
import { refusalText, type GateFinding } from './design-gate.js'
import { addVersion, createDesign, designName, getDesign, listDesigns, readUpload, CurrentWorkRefused, type DesignDetail, type Upload } from './current-work.js'

const inputSchema = z.object({
  name: z.string().min(1).max(160).describe('The design\'s name, as the designer calls it. A name belongs to one design.'),
  files: z.array(z.object({
    path: z.string().min(1).max(200).describe('Path inside the design, for example index.html or css/app.css'),
    content: z.string(),
    encoding: z.enum(['text', 'base64']).optional().describe('base64 for images and fonts; text otherwise'),
  })).min(1).max(100),
  note: z.string().max(500).optional().describe('What this version is, or what changed'),
  add_version: z.number().int().min(2).optional().describe('ONLY after the person answered yes to adding this version number to an existing design. Never set it otherwise.'),
})
export type PublishInput = z.infer<typeof inputSchema>

export type PublishDeps = {
  db: Db
  ctx: RequestContext
  /** Why this connection or person may not publish, or null. */
  refusal: string | null
  /** Counts the upload, makes room, stores and announces it; throws what the API would refuse with. */
  prepare: (upload: Upload) => Promise<void>
  store: Parameters<typeof createDesign>[1]
  /** Refuses (and counts) an upload with a Block the files show; the same gate every way in uses. */
  gate: (upload: Upload) => Promise<void>
  /** The rules the files alone can show, with today's flags; stores and counts nothing. */
  precheck: (files: PublishInput['files']) => Promise<GateFinding[]>
  published: (design: DesignDetail, added: boolean) => Promise<{ address: string; share: string; check: string | null }>
}

const say = (text: string, isError = false) => ({ content: [{ type: 'text' as const, text }], ...(isError ? { isError: true } : {}) })
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

// Pages are served with everything elsewhere blocked, so a stylesheet, script, font or picture loaded from another site would be missing.
const OUTSIDE = /(?:<(?:link|script|img|source)\b[^>]*?\b(?:href|src)\s*=\s*["']|@import\s+(?:url\()?["']?|url\(\s*["']?)((?:https?:)?\/\/[^"')\s>]+)/gi
const outside = (files: PublishInput['files']) => [...new Set(files.filter((f) => f.encoding !== 'base64').flatMap((f) => [...f.content.matchAll(OUTSIDE)].map((m) => m[1])))]

async function publish(d: PublishDeps, input: PublishInput) {
  const name = designName(input.name)
  if (!name) return say('Not published: give the design a name.', true)
  const form = new FormData()
  if (input.note) form.append('note', input.note)
  for (const f of input.files) form.append(`file:${f.path}`, new Blob([f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : f.content]), f.path.split('/').pop())
  const upload = await readUpload(form)
  // A Block the files show stops here, before the person is asked anything about names.
  await d.gate(upload)

  const same = (await listDesigns(d.db, d.ctx, { q: name, status: 'all' })).designs.filter((x) => designName(x.name).toLowerCase() === name.toLowerCase())
  // Only designs made before a name had to be its own can share one.
  if (same.length > 1) return say(`Not published: more than one design is named "${name}". Ask the person to rename one in Harmonic, or publish under another name.`, true)
  const found = same.length ? await getDesign(d.db, d.ctx, same[0].id) : null
  if (found) {
    const next = found.versions[0].number + 1
    if (input.add_version !== next) {
      const last = found.versions[0]
      return say([
        `Not published yet. "${found.name}" is already in Current work.`,
        `Owner: ${found.owner?.name ?? 'nobody'}. ${found.versions.length} ${found.versions.length === 1 ? 'version' : 'versions'}, the last uploaded ${day(last.createdAt)}${last.uploadedBy ? ` by ${last.uploadedBy}` : ''}.${found.status === 'set_aside' ? ' It is set aside.' : ''}`,
        `Ask the person: add this as version ${next} of "${found.name}" (owner ${found.owner?.name ?? 'nobody'})?`,
        `If yes, call publish_design again with add_version: ${next}. If it is a different design, ask for another name.`,
      ].join('\n'))
    }
  }

  await d.prepare(upload)
  const design = found ? await addVersion(d.db, d.store, d.ctx, found.id, upload) : await createDesign(d.db, d.store, d.ctx, name, upload)
  const { address, share, check } = await d.published(design, !!found)
  const v = design.versions[0]
  const external = outside(input.files)
  return say([
    `Published "${design.name}", version ${v.number}. Open it: ${address}`,
    `Link to share with others (sign-in needed, always the latest version): ${share}`,
    check,
    ...(v.dataFlags ?? []).map((f) => `Warning: possible real data (${f.kind}, ${f.count}) in ${f.path}. Replace it with sample content and publish again.`),
    external.length ? `Warning: Harmonic blocks anything loaded from another site, so these will be missing: ${external.slice(0, 5).join(', ')}${external.length > 5 ? ` and ${external.length - 5} more` : ''}. Put them inside the files and publish again.` : null,
  ].filter(Boolean).join('\n'))
}

export function registerPublishTool(server: McpServer, deps: PublishDeps): void {
  server.registerTool(
    'check_design',
    {
      title: 'Check a design before publishing',
      description: 'Checks the files you are about to publish against Harmonic\'s Block and Warn rules, without storing anything. Call it before publish_design. If it lists Blocks, change the files as each fix says and call it again until it passes; only then publish.',
      inputSchema: checkSchema,
    },
    async (input: z.infer<typeof checkSchema>) => (deps.refusal ? say(deps.refusal.replace('Not published:', 'Not checked:'), true) : check(deps, input)),
  )
  server.registerTool(
    'publish_design',
    {
      title: 'Publish a design to Harmonic',
      description: 'Publishes a prototype to Harmonic\'s Current work as the signed-in person: a new design, or a new version of the design with that name. Send plain HTML, CSS and JavaScript with index.html at the top. Everything must be inside the files: nothing is loaded from other sites (no CDN links). Use sample content only, never customer or confidential data. Call check_design first and fix every Block it lists. If the answer says it was not published yet, ask the person the question it gives, in the conversation, and set add_version only after they say yes.',
      inputSchema,
    },
    async (input: PublishInput) => {
      if (deps.refusal) return say(deps.refusal, true)
      try {
        return await publish(deps, input)
      } catch (err) {
        if (err instanceof CurrentWorkRefused || (err as { status?: number }).status) return say(`Not published: ${(err as Error).message}`, true)
        console.error('connector publish failed', err instanceof Error ? err.name : 'error')
        return say('Not published: something went wrong in Harmonic. Try again.', true)
      }
    },
  )
}

const checkSchema = z.object({ files: inputSchema.shape.files })

/** What check_design says: blocks that would refuse a publish, warnings that would not, and what only the browser check can find. */
async function check(d: PublishDeps, input: z.infer<typeof checkSchema>) {
  const found = await d.precheck(input.files)
  const blocks = found.filter((f) => f.flag === 'block')
  const warns = found.filter((f) => f.flag === 'warn')
  const outsideRefs = outside(input.files)
  const lines = [
    blocks.length ? `Would be refused. Fix these Blocks, then check again:\n${refusalText(blocks)}` : 'Nothing in the files would stop a publish.',
    warns.length ? `Warnings (allowed into production, never into the gallery):\n${refusalText(warns)}` : null,
    outsideRefs.length ? `Warning: things loaded from another site will be missing: ${outsideRefs.slice(0, 5).join(', ')}.` : null,
    'Nothing was stored. Colors, sizes and names are checked in a browser after publishing, so publishing can still report more.',
  ]
  return say(lines.filter(Boolean).join('\n'))
}

// Fills Harmonic with the Anchor CX story, so the preview has something to show: a brand layer on the core design system (released as version 1) and a gallery of six prototypes
// for the screens the team built after the health-score research.
//
//   npx tsx scripts/demo-timbre.ts            dry run: reads only, says what it would add
//   npx tsx scripts/demo-timbre.ts --yes      adds them
//
// Safe to run again: a prototype whose title is already there is left alone, and the brand version is added only while the workspace has no version at all. Nothing is deleted or changed.
// Anchor CX is a fictional company. It does not turn the preview on: that is the switch on the /timbre page.
// @ts-expect-error the migration helpers are plain .mjs with no types
import { loadEnvFile } from '../db/migrate.mjs'
import { findConnectionString, lazyPgDb, type Db } from '../server/db.js'
import { CORE_RELEASE } from '../server/timbre-core.js'

export const BRAND: Record<string, string> = { primary: '#0b5cff', ring: '#0b5cff', radius: '6px', density: 'comfortable' }

type Proto = { title: string; url: string; pattern: string; product: string; status: 'exploring' | 'chosen' | 'built' | 'retired'; tags: string[]; notes: string }
export const PROTOTYPES: Proto[] = [
  { title: 'Health score explained', url: 'https://example.com/anchor/health-score', pattern: 'Explainer card', product: 'Anchor CX', status: 'built', tags: ['health score', 'trust'], notes: 'Shows the factors that moved an account score, largest first, so a manager can explain a change on a call. Used on the account page and in the weekly review.' },
  { title: 'Account handoff summary', url: 'https://example.com/anchor/handoff', pattern: 'Summary panel', product: 'Anchor CX', status: 'built', tags: ['handoff', 'support'], notes: 'One panel that carries the history from support to success: the ticket, the people spoken to and what was promised.' },
  { title: 'Renewal workspace', url: 'https://example.com/anchor/renewal', pattern: 'Data table', product: 'Anchor CX', status: 'chosen', tags: ['renewals', 'tables'], notes: 'Every account renewing this quarter in one table with score, owner and next step. Sortable; the selected row opens its summary beside it.' },
  { title: 'Weekly review report', url: 'https://example.com/anchor/weekly-review', pattern: 'Report page', product: 'Anchor CX', status: 'exploring', tags: ['reporting'], notes: 'Replaces the manual spreadsheet leaders ask for. Still being explored: three layouts are linked from the notes.' },
  { title: 'Customer contact list', url: 'https://example.com/anchor/contacts', pattern: 'Data table', product: 'Anchor CX', status: 'built', tags: ['contacts', 'tables'], notes: 'Stale contacts are flagged with the date they were last confirmed.' },
  { title: 'Onboarding checklist', url: 'https://example.com/anchor/onboarding', pattern: 'Checklist', product: 'Anchor CX', status: 'retired', tags: ['onboarding'], notes: 'Retired after the new setup flow replaced it. Kept for reference.' },
]

export type Report = { lines: string[]; added: number }

export async function fillDemoTimbre(db: Db, slug: string, apply: boolean): Promise<Report> {
  const lines: string[] = []
  const ws = (await db.query('select id from core.workspaces where slug = $1', [slug])).rows[0]
  if (!ws) throw new Error(`No workspace "${slug}".`)
  const wdb = db.inWorkspace(ws.id)
  const owner = (await wdb.query(`select user_id from core.memberships where workspace_id = $1 and role = 'owner' and not is_external order by created_at limit 1`, [ws.id])).rows[0]
  let added = 0
  const anyVersion = (await wdb.query('select 1 from core.timbre_versions where workspace_id = $1 limit 1', [ws.id])).rows.length > 0
  if (!anyVersion) {
    lines.push(`${apply ? 'adding' : 'would add'} version 1: the Anchor brand (${Object.entries(BRAND).map(([k, v]) => `${k} ${v}`).join(', ')})`)
    if (apply) {
      await wdb.transaction(async (tx) => {
        await tx.query(`insert into core.timbre_versions (workspace_id, number, base_core, overrides, note, published_by) values ($1, 1, $2, $3::jsonb, 'The Anchor brand', $4)`, [ws.id, CORE_RELEASE, JSON.stringify(BRAND), owner?.user_id ?? null])
        for (const [item, value] of Object.entries(BRAND)) {
          await tx.query(`insert into core.timbre_overrides (workspace_id, item, value, updated_by) values ($1, $2, $3, $4) on conflict (workspace_id, item) do nothing`, [ws.id, item, value, owner?.user_id ?? null])
        }
      })
      added++
    }
  }
  for (const p of PROTOTYPES) {
    const have = (await wdb.query('select 1 from core.timbre_prototypes where workspace_id = $1 and title = $2 limit 1', [ws.id, p.title])).rows.length > 0
    if (have) continue
    lines.push(`${apply ? 'adding' : 'would add'} prototype [${p.status}] ${p.title} (${p.pattern})`)
    if (!apply) continue
    await wdb.query(
      `insert into core.timbre_prototypes (workspace_id, title, url, product, pattern, usage_notes, status, tags, owner_id, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
      [ws.id, p.title, p.url, p.product, p.pattern, p.notes, p.status, p.tags, owner?.user_id ?? null],
    )
    added++
  }
  if (!lines.length) lines.push('All the sample content is already there.')
  return { lines, added }
}

if (process.argv[1] && process.argv[1].endsWith('demo-timbre.ts')) {
  const apply = process.argv.includes('--yes')
  loadEnvFile()
  const env = process.env as Record<string, string | undefined>
  const url = findConnectionString(env)
  if (!url) {
    console.error('No connection string found. Put it in db/.env.local (see db/README.md).')
    process.exit(1)
  }
  const slug = env.WORKSPACE_SLUG || env.DEMO_WORKSPACE_SLUG || 'higherwave-demo'
  console.log(`Target: ${new URL(url).host}, workspace "${slug}"${apply ? '' : '  (dry run: nothing is written)'}`)
  fillDemoTimbre(lazyPgDb(env)(), slug, apply)
    .then((r) => {
      r.lines.forEach((l) => console.log('  ' + l))
      console.log(apply ? `Done: ${r.added} added.` : 'Dry run only. Run again with --yes to apply.')
      process.exit(0)
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err)
      process.exit(1)
    })
}

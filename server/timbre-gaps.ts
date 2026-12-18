// Gaps (Harmonic, slice C, 2026-12-18): the one list of what is out of compliance right now. Not a table of its own: it is read from the newest result of each thing
// that gets checked (a gallery prototype, a watched page, a Current work design, a connected repo), so it is never out of step with the checks, and a gap leaves the list
// the moment the next check no longer finds it. Each gap carries the flag its rule has in this workspace today (Block or Warn). The library (what to use) is a different
// thing and lives elsewhere; nothing here is about patterns or components. Places, rules and counts only, never page text or code.
import type { RequestContext } from './context.js'
import type { Queryable } from './db.js'
import { RULE_GROUPS, ruleFor, flagFor, type Flag } from './timbre-rules.js'
import { teamFlags } from './timbre.js'

export type GapWhere = 'prototype' | 'page' | 'design' | 'repo'
export type Gap = {
  key: string
  rule: string
  title: string
  /** A rule group id, or 'custom' for a team's own rule. */
  group: string
  flag: Flag
  where: GapWhere
  itemId: string
  itemName: string
  /** Where to open it, in the app. */
  href: string
  count: number
  /** A few places, as the check reported them (a selector or a file and line); no page text. */
  examples: string[]
  checkedAt: string
}
export type GapsView = {
  gaps: Gap[]
  groups: { id: string; title: string }[]
  /** How many things have a newest result, by kind, so "no gaps" can say what was looked at. */
  checked: Record<GapWhere, number>
}

const iso = (v: unknown) => new Date(v as string).toISOString()
type Raw = { rule: string; severity?: string; count?: number; examples?: string[]; title?: string }
const asList = (v: unknown): Raw[] => (typeof v === 'string' ? JSON.parse(v) : (v as Raw[] | null)) ?? []

export async function listGaps(db: Queryable, ctx: RequestContext): Promise<GapsView> {
  const ws = ctx.workspaceId
  const flags = await teamFlags(db, ws)
  const custom = new Map((await db.query('select id, name from core.timbre_rules where workspace_id = $1', [ws])).rows.map((r) => [`custom:${r.id}`, r.name as string]))
  const gaps: Gap[] = []
  const checked: Record<GapWhere, number> = { prototype: 0, page: 0, design: 0, repo: 0 }

  const add = (where: GapWhere, itemId: string, itemName: string, href: string, checkedAt: string, f: Raw, fallback: Flag) => {
    const unified = ruleFor(f.rule)
    const isCustom = f.rule.startsWith('custom:')
    gaps.push({
      key: `${where}:${itemId}:${f.rule}`,
      rule: unified?.id ?? f.rule,
      title: unified?.title ?? (isCustom ? (custom.get(f.rule) ?? 'A rule of your own') : (f.title ?? f.rule)),
      group: unified?.group ?? 'custom',
      flag: unified ? flagFor(unified.id, flags) : fallback,
      where, itemId, itemName, href, count: f.count ?? 1, examples: (f.examples ?? []).slice(0, 3), checkedAt,
    })
  }
  const sev = (f: Raw): Flag => (f.severity === 'error' ? 'block' : 'warn')

  // The newest check of each gallery prototype.
  for (const r of (await db.query(
    `select distinct on (c.prototype_id) c.prototype_id, p.title, c.findings, c.checked_at from core.timbre_checks c join core.timbre_prototypes p on p.id = c.prototype_id
      where c.workspace_id = $1 order by c.prototype_id, c.checked_at desc`, [ws])).rows) {
    checked.prototype++
    for (const f of asList(r.findings)) add('prototype', r.prototype_id, r.title, `/timbre/gallery/${r.prototype_id}`, iso(r.checked_at), f, sev(f))
  }
  // Each watched page's newest check (a page that follows a Current work design counts as that design's page).
  const followed = new Set<string>()
  for (const r of (await db.query(`select id, name, findings, checked_at, work_design_id from core.timbre_monitor_pages where workspace_id = $1 and checked_at is not null`, [ws])).rows) {
    const design = r.work_design_id as string | null
    if (design) followed.add(design)
    checked[design ? 'design' : 'page']++
    for (const f of asList(r.findings)) add(design ? 'design' : 'page', design ?? r.id, r.name, design ? `/timbre/work/${design}` : `/timbre/monitoring`, iso(r.checked_at), f, sev(f))
  }
  // A Current work design nobody watches: its newest checked version.
  for (const r of (await db.query(
    `select distinct on (v.design_id) v.design_id, d.name, v.check_findings, v.checked_at from core.work_versions v join core.work_designs d on d.id = v.design_id
      where v.workspace_id = $1 and v.checked_at is not null order by v.design_id, v.number desc`, [ws])).rows) {
    if (followed.has(r.design_id)) continue
    checked.design++
    for (const f of asList(r.check_findings)) add('design', r.design_id, r.name, `/timbre/work/${r.design_id}`, iso(r.checked_at), f, sev(f))
  }
  // Each connected repo's newest run: findings are by file, so they are added up by rule.
  for (const r of (await db.query(
    `select distinct on (repo) id, repo, findings, received_at from core.timbre_ci_runs where workspace_id = $1 order by repo, received_at desc`, [ws])).rows) {
    checked.repo++
    const by = new Map<string, Raw & { places: string[] }>()
    for (const f of (typeof r.findings === 'string' ? JSON.parse(r.findings) : r.findings) as { rule: string; file: string; lines: number[]; count: number; mode: string }[]) {
      const g = by.get(f.rule) ?? { rule: f.rule, severity: f.mode === 'enforce' ? 'error' : 'warning', count: 0, examples: [], places: [] }
      g.count = (g.count ?? 0) + f.count
      if (g.examples!.length < 3) g.examples!.push(f.lines.length ? `${f.file}, line ${f.lines[0]}` : f.file)
      by.set(f.rule, g)
    }
    for (const g of by.values()) add('repo', r.id, r.repo, '/timbre/checks', iso(r.received_at), g, sev(g))
  }
  // Blocks first, then the most places, then by name.
  gaps.sort((a, b) => (a.flag === b.flag ? b.count - a.count || a.title.localeCompare(b.title) || a.itemName.localeCompare(b.itemName) : a.flag === 'block' ? -1 : 1))
  return { gaps, groups: [...RULE_GROUPS.map((g) => ({ id: g.id, title: g.title })), { id: 'custom', title: 'Your rules' }], checked }
}

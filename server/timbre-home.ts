// Harmonic's home page (2026-12-11, David): the first page of Harmonic, after the design of "Harmonic Launchpad". Two reads, both for anyone who can open
// Harmonic: homeSummary (where the design system's release stands, the newest prototypes, what happened lately) and searchHarmonic (tokens, slots, page
// patterns, prototypes and rules by name, job or description). Nothing here writes, and nothing is counted: "most used" was decided against.
import { CORE_RULES, STARTER_PATTERNS, STARTER_SLOTS, slotsUsed } from '@higherwave/design-rules'
import type { RequestContext } from './context.js'
import type { Queryable } from './db.js'
import { currentApproval, DS_SUBJECT } from './timbre-approval.js'
import { CORE_ITEMS, diffOverrides, resolve, type Change } from './timbre-core.js'
import { draftOverrides, latestVersion, listPrototypes, same, type Prototype } from './timbre.js'

/** What a slot's group is called on screen, as the Design system page groups them. The same words find a slot by its job. */
export const JOB_LABEL: Record<string, string> = {
  orient: 'Orient',
  'find-and-compare': 'Find and compare',
  understand: 'Understand',
  'decide-and-approve': 'Decide and approve',
  'create-and-edit': 'Create and edit',
  'collaborate-and-administer': 'Collaborate and administer',
  states: 'States every page needs',
}
const slotName = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ')

export type HomeRelease = {
  /** waiting_on_you: an open approval this person can answer. waiting: an open approval for others. draft: changes not released. latest: the draft is the latest version. none: nothing released or changed. */
  state: 'waiting_on_you' | 'waiting' | 'draft' | 'latest' | 'none'
  /** The latest released version, if any. */
  latest: { number: number; publishedAt: string; publishedBy: string | null; note: string | null } | null
  /** The open approval, if any: its title ("Version 2"), who asked and when, and each stage's state. */
  approval: { title: string; askedBy: string | null; askedAt: string; stages: { name: string; state: string; yours: boolean }[] } | null
  /** The first few changes the card lists, and how many there are in all: of the approval, else of the draft, else of the latest version over the one before it. */
  changes: Change[]
  changeCount: number
}
export type HomeActivity = { id: string; text: string; at: string; to: string | null }
export type HomeSummary = { release: HomeRelease; prototypes: Prototype[]; activity: HomeActivity[] }

const CHANGES_SHOWN = 3
const PROTOTYPES_SHOWN = 3
const ACTIVITY_SHOWN = 6

async function release(db: Queryable, ctx: RequestContext): Promise<HomeRelease> {
  const [draft, latest, approval] = await Promise.all([draftOverrides(db, ctx.workspaceId), latestVersion(db, ctx.workspaceId), currentApproval(db, ctx)])
  const versionRow = latest
    ? (await db.query(
        `select v.published_at, v.note, u.display_name from core.timbre_versions v left join core.users u on u.id = v.published_by where v.workspace_id = $1 and v.number = $2`,
        [ctx.workspaceId, latest.number],
      )).rows[0]
    : null
  const latestInfo = latest && versionRow ? { number: latest.number, publishedAt: new Date(versionRow.published_at).toISOString(), publishedBy: versionRow.display_name ?? null, note: versionRow.note ?? null } : null
  const released = latest?.overrides ?? {}
  const open = approval?.status === 'open' ? approval : null
  let changes: Change[]
  let state: HomeRelease['state']
  if (open) {
    const proposal = (await db.query(`select p.overrides from core.timbre_proposals p join core.approval_requests r on r.subject_id = p.id::text where r.id = $1`, [open.requestId])).rows[0]
    changes = diffOverrides(released, proposal?.overrides ?? {})
    state = open.stages.some((s) => s.state === 'open' && open.canAnswer.includes(s.key)) ? 'waiting_on_you' : 'waiting'
  } else if (!same(draft, released)) {
    changes = diffOverrides(released, draft)
    state = 'draft'
  } else if (latest) {
    const parent = (await db.query(`select parent_number from core.timbre_versions where workspace_id = $1 and number = $2`, [ctx.workspaceId, latest.number])).rows[0]?.parent_number as number | null
    const before = parent ? (await latestVersionAt(db, ctx.workspaceId, parent)) : {}
    changes = diffOverrides(before, released)
    state = 'latest'
  } else {
    changes = []
    state = 'none'
  }
  return {
    state,
    latest: latestInfo,
    approval: open ? { title: open.title, askedBy: open.askedBy, askedAt: open.askedAt, stages: open.stages.map((s) => ({ name: s.name, state: s.state, yours: s.state === 'open' && open.canAnswer.includes(s.key) })) } : null,
    changes: changes.slice(0, CHANGES_SHOWN),
    changeCount: changes.length,
  }
}

async function latestVersionAt(db: Queryable, workspaceId: string, n: number): Promise<Record<string, string>> {
  return ((await db.query(`select overrides from core.timbre_versions where workspace_id = $1 and number = $2`, [workspaceId, n])).rows[0]?.overrides as Record<string, string> | undefined) ?? {}
}

const ANSWERED: Record<string, string> = { approve: 'approved', approve_with_conditions: 'approved', request_changes: 'asked for changes to', reject: 'rejected', not_applicable: 'marked not needed' }
const STAGE_NAME: Record<string, string> = { design: 'Design', engineering: 'Engineering', accessibility: 'Accessibility' }

/** What happened lately in Harmonic, newest first, in words: releases, approvals asked for and answered, prototypes added and checked, rules and imports. */
async function activity(db: Queryable, ctx: RequestContext): Promise<HomeActivity[]> {
  const rows = (
    await db.query(
      `select a.id, a.entity, a.entity_id, a.verb, a.after, a.created_at, u.display_name
         from core.audit_log a left join core.users u on u.id = a.actor_id
        where a.workspace_id = $1 and a.undone_at is null
          and (a.entity in ('core.timbre_versions', 'core.timbre_imports', 'core.timbre_rules')
               or (a.entity = 'core.timbre_prototypes' and a.verb in ('added', 'removed'))
               or a.entity = 'core.timbre_checks'
               or (a.entity = 'core.approval_requests' and a.verb = 'requested' and a.after->>'subjectType' = $2)
               or (a.entity = 'core.approval_decisions' and exists (
                     select 1 from core.approval_decisions d join core.approval_requests r on r.id = d.request_id where d.id = a.entity_id and r.subject_type = $2)))
        order by a.created_at desc, (a.entity = 'core.timbre_versions') desc, a.id
        limit $3`,
      [ctx.workspaceId, DS_SUBJECT, ACTIVITY_SHOWN],
    )
  ).rows
  // A check names the prototype by id; its title is looked up, and a prototype since removed is named by the words it was added with.
  const ids = [...new Set(rows.filter((r) => r.entity === 'core.timbre_checks').map((r) => r.after?.prototype).filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))]
  const titles = new Map<string, string>(
    ids.length ? (await db.query(`select id::text, title from core.timbre_prototypes where workspace_id = $1 and id = any($2::uuid[])`, [ctx.workspaceId, ids])).rows.map((r) => [r.id, r.title]) : [],
  )
  const out: HomeActivity[] = []
  for (const r of rows) {
    const who = (r.display_name as string | null) ?? 'Someone'
    const a = (r.after ?? {}) as Record<string, any>
    let text: string | null = null
    let to: string | null = null
    switch (r.entity) {
      case 'core.timbre_versions':
        text = r.verb === 'restored' ? `${who} released version ${a.version}, restoring version ${a.from}` : `${who} released version ${a.version}`
        to = '/timbre/versions'
        break
      case 'core.timbre_prototypes':
        text = `${who} ${r.verb === 'removed' ? 'removed' : 'added'} the prototype ${a.title}`
        to = r.verb === 'removed' ? null : `/timbre/gallery/${r.entity_id}`
        break
      case 'core.timbre_checks': {
        const title = titles.get(a.prototype)
        if (!title) continue
        text = `${who} checked ${title}: score ${a.score}`
        to = `/timbre/gallery/${a.prototype}`
        break
      }
      case 'core.timbre_rules':
        text = `${who} ${r.verb === 'removed' ? 'removed' : r.verb === 'changed' ? 'changed' : 'added'} the rule “${a.name}”`
        to = '/timbre/rules'
        break
      case 'core.timbre_imports':
        text = `${who} submitted an import of the team's design system`
        to = '/timbre/sources'
        break
      case 'core.approval_requests':
        text = `${who} asked for approval of ${a.title}`
        to = '/timbre/system?panel=approval'
        break
      case 'core.approval_decisions':
        text = `${who} ${ANSWERED[a.outcome] ?? 'answered'} ${a.request} for ${STAGE_NAME[a.stage] ?? a.stage}`
        to = '/timbre/system?panel=approval'
        break
    }
    if (text) out.push({ id: r.id, text, at: new Date(r.created_at).toISOString(), to })
  }
  return out
}

export async function homeSummary(db: Queryable, ctx: RequestContext): Promise<HomeSummary> {
  const [rel, protos, act] = await Promise.all([release(db, ctx), listPrototypes(db, ctx, {}), activity(db, ctx)])
  return { release: rel, prototypes: protos.prototypes.slice(0, PROTOTYPES_SHOWN), activity: act }
}

export type SearchKind = 'token' | 'slot' | 'pattern' | 'prototype' | 'rule'
export type SearchResult = { kind: SearchKind; id: string; name: string; detail: string; value: string | null; to: string }
export const SEARCH_KINDS: SearchKind[] = ['slot', 'pattern', 'token', 'prototype', 'rule']
const PER_KIND = 5
export const MAX_QUERY = 80

/**
 * Finds anything in Harmonic by its name, its job or its description: every word asked for must appear. Results come grouped by kind (slots, page patterns,
 * tokens, prototypes, rules), at most five of each, a name that starts with the words first. A page pattern also answers to the jobs of the slots it uses, so
 * "find and compare" finds Review a list.
 */
export async function searchHarmonic(db: Queryable, ctx: RequestContext, q: string): Promise<SearchResult[]> {
  const words = q.trim().toLowerCase().slice(0, MAX_QUERY).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const phrase = words.join(' ')
  type Candidate = SearchResult & { hay: string }
  const candidates: Candidate[] = []
  const latest = await latestVersion(db, ctx.workspaceId)
  const values = resolve(latest?.overrides ?? {})
  for (const i of CORE_ITEMS) {
    if (i.kind !== 'token') continue
    candidates.push({ kind: 'token', id: i.id, name: i.name, detail: i.description, value: values[i.id] ?? null, to: `/timbre/system?item=${i.id}`, hay: `${i.name} ${i.id} ${i.category} ${i.description}` })
  }
  const jobOf = new Map(STARTER_SLOTS.map((s) => [s.id, JOB_LABEL[s.group] ?? s.group]))
  for (const s of STARTER_SLOTS) {
    candidates.push({ kind: 'slot', id: s.id, name: slotName(s.id), detail: s.job, value: null, to: `/timbre/system?slot=${s.id}`, hay: `${slotName(s.id)} ${s.job} ${jobOf.get(s.id)}` })
  }
  for (const p of STARTER_PATTERNS) {
    const used = slotsUsed(p)
    const jobs = [...new Set(used.map((id) => jobOf.get(id)).filter(Boolean))].join(' ')
    candidates.push({ kind: 'pattern', id: p.id, name: p.title, detail: p.job, value: null, to: `/timbre/patterns?pattern=${p.id}`, hay: `${p.title} ${p.job} ${used.map(slotName).join(' ')} ${jobs}` })
  }
  for (const r of CORE_RULES) candidates.push({ kind: 'rule', id: r.id, name: r.title, detail: r.appliesTo, value: null, to: '/timbre/rules', hay: `${r.title} ${r.reason} ${r.appliesTo}` })
  const custom = (await db.query(`select id::text, name, template from core.timbre_rules where workspace_id = $1 and enabled`, [ctx.workspaceId])).rows
  for (const r of custom) candidates.push({ kind: 'rule', id: `custom:${r.id}`, name: r.name, detail: 'One of your own rules', value: null, to: '/timbre/rules', hay: `${r.name} ${r.template.replace(/-/g, ' ')}` })
  const protos = (await db.query(`select id::text, title, status, coalesce(pattern, '') pattern, coalesce(usage_notes, '') notes, array_to_string(tags, ' ') tags from core.timbre_prototypes where workspace_id = $1 order by updated_at desc limit 500`, [ctx.workspaceId])).rows
  for (const p of protos) candidates.push({ kind: 'prototype', id: p.id, name: p.title, detail: p.pattern ? `Pattern: ${p.pattern}` : 'Prototype', value: null, to: `/timbre/gallery/${p.id}`, hay: `${p.title} ${p.pattern} ${p.notes} ${p.tags} ${p.status}` })

  const rank = (c: Candidate) => {
    const name = c.name.toLowerCase()
    return name.startsWith(phrase) ? 0 : name.includes(phrase) ? 1 : words.every((w) => name.includes(w)) ? 2 : 3
  }
  const hits = candidates.filter((c) => { const hay = c.hay.toLowerCase(); return words.every((w) => hay.includes(w)) })
  return SEARCH_KINDS.flatMap((kind) =>
    hits.filter((h) => h.kind === kind).map((h) => ({ h, r: rank(h) })).sort((a, b) => a.r - b.r || a.h.name.localeCompare(b.h.name)).slice(0, PER_KIND).map(({ h: { hay: _hay, ...rest } }) => rest),
  )
}

// Harmonic step 3, task 4 (David's decisions, 2026-12-11): the code rules a team's repo is checked against, each in a mode. off: not checked. warn: reported in
// the pull request, nothing fails. enforce: a finding fails the pull request. Every rule starts in warn. An owner relaxes a rule (enforce to warn or off, or
// warn to off) at once, saying why; the change is logged. Moving a rule to enforce is asked for, and one Engineering approver says yes (the shared approvals
// service, subject 'design_rule_mode'): the last approval sets the mode. Relaxing a rule while it is being asked for withdraws the request.
//
// These are the source rules of @higherwave/design-rules (SOURCE_RULE_IDS), the same the design-rules command runs in CI. The modes reach a team's repo inside
// the rule pack they download (step 3, task 5); nothing here runs a check.
import { SOURCE_RULE_IDS, type RuleMode } from '@higherwave/design-rules'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { latestApprovalRequestFor, openApprovalRequest, registerApprovalSubject, withdrawApprovalRequest, type ApprovalRequestRow } from './approvals.js'
import type { WorkflowInput } from './approval-rules.js'
import { TimbreNotFound, TimbreRefused } from './timbre.js'

export const RULE_MODE_SUBJECT = 'design_rule_mode'
export const DEFAULT_RULE_MODE: RuleMode = 'warn'

/** What each code rule is called on the Rules screen and why it exists, in a person's words. Keys are exactly SOURCE_RULE_IDS (a test checks). */
export const CODE_RULES: Record<(typeof SOURCE_RULE_IDS)[number], { title: string; reason: string; group: 'tokens' | 'components' | 'accessibility' }> = {
  'no-inline-hex-colors': { group: 'tokens', title: 'Colors come from tokens, not hex values', reason: 'A hex value will not follow a brand change, a dark theme or a contrast fix.' },
  'no-color-functions': { group: 'tokens', title: 'No rgb() or hsl() colors', reason: 'A computed color skips the design system the same way a hex value does.' },
  'no-inline-style': { group: 'tokens', title: 'No inline styles', reason: 'A style on the element cannot be themed and is easy to copy into the next page.' },
  'no-raw-px': { group: 'tokens', title: 'Spacing and sizes use tokens, not px', reason: 'Raw pixel values drift from the spacing scale and do not grow with text size.' },
  'no-raw-type-values': { group: 'tokens', title: 'Type is set by a type role', reason: 'Hand-set font sizes and line heights make every page a little different.' },
  'type-role-unknown': { group: 'tokens', title: 'Type roles exist in the design system', reason: 'A role the system does not have breaks the build after the check has passed.' },
  'heading-roles': { group: 'tokens', title: 'Headings use heading type roles', reason: 'A heading set in body type reads as body text, and the page loses its outline.' },
  'no-numeric-z-index': { group: 'tokens', title: 'Layers use layer tokens', reason: 'Numbered z-index values fight each other; layer tokens keep menus over panels.' },
  'no-raw-html-primitives': { group: 'components', title: 'Buttons, fields and tables come from the library', reason: 'A hand-made button or table loses the library’s keyboard and screen reader support.' },
  'component-not-in-allowlist': { group: 'components', title: 'Only components the system allows', reason: 'Components outside the allowlist have not been checked against the design system.' },
  'component-restricted': { group: 'components', title: 'Restricted components are not used', reason: 'The team chose an alternative for these, and says why.' },
  'no-whole-library-import': { group: 'components', title: 'The library is imported by name', reason: 'A whole-library or deep import skips the allowlist.' },
  'no-hand-rolled-side-panel': { group: 'components', title: 'Side panels use the system’s panel', reason: 'A hand-built panel misses focus handling and the close behaviour people expect.' },
  'no-design-component-markup': { group: 'components', title: 'No prototype markup left in the code', reason: 'Prototype bindings in shipped code mean the page was not finished.' },
  'a11y-clickable-non-interactive': { group: 'accessibility', title: 'Clickable things are buttons or links', reason: 'A clickable div cannot be reached or used with a keyboard.' },
  'a11y-icon-button-label': { group: 'accessibility', title: 'Icon buttons have a name', reason: 'An icon-only button with no name is announced as just “button”.' },
  'a11y-missing-alt': { group: 'accessibility', title: 'Images have alt text', reason: 'A screen reader reads an image with no alt as its file name.' },
}
const isRule = (id: string): id is (typeof SOURCE_RULE_IDS)[number] => (SOURCE_RULE_IDS as readonly string[]).includes(id)

const ANSWERS: WorkflowInput['stages'][number]['answers'] = [
  { outcome: 'approve', label: 'Approve', needsReason: false },
  { outcome: 'reject', label: 'Reject', needsReason: true },
]
export const RULE_MODE_WORKFLOW: WorkflowInput = {
  name: 'Rule moved to enforce',
  decidedBy: 'every_stage',
  inOrder: false,
  stages: [{ key: 'engineering', name: 'Engineering', needs: 'any', isFinal: false, answers: ANSWERS }],
}

const audit = (tx: Queryable, ctx: RequestContext, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.timbre_rule_modes', entity_id: null, verb, after }])

async function writeMode(tx: Queryable, ctx: RequestContext, rule: string, mode: RuleMode, reason: string | null, by: string | null) {
  await tx.query(
    `insert into core.timbre_rule_modes (workspace_id, rule, mode, reason, updated_by) values ($1, $2, $3, $4, $5)
     on conflict (workspace_id, rule) do update set mode = excluded.mode, reason = excluded.reason, updated_by = excluded.updated_by, updated_at = now()`,
    [ctx.workspaceId, rule, mode, reason, by],
  )
}

registerApprovalSubject({
  type: RULE_MODE_SUBJECT,
  label: 'Rule moved to enforce',
  workflow: RULE_MODE_WORKFLOW,
  // Only an owner asks: a mode is the workspace's, as a release is.
  canRequest: (ctx) => !ctx.anonymous && !ctx.external && ctx.role === 'owner',
  path: () => '/timbre/rules?tab=code',
  // The approval sets the mode, as the person who asked, with their reason.
  onClosed: async (tx: Queryable, ctx: RequestContext, request: ApprovalRequestRow) => {
    if (request.status !== 'approved') return
    const p = (await tx.query(`select rule, reason, created_by from core.timbre_rule_promotions where workspace_id = $1 and id = $2`, [ctx.workspaceId, request.subjectId])).rows[0]
    if (!p) return
    await writeMode(tx, ctx, p.rule, 'enforce', p.reason, p.created_by)
    await audit(tx, { ...ctx, userId: p.created_by ?? ctx.userId }, 'enforced', { rule: p.rule, title: CODE_RULES[p.rule as keyof typeof CODE_RULES]?.title ?? p.rule, reason: p.reason })
  },
})

export type CodeRule = {
  id: string
  title: string
  reason: string
  group: 'tokens' | 'components' | 'accessibility'
  mode: RuleMode
  /** Why it is in this mode, who set it and when; null while it is in the starting mode. */
  setBy: string | null
  setAt: string | null
  why: string | null
  /** An open request to move it to enforce. */
  asking: { requestId: string; askedBy: string | null; askedAt: string; why: string | null; approvers: string[]; canAnswer: boolean; canWithdraw: boolean } | null
}

async function openPromotion(db: Queryable, workspaceId: string, rule: string): Promise<{ id: string; requestId: string } | null> {
  const r = (
    await db.query(
      `select p.id::text, r.id::text request_id from core.timbre_rule_promotions p
         join core.approval_requests r on r.workspace_id = p.workspace_id and r.subject_type = $3 and r.subject_id = p.id::text and r.status = 'open'
        where p.workspace_id = $1 and p.rule = $2 limit 1`,
      [workspaceId, rule, RULE_MODE_SUBJECT],
    )
  ).rows[0]
  return r ? { id: r.id, requestId: r.request_id } : null
}

/** Every code rule in its mode, in the order of SOURCE_RULE_IDS, with any open request to enforce it. */
export async function listCodeRules(db: Queryable, ctx: RequestContext): Promise<{ rules: CodeRule[]; defaultMode: RuleMode; engineeringCovered: boolean }> {
  const set = new Map(
    (
      await db.query(
        `select m.rule, m.mode, m.reason, m.updated_at, u.display_name from core.timbre_rule_modes m left join core.users u on u.id = m.updated_by where m.workspace_id = $1`,
        [ctx.workspaceId],
      )
    ).rows.map((r) => [r.rule as string, r]),
  )
  const asks = (
    await db.query(
      `select p.id::text, p.rule, p.reason, u.display_name from core.timbre_rule_promotions p
         join core.approval_requests r on r.workspace_id = p.workspace_id and r.subject_type = $2 and r.subject_id = p.id::text and r.status = 'open'
         left join core.users u on u.id = p.created_by
        where p.workspace_id = $1`,
      [ctx.workspaceId, RULE_MODE_SUBJECT],
    )
  ).rows
  const asking = new Map<string, CodeRule['asking']>()
  for (const a of asks) {
    const view = await latestApprovalRequestFor(db, ctx, RULE_MODE_SUBJECT, a.id)
    if (!view) continue
    const stage = view.standing.stages[0]
    const blocked = ownAskBlocked(view, ctx.userId)
    asking.set(a.rule, {
      requestId: view.id,
      askedBy: a.display_name ?? null,
      askedAt: view.createdAt,
      why: a.reason ?? null,
      approvers: [...(stage?.reviewers.primary ?? []), ...(stage?.reviewers.alternate ?? [])].filter((id) => !(blocked && id === ctx.userId)).map((id) => view.people[id] ?? 'Someone'),
      canAnswer: view.canAnswer.includes('engineering') && !blocked,
      canWithdraw: !ctx.anonymous && (ctx.role === 'owner' || view.requestedBy === ctx.userId),
    })
  }
  const rules = SOURCE_RULE_IDS.map((id): CodeRule => {
    const row = set.get(id)
    return {
      id, ...CODE_RULES[id],
      mode: (row?.mode as RuleMode | undefined) ?? DEFAULT_RULE_MODE,
      setBy: row ? (row.display_name ?? 'Someone') : null,
      setAt: row ? new Date(row.updated_at).toISOString() : null,
      why: row?.reason ?? null,
      asking: asking.get(id) ?? null,
    }
  })
  return { rules, defaultMode: DEFAULT_RULE_MODE, engineeringCovered: await engineeringCovered(db, ctx) }
}

type RequestView = NonNullable<Awaited<ReturnType<typeof latestApprovalRequestFor>>>

// The person who asked to enforce a rule does not approve it while another Engineering approver or backup could (decided 2026-12-11). When they are
// the only one, they may: otherwise a one-person team could never enforce a rule.
function ownAskBlocked(view: RequestView, userId: string | null | undefined): boolean {
  if (!userId || view.requestedBy !== userId) return false
  const stage = view.standing.stages[0]
  return [...(stage?.reviewers.primary ?? []), ...(stage?.reviewers.alternate ?? [])].some((id) => id !== userId)
}

/** Whether the caller asked for the open request on this rule and someone else can answer it, so they may not. */
export async function ownCodeRuleAsk(db: Queryable, ctx: RequestContext, rule: string): Promise<boolean> {
  if (!isRule(rule)) return false
  const open = await openPromotion(db, ctx.workspaceId, rule)
  const view = open ? await latestApprovalRequestFor(db, ctx, RULE_MODE_SUBJECT, open.id) : null
  return view ? ownAskBlocked(view, ctx.userId) : false
}

// Whether someone approves rules moved to enforce, for every team. Read straight from the tables, not through approvalSettings (owners only), since every
// reader of the Rules screen sees whether enforcing can be asked for.
async function engineeringCovered(db: Queryable, ctx: RequestContext): Promise<boolean> {
  const r = await db.query(
    `select 1 from core.approval_reviewers r
       join core.approval_workflow_stages s on s.id = r.stage_id
       join core.approval_workflows w on w.id = s.workflow_id
      where w.workspace_id = $1 and w.subject_type = $2 and s.key = 'engineering' and r.team_id is null and r.role = 'primary' limit 1`,
    [ctx.workspaceId, RULE_MODE_SUBJECT],
  )
  return r.rows.length > 0
}

/** The modes as a profile carries them, for the pack a team downloads: every rule named, so the pack does not depend on a default. */
export async function profileModes(db: Queryable, workspaceId: string): Promise<Record<string, RuleMode>> {
  const set = new Map((await db.query(`select rule, mode from core.timbre_rule_modes where workspace_id = $1`, [workspaceId])).rows.map((r) => [r.rule as string, r.mode as RuleMode]))
  return Object.fromEntries(SOURCE_RULE_IDS.map((id) => [id, set.get(id) ?? DEFAULT_RULE_MODE]))
}

const RANK: Record<RuleMode, number> = { off: 0, warn: 1, enforce: 2 }

/**
 * An owner sets a rule's mode. Toward enforce: asks for approval (the reason goes with it) and answers 'asked'. Away from enforce, or warn to off: set at once,
 * with the reason required, and answers 'set'. Choosing the mode it is already in changes nothing.
 */
export async function setCodeRuleMode(db: Db, ctx: RequestContext, rule: string, mode: RuleMode, reason: string | null): Promise<'set' | 'asked' | 'unchanged'> {
  if (!isRule(rule)) throw new TimbreNotFound()
  const why = reason?.trim() ? reason.trim().slice(0, 1000) : null
  const current = (await profileModes(db, ctx.workspaceId))[rule]
  const open = await openPromotion(db, ctx.workspaceId, rule)
  if (mode === current && !(open && mode !== 'enforce')) return 'unchanged'
  if (mode === 'enforce') {
    if (open) throw new TimbreRefused('Moving this rule to enforce is already waiting for approval.', 'already_asked')
    if (!(await engineeringCovered(db, ctx))) throw new TimbreRefused(`Choose who approves rules moved to enforce first, in Settings, under User Access.`, 'reviewers_missing', undefined, { stages: ['Engineering'] })
    const id = (await db.query(`insert into core.timbre_rule_promotions (workspace_id, rule, reason, created_by) values ($1, $2, $3, $4) returning id::text`, [ctx.workspaceId, rule, why, ctx.userId])).rows[0].id as string
    try {
      await openApprovalRequest(db, ctx, { subjectType: RULE_MODE_SUBJECT, subjectId: id, subjectVersion: 'enforce', title: `Enforce “${CODE_RULES[rule].title}”`, teamId: null })
    } catch (err) {
      await db.query(`delete from core.timbre_rule_promotions where id = $1`, [id])
      throw err
    }
    return 'asked'
  }
  if (!why) throw new TimbreRefused(`Say why this rule is ${mode === 'off' ? 'switched off' : 'only a warning'}: the reason is kept with the change.`, 'invalid_value', 'reason')
  if (open) await withdrawApprovalRequest(db, ctx, open.requestId, { byApp: true })
  if (mode === current) return 'set' // only the request was withdrawn
  await db.transaction(async (tx) => {
    await writeMode(tx, ctx, rule, mode, why, ctx.userId)
    await audit(tx, ctx, RANK[mode] < RANK[current] ? 'relaxed' : 'changed', { rule, title: CODE_RULES[rule].title, from: current, to: mode, reason: why })
  })
  return 'set'
}

/** Withdraws the open request to enforce a rule. */
export async function withdrawCodeRulePromotion(db: Db, ctx: RequestContext, rule: string): Promise<void> {
  if (!isRule(rule)) throw new TimbreNotFound()
  const open = await openPromotion(db, ctx.workspaceId, rule)
  if (!open) throw new TimbreRefused('Nothing is waiting for approval for this rule.', 'not_open')
  await withdrawApprovalRequest(db, ctx, open.requestId)
}

/** The open request for one rule, for answering it from the Rules screen. */
export const promotionRequestId = async (db: Queryable, workspaceId: string, rule: string) => (isRule(rule) ? (await openPromotion(db, workspaceId, rule))?.requestId ?? null : null)

// One flag per rule (David, 2026-12-18): warn or block, no off. Harmonic sets each rule's flag (RULE_SET in @higherwave/design-rules) and leans toward block;
// a team can only TIGHTEN a rule (warn to block), at once, without an approval, and can go back to Harmonic's own flag. Tightening a rule that Harmonic already
// blocks is not offered. The flag is the rule's for everything that reads it: a prototype's rendered check, a watched page, a repo's CI check and the MCP server.
//
// A team's choice is a row in core.timbre_rule_modes in mode 'enforce' (older rows may say 'warn' or 'off': both mean "Harmonic's flag" now). The row's rule id is the
// rule's own id; rows written under an older engine id (image-alt's a11y-missing-alt, say) still count, through flagFor's aliases.
//
// Earlier, moving a code rule to enforce asked an Engineering approver (subject 'design_rule_mode'). That is retired; the subject stays registered so a request still
// open can be answered from the approvals pages, which applies the tightening as before.
import { RULE_SET, SOURCE_RULE_IDS, flagFor, ruleFor, type Flag } from '@higherwave/design-rules'
import type { RequestContext } from './context.js'
import type { Db, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { registerApprovalSubject, type ApprovalRequestRow } from './approvals.js'
import type { WorkflowInput } from './approval-rules.js'
import { TimbreNotFound, TimbreRefused, reevaluate, teamFlags } from './timbre.js'

export const RULE_MODE_SUBJECT = 'design_rule_mode'
/** What a repo's pack says for a rule it does not name: each rule's own flag. */
export const DEFAULT_RULE_MODE = 'warn' as const

/** A rule's title for a message or a log, from any engine's id. */
export const ruleTitle = (id: string): string => ruleFor(id)?.title ?? id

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

async function writeMode(tx: Queryable, ctx: RequestContext, rule: string, mode: 'enforce', reason: string | null, by: string | null) {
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
    await audit(tx, { ...ctx, userId: p.created_by ?? ctx.userId }, 'enforced', { rule: p.rule, title: ruleTitle(p.rule), reason: p.reason })
  },
})


/**
 * A team's flag for a rule: block tightens it at once; warn returns it to Harmonic's own flag. An owner only. A rule Harmonic already blocks cannot be changed,
 * and a team cannot loosen below Harmonic's flag. The checks made so far are worked out again with the new flag.
 */
export async function setRuleFlag(db: Db, ctx: RequestContext, ruleId: string, flag: Flag): Promise<'set' | 'unchanged'> {
  const rule = RULE_SET.find((r) => r.id === ruleId || r.source.includes(ruleId))
  if (!rule) throw new TimbreNotFound()
  if (rule.flag === 'block') throw new TimbreRefused(`Harmonic already blocks “${rule.title}”, and a team cannot loosen it.`, 'invalid_value', 'flag')
  const keys = [rule.id, ...rule.source]
  const current = flagFor(rule.id, await teamFlags(db, ctx.workspaceId))
  if (current === flag) return 'unchanged'
  await db.transaction(async (tx) => {
    if (flag === 'block') {
      await writeMode(tx, ctx, rule.id, 'enforce', null, ctx.userId)
      await audit(tx, ctx, 'tightened', { rule: rule.id, title: rule.title, from: current, to: 'block' })
    } else {
      await tx.query(`delete from core.timbre_rule_modes where workspace_id = $1 and rule = any($2::text[])`, [ctx.workspaceId, keys])
      await audit(tx, ctx, 'returned_to_default', { rule: rule.id, title: rule.title, from: current, to: rule.flag })
    }
    await reevaluate(tx, ctx)
  })
  return 'set'
}

/** The modes a repo's pack carries: every source rule named, as the flag it has here (block is enforce), so the pack does not depend on a default. */
export async function profileModes(db: Queryable, workspaceId: string): Promise<Record<string, 'warn' | 'enforce'>> {
  const flags = await teamFlags(db, workspaceId)
  return Object.fromEntries(SOURCE_RULE_IDS.map((id) => [id, flagFor(id, flags) === 'block' ? 'enforce' : 'warn'] as const))
}

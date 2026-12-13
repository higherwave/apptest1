import { analyze, buildSteps, matchThemes } from '../shared/providers.mjs'
import { ApiError } from './errors.js'
import type { Env, Queryable } from './db.js'
import { insertMany } from './sql.js'
import { anthropicProvider } from './anthropic.js'
import { ModelOutputError, type AnalysisInput } from './ai-analysis.js'
import type { DraftInput, StepDraft } from './ai-drafting.js'
import type { MatchInput, Placement } from './ai-matching.js'
import type { DedupeInput, MergeGroup } from './ai-dedupe.js'
import type { RationaleInput, Rationale } from './ai-rationale.js'
import type { StoryboardDraft, StoryboardInput } from './ai-storyboard.js'
import type { PulseGroupInput, PulseGroupOutput } from './ai-pulse-topics.js'
import type { Judgement, LinkInput } from './ai-topic-links.js'
import { simulateGrouping } from './pulse-topics.js'

// The one seam between the app and any model. Each method has the input and output of the simulated function it replaces
// (shared/providers.mjs) and returns the value with what the call cost, so the app never needs to know which provider ran.
type Fn<K extends 'analyze' | 'buildSteps' | 'matchThemes'> = typeof import('../shared/providers.mjs')[K]
export type Usage = { inputTokens: number; outputTokens: number; costUsd: number; model?: string; /** Where the call ran, as the provider reported it ("us" or "global"). */ inferenceGeo?: string }
export type Priced<T> = { value: T; usage: Usage }
export type AiProvider = {
  name: string
  /** True when a call can cost money. Only live providers are budget-checked and recorded. */
  live: boolean
  analyze(...args: Parameters<Fn<'analyze'>>): Promise<Priced<ReturnType<Fn<'analyze'>>>>
  buildSteps(...args: Parameters<Fn<'buildSteps'>>): Promise<Priced<ReturnType<Fn<'buildSteps'>>>>
  matchThemes(...args: Parameters<Fn<'matchThemes'>>): Promise<Priced<ReturnType<Fn<'matchThemes'>>>>
  /** Whole-project analysis by a model, given the stages and study context. Providers without it use `analyze`. */
  /** One requirements step drafted by a model, in the shape of one simulated step. Providers without it use `buildSteps`. */
  draftStep?(input: DraftInput): Promise<Priced<StepDraft & { promptVersion: string }>>
  /** Places project themes under existing or new platform themes. Providers without it use `matchThemes`, which only knows the keyword list. */
  matchPlatform?(input: MatchInput): Promise<Priced<{ placements: Placement[]; promptVersion: string }>>
  /** Proposes platform themes to merge. Providers without it use a free word-overlap check. */
  suggestMerges?(input: DedupeInput): Promise<Priced<{ groups: MergeGroup[]; promptVersion: string }>>
  /** Writes why each ranked theme ranks where it does. Providers without it use a plain template from the same figures. */
  writeRationales?(input: RationaleInput): Promise<Priced<{ rationales: Rationale[]; promptVersion: string }>>
  /** Writes the model-written parts of a project's Storyboard. Providers without it use a plain draft from the same themes. */
  writeStoryboard?(input: StoryboardInput): Promise<Priced<{ draft: StoryboardDraft; promptVersion: string }>>
  /** Pulse: sorts customer signals into topics and says what kind each is. Providers without it use the word-overlap grouping. */
  groupPulse?(input: PulseGroupInput): Promise<Priced<{ output: PulseGroupOutput; promptVersion: string; model?: string }>>
  /** Judges which Pulse topics a project is about, by meaning. Providers without it leave matching to shared words (topic-links.ts). */
  linkTopics?(input: LinkInput): Promise<Priced<{ judgements: Judgement[]; promptVersion: string }>>
  analyzeProject?(input: AnalysisInput): Promise<Priced<{ themes: ReturnType<Fn<'analyze'>>; promptVersion: string }>>
}
export type Ai = { provider: AiProvider; env: Env }
export type Purpose = 'analysis' | 'spec_step' | 'theme_match' | 'storyboard' | 'pulse_topics' | 'topic_link'

const FREE: Usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 }

// The prototype's keyword logic. Free, deterministic, and what the app uses until a live provider is configured.
export const simulatedProvider: AiProvider = {
  name: 'stub',
  live: false,
  analyze: async (...a) => ({ value: analyze(...a), usage: FREE }),
  buildSteps: async (...a) => ({ value: buildSteps(...a), usage: FREE }),
  matchThemes: async (...a) => ({ value: matchThemes(...a), usage: FREE }),
  groupPulse: async (input) => ({ value: { output: simulateGrouping(input), promptVersion: 'simulated' }, usage: FREE }),
}

// Live providers register here by name (AI_PROVIDER). A factory returns nothing when it is not fully configured (no key), so the app stays simulated.
const LIVE: Record<string, (env: Env) => AiProvider | undefined> = { anthropic: (env) => anthropicProvider(env) }

// AI_ENABLED=false is the kill switch: whatever else is set, every call is simulated.
export function getProvider(env: Env): AiProvider {
  if (env.AI_ENABLED === 'false') return simulatedProvider
  const make = env.AI_PROVIDER ? LIVE[env.AI_PROVIDER] : undefined
  return make?.(env) ?? simulatedProvider
}

export const makeAi = (env: Env, provider: AiProvider = getProvider(env)): Ai => ({ provider, env })
export const aiMode = (ai: Ai): 'live' | 'simulated' => (ai.provider.live ? 'live' : 'simulated')

export const monthlyBudgetUsd = (env: Env): number => {
  const n = Number(env.AI_MONTHLY_BUDGET_USD)
  return env.AI_MONTHLY_BUDGET_USD && Number.isFinite(n) && n >= 0 ? n : 10
}

/** The platform-wide monthly AI ceiling (AI_PLATFORM_MONTHLY_USD), across every workspace, or null when none is set. */
export const platformCeilingUsd = (env: Env): number | null => {
  const n = Number(env.AI_PLATFORM_MONTHLY_USD)
  return env.AI_PLATFORM_MONTHLY_USD && Number.isFinite(n) && n >= 0 ? n : null
}

/**
 * This workspace's monthly AI cap: its own setting if it has one, else its plan's, else the deployment's (AI_MONTHLY_BUDGET_USD).
 * One AI account serves every workspace; each is held to its own cap, and the platform ceiling sits above them all.
 */
export async function workspaceBudget(db: Queryable, workspaceId: string, env: Env): Promise<{ budgetUsd: number; source: 'workspace' | 'plan' | 'deployment'; plan: string | null }> {
  const r = (await db.query(`select w.ai_monthly_usd as own, p.ai_monthly_usd as plan_usd, w.plan_key from core.workspaces w left join core.plans p on p.key = w.plan_key where w.id = $1`, [workspaceId])).rows[0]
  if (r?.own != null) return { budgetUsd: Number(r.own), source: 'workspace', plan: r.plan_key ?? null }
  if (r?.plan_usd != null) return { budgetUsd: Number(r.plan_usd), source: 'plan', plan: r.plan_key }
  return { budgetUsd: monthlyBudgetUsd(env), source: 'deployment', plan: null }
}

/**
 * This month's spend by the team of the project each call was for. A call that was for no one project (matching themes across projects, for example)
 * has no team and is listed as the workspace's own. One budget still governs the whole workspace; this only shows where it went.
 */
export async function spendByTeam(db: Queryable, workspaceId: string): Promise<{ teamId: string | null; name: string | null; spentUsd: number }[]> {
  const { rows } = await db.query(
    `select t.id as team_id, t.name, coalesce(sum(u.cost_usd), 0)::float8 as spent
       from core.ai_usage u
       left join core.agent_runs r on r.id = u.run_id
       left join core.projects p on p.id = r.project_id
       left join core.teams t on t.id = p.team_id
      where u.workspace_id = $1 and u.created_at >= date_trunc('month', now())
      group by t.id, t.name
      order by sum(u.cost_usd) desc, lower(t.name)`,
    [workspaceId],
  )
  return rows.map((r) => ({ teamId: (r.team_id ?? null) as string | null, name: (r.name ?? null) as string | null, spentUsd: r.spent as number }))
}

export async function spentThisMonthUsd(db: Queryable, workspaceId: string): Promise<number> {
  const r = await db.query(`select coalesce(sum(cost_usd), 0)::float8 as spent from core.ai_usage where workspace_id = $1 and created_at >= date_trunc('month', now())`, [workspaceId])
  return r.rows[0].spent as number
}

// How far through the month's budget the spend is, for the alerts. 'half' from 50%, 'high' from 80%, 'reached' at 100%.
export type SpendLevel = 'ok' | 'half' | 'high' | 'reached'
export const spendLevel = (spentUsd: number, budgetUsd: number): SpendLevel => {
  if (budgetUsd <= 0) return 'reached'
  const f = spentUsd / budgetUsd
  return f >= 1 ? 'reached' : f >= 0.8 ? 'high' : f >= 0.5 ? 'half' : 'ok'
}

export async function assertBudget(db: Queryable, ai: Ai, workspaceId: string): Promise<void> {
  if (!ai.provider.live) return
  const { budgetUsd } = await workspaceBudget(db, workspaceId, ai.env)
  if ((await spentThisMonthUsd(db, workspaceId)) >= budgetUsd) {
    throw new ApiError(503, 'ai_budget_reached', 'This workspace’s monthly AI budget is used up. Until next month, or until it is raised, everything uses the simulation.')
  }
  const ceiling = platformCeilingUsd(ai.env)
  if (ceiling !== null && Number((await db.query(`select core.platform_ai_spend_this_month() as total`)).rows[0].total) >= ceiling) {
    throw new ApiError(503, 'ai_budget_reached', 'The platform’s monthly AI limit is reached. Everything uses the simulation until next month.')
  }
}

export async function recordUsage(db: Queryable, ai: Ai, workspaceId: string, purpose: Purpose, usage: Usage, runId?: string): Promise<void> {
  if (!ai.provider.live || (!usage.inputTokens && !usage.outputTokens && !usage.costUsd)) return
  await insertMany(db, 'core.ai_usage', [{ workspace_id: workspaceId, run_id: runId ?? null, purpose, provider: ai.provider.name, model: usage.model ?? null, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cost_usd: usage.costUsd, inference_geo: usage.inferenceGeo ?? null }])
}

// Every model call goes through here: refuse when the month's budget is spent, run it, record what it cost.
// `db` should be the connection pool, not an open transaction, so the ledger keeps a call's cost even if the caller's work rolls back.
export async function callAi<T>(db: Queryable, ai: Ai, workspaceId: string, purpose: Purpose, call: (p: AiProvider) => Promise<Priced<T>>, runId?: string): Promise<T> {
  await assertBudget(db, ai, workspaceId)
  let priced: Priced<T>
  try {
    priced = await call(ai.provider)
  } catch (err) {
    // A call that was paid for but gave nothing usable still cost money, so it is recorded before the error goes on.
    const spent = (err as { usage?: Usage } | null)?.usage
    if (spent) await recordUsage(db, ai, workspaceId, purpose, spent, runId)
    throw err
  }
  const { value, usage } = priced
  await recordUsage(db, ai, workspaceId, purpose, usage, runId)
  return value
}

export type Fallback = 'budget' | 'credit'

// Notes what went wrong with a model call, for the owner's "last AI problem" report. It never throws: a failure to write the note must not
// turn a handled problem into a second one. Only the problem is kept, never the research text.
async function noteProblem(db: Queryable, workspaceId: string, purpose: Purpose, code: string, message: string, detail?: string): Promise<void> {
  try {
    await insertMany(db, 'core.ai_problems', [{ workspace_id: workspaceId, purpose, code, message, detail: detail ? detail.slice(0, 500) : null }])
  } catch (err) {
    console.error('could not record an AI problem', err instanceof Error ? err.message : err)
  }
}

export type AiProblem = { at: string; purpose: string; code: string; message: string; detail: string | null }

/** The most recent problems in the past 30 days, newest first. */
export async function recentAiProblems(db: Queryable, workspaceId: string, limit = 10): Promise<AiProblem[]> {
  const rows = (await db.query(`select created_at, purpose, code, message, detail from core.ai_problems where workspace_id = $1 and created_at > now() - interval '30 days' order by created_at desc limit $2`, [workspaceId, limit])).rows
  return rows.map((r) => ({ at: new Date(r.created_at).toISOString(), purpose: r.purpose, code: r.code, message: r.message, detail: r.detail }))
}

// Like callAi, but when the month's budget or the account's credit is used up the call is made again with the simulation, so
// the app stays usable. `fallback` says so. An unusable model reply becomes a plain 503; nothing is saved from it.
export async function callAiWithFallback<T>(db: Queryable, ai: Ai, workspaceId: string, purpose: Purpose, call: (p: AiProvider) => Promise<Priced<T>>, runId?: string): Promise<{ value: T; fallback?: Fallback }> {
  try {
    return { value: await callAi(db, ai, workspaceId, purpose, call, runId) }
  } catch (err) {
    const code = err instanceof ApiError ? err.code : ''
    if (code === 'ai_budget_reached' || code === 'ai_credit_exhausted') {
      await noteProblem(db, workspaceId, purpose, code, (err as ApiError).message, 'The simulation was used instead.')
      return { value: await callAi(db, { ...ai, provider: simulatedProvider }, workspaceId, purpose, call, runId), fallback: code === 'ai_budget_reached' ? 'budget' : 'credit' }
    }
    if (err instanceof ModelOutputError) {
      console.error(`ai_output_unusable (${purpose}): ${err.problems.join('; ').slice(0, 500)}`) // the problems only, never the text, so the Vercel log shows why
      const unusable = new ApiError(503, 'ai_output_unusable', 'The AI did not return a usable result. Nothing was changed; try again.')
      await noteProblem(db, workspaceId, purpose, unusable.code, unusable.message, err.problems.join('; '))
      throw unusable
    }
    if (err instanceof ApiError && code.startsWith('ai_')) await noteProblem(db, workspaceId, purpose, code, err.message)
    else if (!(err instanceof ApiError)) await noteProblem(db, workspaceId, purpose, 'ai_unexpected', 'The AI step stopped on an unexpected error.', err instanceof Error ? err.message.slice(0, 200) : undefined)
    throw err
  }
}

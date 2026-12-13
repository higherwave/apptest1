// The live provider: Anthropic's Messages API, called with plain fetch so there is no SDK retry loop that could hit a spend limit
// again and again. Analysis, requirements drafting and theme matching are live (slices E2 to E4).
import type { Env } from './db.js'
import { ApiError } from './errors.js'
import { analyzeWithModel, type AnalysisInput, type ModelCall } from './ai-analysis.js'
import { draftWithModel } from './ai-drafting.js'
import { matchWithModel } from './ai-matching.js'
import { linkWithModel } from './ai-topic-links.js'
import { dedupeWithModel } from './ai-dedupe.js'
import { rationalesWithModel } from './ai-rationale.js'
import { storyboardWithModel } from './ai-storyboard.js'
import { groupWithModel } from './ai-pulse-topics.js'
import { simulatedProvider, type AiProvider, type Usage } from './ai.js'

export const DEFAULT_ANALYSIS_MODEL = 'claude-sonnet-5-5'
export const DEFAULT_MATCH_MODEL = 'claude-haiku-5-5'
// Dollars per million tokens, input and output (prompts up to 100K tokens).
export const PRICES: Record<string, { in: number; out: number }> = {
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
}
const API_URL = 'https://api.anthropic.com/v1/messages'
const TIMEOUT_MS = 240_000 // under the 300 s function limit, so a stuck call fails with our message, not Vercel's

// Inference restricted to US infrastructure is billed at 1.1 times the global rate (Anthropic's data residency page).
export const US_INFERENCE_MULTIPLIER = 1.1
export const costUsd = (model: string, inputTokens: number, outputTokens: number, inferenceGeo?: string | null): number => {
  const p = PRICES[model]
  return p ? ((inputTokens * p.in + outputTokens * p.out) / 1_000_000) * (inferenceGeo === 'us' ? US_INFERENCE_MULTIPLIER : 1) : 0
}

/** AI_INFERENCE_GEO: "us" asks every call to run on US infrastructure only, "global" asks for the default. Unset sends nothing (the workspace's own setting applies). */
export const requestedGeo = (env: Env): 'us' | 'global' | undefined => (env.AI_INFERENCE_GEO === 'us' || env.AI_INFERENCE_GEO === 'global' ? env.AI_INFERENCE_GEO : undefined)

const unavailable = (code: string, message: string) => new ApiError(503, code, message)

// Turns a failed HTTP answer into one plain message. The raw body is never passed on (it could echo request text).
export function mapFailure(status: number, body: string): ApiError {
  if (status === 400 && /usage limit|credit balance/i.test(body)) {
    return unavailable('ai_credit_exhausted', 'The AI account has run out of credit or hit its limit. Top it up, or set AI_ENABLED=false to use the simulation.')
  }
  if (status === 429) return unavailable('ai_rate_limited', 'The AI service is busy or a limit was reached. Wait a minute and try again.')
  if (status === 401 || status === 403) return unavailable('ai_not_configured', 'The AI service rejected the API key. Check ANTHROPIC_API_KEY.')
  if (status >= 500) return unavailable('ai_unreachable', 'The AI service is not responding. Try again shortly.')
  return unavailable('ai_request_rejected', 'The AI service refused this request.')
}

export function anthropicCall(env: Env, model: string, fetchImpl: typeof fetch = fetch): ModelCall {
  const wanted = requestedGeo(env)
  return async ({ system, user, maxTokens }) => {
    let res: Response
    try {
      res = await fetchImpl(API_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY ?? '', 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }], ...(wanted ? { inference_geo: wanted } : {}) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw unavailable('ai_unreachable', 'The AI service did not answer in time. Try again shortly.')
    }
    if (!res.ok) throw mapFailure(res.status, await res.text().catch(() => ''))
    const json = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number; inference_geo?: string } } | null
    const text = (json?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
    const inputTokens = json?.usage?.input_tokens ?? 0
    const outputTokens = json?.usage?.output_tokens ?? 0
    // Where the call ran, as the provider reports it; if it does not say, what was asked for. The price follows it.
    const geo = json?.usage?.inference_geo ?? wanted ?? undefined
    if (wanted && json?.usage?.inference_geo && json.usage.inference_geo !== wanted) console.error(`AI call ran in "${json.usage.inference_geo}" but "${wanted}" was asked for (${model})`)
    const usage: Usage = { inputTokens, outputTokens, costUsd: costUsd(model, inputTokens, outputTokens, geo), model, ...(geo ? { inferenceGeo: geo } : {}) }
    return { text, usage }
  }
}

export function anthropicProvider(env: Env, fetchImpl?: typeof fetch): AiProvider | undefined {
  if (!env.ANTHROPIC_API_KEY) return undefined
  const model = env.AI_ANALYSIS_MODEL && PRICES[env.AI_ANALYSIS_MODEL] ? env.AI_ANALYSIS_MODEL : DEFAULT_ANALYSIS_MODEL
  const call = anthropicCall(env, model, fetchImpl)
  const draftModel = env.AI_DRAFT_MODEL && PRICES[env.AI_DRAFT_MODEL] ? env.AI_DRAFT_MODEL : DEFAULT_ANALYSIS_MODEL
  const draftCall = draftModel === model ? call : anthropicCall(env, draftModel, fetchImpl)
  const matchModel = env.AI_MATCH_MODEL && PRICES[env.AI_MATCH_MODEL] ? env.AI_MATCH_MODEL : DEFAULT_MATCH_MODEL
  const matchCall = anthropicCall(env, matchModel, fetchImpl)
  // Pulse topics: accuracy matters most, so the stronger model unless AI_TOPIC_MODEL says otherwise.
  const topicModel = env.AI_TOPIC_MODEL && PRICES[env.AI_TOPIC_MODEL] ? env.AI_TOPIC_MODEL : DEFAULT_ANALYSIS_MODEL
  const topicCall = topicModel === model ? call : anthropicCall(env, topicModel, fetchImpl)
  return {
    ...simulatedProvider,
    name: 'anthropic',
    live: true,
    analyzeProject: async (input: AnalysisInput) => {
      const r = await analyzeWithModel(call, input)
      return { value: { themes: r.themes, promptVersion: r.promptVersion }, usage: r.usage }
    },
    matchPlatform: async (input) => {
      const r = await matchWithModel(matchCall, input)
      return { value: { placements: r.placements, promptVersion: r.promptVersion }, usage: r.usage }
    },
    suggestMerges: async (input) => {
      const r = await dedupeWithModel(matchCall, input)
      return { value: { groups: r.groups, promptVersion: r.promptVersion }, usage: r.usage }
    },
    writeRationales: async (input) => {
      const r = await rationalesWithModel(matchCall, input)
      return { value: { rationales: r.rationales, promptVersion: r.promptVersion }, usage: r.usage }
    },
    writeStoryboard: async (input) => {
      const r = await storyboardWithModel(draftCall, input)
      return { value: { draft: r.draft, promptVersion: r.promptVersion }, usage: r.usage }
    },
    groupPulse: async (input) => {
      const r = await groupWithModel(topicCall, input)
      return { value: { output: r.output, promptVersion: r.promptVersion, model: r.usage.model }, usage: r.usage }
    },
    // Automatic matching (slice 2): the small, fast model (Haiku 5.5 unless AI_MATCH_MODEL says otherwise), decided 2026-12-13.
    linkTopics: async (input) => {
      const r = await linkWithModel(matchCall, input)
      return { value: { judgements: r.judgements, promptVersion: r.promptVersion }, usage: r.usage }
    },
    draftStep: async (input) => {
      const r = await draftWithModel(draftCall, input)
      return { value: { ...r.draft, promptVersion: r.promptVersion }, usage: r.usage }
    },
  }
}

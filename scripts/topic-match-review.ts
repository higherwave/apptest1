// The review before AI matching is switched on (the gate after automatic matching, slice 2). Runs the real model on a fixed set of project and topic pairs from the
// Anchor CX story, where the right answer is known, and prints what the model and shared words each decide beside it. Writes nothing; reads no database.
//
//   ANTHROPIC_API_KEY=... npx tsx scripts/topic-match-review.ts        (AI_MATCH_MODEL picks another model; Haiku 5.5 by default)
//
// Without a key it prints the word matching alone. The worst mistake is a link that would count but should not ("counts wrongly"): it skews a verdict without
// anyone seeing it, so the review looks at that line first.
import { anthropicCall, DEFAULT_MATCH_MODEL } from '../server/anthropic.js'
import { linkStrength, linkWithModel, type Decision, type LinkInput } from '../server/ai-topic-links.js'
import { MIN_SUGGEST, scoreTopic, STRONG } from '../server/topic-links.js'
import { terms } from '../server/pulse-topics.js'

type Expect = Decision | 'same-or-related' | 'related-or-different'
const TOPICS = [
  { id: 'trust', title: 'Trust and accuracy', samples: ['Another account went red this morning and the health score gave no reason. I had to guess on the call with the customer.', 'The score is green but the customer told us on the call they are evaluating other vendors. Something is missing from the score.'] },
  { id: 'handoffs', title: 'Handoffs and lost context', samples: ['When support hands a case to success I get a ticket link and no history. I start the investigation again from scratch.', 'We lost a day on a hard case because the handoff note had no context.'] },
  { id: 'reporting', title: 'Reporting and digests', samples: ['I rebuilt the monthly portfolio report by hand again. Three exports and four hours I would rather spend with customers.', 'Our board wants one page of renewals at risk. Today I rebuild that slide by hand before every quarterly review.'] },
  { id: 'renewal', title: 'Renewal preparation', samples: ['Preparing a renewal still means five tabs. The context is all there, just never on one page.', 'The renewal playbook is built for mid-market. My enterprise accounts need different steps and I cannot edit it.'] },
  { id: 'alerts', title: 'Alerts and notifications', samples: ['The health score dropped twelve points on a Friday and the account owner only found out on Monday. Nobody told us.', 'I get forty alerts a day and ignore most of them.'] },
  { id: 'pricing', title: 'Pricing and cost', samples: ['The renewal quote jumped 30% and nobody could explain the new tier.', 'We pay per seat for people who log in once a quarter.'] },
  { id: 'integrations', title: 'Integrations', samples: ['The Salesforce sync drops notes every few days.', 'We need a webhook when a health score changes.'] },
  { id: 'onboarding', title: 'Onboarding and setup', samples: ['Setting up a new region took our admins two weeks.', 'Provisioning users one by one is painful during rollout.'] },
]
const PROJECTS: { name: string; about: string[]; expect: Record<string, Expect> }[] = [
  {
    name: 'Health score trust',
    about: ['How people judge account health today, how they find out about risk, and where context is lost between teams', 'Where trust in the health score breaks', 'How risk is found today', 'Where context is lost'],
    expect: { trust: 'same', handoffs: 'same-or-related', alerts: 'same-or-related', reporting: 'related-or-different', renewal: 'related-or-different', pricing: 'different', integrations: 'related-or-different', onboarding: 'different' },
  },
  {
    name: 'Renewal workspace',
    about: ['Whether the renewal workspace prototype lets a CSM prepare a renewal without leaving the page, and whether showing risk factors earns trust in the score', 'A renewal prepared without leaving the page', 'More trust in the score with risk factors shown'],
    expect: { renewal: 'same', trust: 'same-or-related', handoffs: 'related-or-different', reporting: 'related-or-different', alerts: 'related-or-different', pricing: 'related-or-different', integrations: 'related-or-different', onboarding: 'different' },
  },
  {
    name: 'Portfolio reporting',
    about: ['Whether a weekly digest, a drill-down portfolio dashboard and a board-ready export replace manual reporting, and what leaders would act on', 'Replaces manual reporting', 'What leaders would act on'],
    expect: { reporting: 'same', alerts: 'related-or-different', renewal: 'related-or-different', trust: 'related-or-different', handoffs: 'different', pricing: 'different', integrations: 'related-or-different', onboarding: 'different' },
  },
  {
    // Started from scratch, in other words: the case word matching misses.
    name: 'Account handover checklist',
    about: ['Can a checklist make sure nothing is dropped when a case moves from the support desk to the account manager?'],
    expect: { handoffs: 'same', trust: 'different', reporting: 'different', renewal: 'different', alerts: 'related-or-different', pricing: 'different', integrations: 'related-or-different', onboarding: 'different' },
  },
  {
    name: 'Exec one-pager',
    about: ['A single page leaders can read before the quarterly business review, built without spreadsheets'],
    expect: { reporting: 'same', renewal: 'related-or-different', trust: 'related-or-different', handoffs: 'different', alerts: 'related-or-different', pricing: 'different', integrations: 'different', onboarding: 'different' },
  },
  {
    name: 'Seat-based billing',
    about: ['Charge only for people who actually use the product each month, so the renewal price is easy to explain'],
    expect: { pricing: 'same', renewal: 'related-or-different', trust: 'different', handoffs: 'different', reporting: 'different', alerts: 'different', integrations: 'different', onboarding: 'related-or-different' },
  },
  {
    name: 'Faster workspace setup',
    about: ['Let a new customer’s admins add their people and regions in an afternoon instead of weeks'],
    expect: { onboarding: 'same', pricing: 'different', trust: 'different', handoffs: 'different', reporting: 'different', renewal: 'different', alerts: 'different', integrations: 'related-or-different' },
  },
]

const ok = (e: Expect, d: Decision) => e === d || (e === 'same-or-related' && d !== 'different') || (e === 'related-or-different' && d !== 'same')
const shouldNotCount = (e: Expect) => e !== 'same' && e !== 'same-or-related'
const wordDecision = (s: number): string => (s >= STRONG ? 'counts' : s >= MIN_SUGGEST ? 'ask' : '-')
const outcome = (strength: number | null) => (strength === null ? '-' : strength >= STRONG ? 'counts' : 'ask')

async function main() {
  const key = process.env.ANTHROPIC_API_KEY
  const model = process.env.AI_MATCH_MODEL || DEFAULT_MATCH_MODEL
  const call = key ? anthropicCall({ ANTHROPIC_API_KEY: key, AI_INFERENCE_GEO: process.env.AI_INFERENCE_GEO }, model) : null
  if (!call) console.log('No ANTHROPIC_API_KEY: word matching only.\n')
  let pairs = 0, agree = 0, wrongCounts = 0, missed = 0, wordsAgree = 0, cost = 0
  for (const p of PROJECTS) {
    const words = new Set(terms([p.name, ...p.about].join(' \n ')))
    const input: LinkInput = { project: { name: p.name, about: p.about }, topics: TOPICS }
    const r = call ? await linkWithModel(call, input) : null
    cost += r?.usage.costUsd ?? 0
    console.log(`\n${p.name}`)
    for (const t of TOPICS) {
      const e = p.expect[t.id]
      const ws = scoreTopic(words, { title: t.title, bodies: t.samples }).strength
      const wd = wordDecision(ws)
      wordsAgree += (e === 'same' ? wd === 'counts' : shouldNotCount(e) ? wd !== 'counts' : true) ? 1 : 0
      pairs++
      const j = r?.judgements.find((x) => x.topicId === t.id)
      const strength = j ? linkStrength(j) : null
      const good = j ? ok(e, j.decision) : false
      if (j && good) agree++
      if (j && shouldNotCount(e) && strength !== null && strength >= STRONG) wrongCounts++
      if (j && e === 'same' && j.decision !== 'same') missed++
      const ai = j ? `${j.decision} ${j.confidence.toFixed(2)} → ${outcome(strength)}` : 'n/a'
      console.log(`  ${good || !j ? ' ' : '✗'} ${t.title.padEnd(26)} expected ${e.padEnd(20)} model ${ai.padEnd(26)} words ${wd.padEnd(6)} ${j?.reason ? `“${j.reason}”` : ''}`)
    }
  }
  console.log(`\n${pairs} pairs.`)
  if (call) {
    console.log(`Model (${model}) agrees on ${agree} of ${pairs}.`)
    console.log(`Counts wrongly (would skew a verdict): ${wrongCounts}.`)
    console.log(`Misses a clear "same": ${missed}.`)
    console.log(`Cost: $${cost.toFixed(4)}.`)
  }
  console.log(`Shared words get the "counts" call right on ${wordsAgree} of ${pairs}.`)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})

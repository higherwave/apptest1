import type { PulseTopic } from '../../api/client'
import { CHANNEL_LABEL } from './channels'

type Addressed = NonNullable<PulseTopic['addressed']>

// What customers say about a topic since the launch that addressed it, judged for that topic alone (server/topic-verdicts.ts), and what that does to its rank.
const STATUS: Record<Addressed['status'], { label: string; tag: 'blue' | 'red' | 'magenta' | 'green' | 'gray'; effect: string }> = {
  watching: { label: 'Launched · watching', tag: 'blue', effect: 'It keeps its place until there is enough to tell whether customers see it as fixed.' },
  still_raised: { label: 'Launched · still being raised', tag: 'magenta', effect: 'Customers raise it as much as before, so it keeps its full place.' },
  worse: { label: 'Launched · worse since', tag: 'red', effect: 'Customers raise it more than before, so it counts one and a half times and moves up.' },
  improving: { label: 'Launched · improving', tag: 'green', effect: 'Customers raise it less, so it counts half while that holds.' },
  resolved: { label: 'Better at 90 days', tag: 'gray', effect: 'Still quieter at the 90-day review, so it moves to the end of the list. It is solved once confirmed at 180 days with two sources agreeing, one of them customers in their own words. It comes back if customers start raising it again.' },
}
// Solved (step 2 slice 4): better at the 90-day review and confirmed at 180 days, agreed by two sources, one of them direct customer feedback, and no source worse.
const SOLVED = { label: 'Solved', tag: 'green' as const, effect: 'Two sources agree it is better, one of them customers in their own words, so it has left Top Priorities. It comes back if any source turns.' }
const shown = (a: Addressed) => (a.solved ? SOLVED : STATUS[a.status])

/** The short tag for a topic a launch has addressed: "Launched · watching", "Better at 90 days", "Solved". */
export const addressedLabel = (a: Addressed) => shown(a).label
export const addressedTag = (a: Addressed) => shown(a).tag

/** The sentences for a topic a launch has addressed: what launched, what customers say about this topic since, and what that does to its place. */
export const addressedNote = (a: Addressed) =>
  `${a.launchName} launched on ${new Date(`${a.startedOn}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} to address this. ${a.reason} ${shown(a).effect}`

// The shared verdict (server/topic-verdicts.ts): how sure the reading is, and what each channel says on its own.
const CONFIDENCE: Record<Addressed['confidence'], string> = { too_early: 'Too early to tell', early: 'Early signal', confirmed: 'Confirmed' }
const DIRECTION: Record<Addressed['direction'], string> = { better: 'better', unchanged: 'no change', worse: 'worse', unclear: 'not enough said yet' }
/** "Early signal" or "Confirmed": confirmed from 180 days after the go. */
export const confidenceLabel = (a: Addressed) => CONFIDENCE[a.confidence]
/** One line per channel the topic is heard in: "Call notes: better". */
export const sourceLines = (a: Addressed, label: (channel: string) => string) => a.sources.map((s) => ({ channel: s.channel, text: `${label(s.channel)}: ${DIRECTION[s.direction]}`, reason: s.reason }))
/** Said when two sources read the topic differently, so nobody takes one channel's word for all of them. */
export const disagreeNote = 'The sources disagree: check each before treating this as settled.'
/** "Solved since Mar 3, 2027: Call notes and HubSpot Support both say better." Null when not solved. */
export const solvedNote = (a: Addressed, label: (channel: string) => string) => {
  if (!a.solved) return null
  const agreed = a.sources.filter((s) => s.direction === 'better').map((s) => label(s.channel))
  const since = a.solvedSince ? ` since ${new Date(`${a.solvedSince}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}` : ''
  return `Solved${since}: ${agreed.length > 2 ? `${agreed.slice(0, -1).join(', ')} and ${agreed.at(-1)}` : agreed.join(' and ')} ${agreed.length === 2 ? 'both say' : 'all say'} better.`
}
/** A source's name: a Pulse channel, or the measures the launch's team records (step 2 slice 5). */
export const sourceLabel = (channel: string) => (channel === 'launch_measures' ? 'Launch measures' : (CHANNEL_LABEL[channel as keyof typeof CHANNEL_LABEL] ?? channel))
/** Said beside an early signal: why it is not yet confirmed (decided 2026-12-14). */
export const timeToValueNote = 'Time to value at the right scale can take a couple of releases, while customers upgrade, adopt and find value, so a reading is confirmed only 180 days after the launch.'

import type { PulseTopic } from '../../api/client'

type Addressed = NonNullable<PulseTopic['addressed']>

// What customers say about a topic since the launch that addressed it, judged for that topic alone (server/topic-verdicts.ts), and what that does to its rank.
const STATUS: Record<Addressed['status'], { label: string; tag: 'blue' | 'red' | 'magenta' | 'green' | 'gray'; effect: string }> = {
  watching: { label: 'Launched · watching', tag: 'blue', effect: 'It keeps its place until there is enough to tell whether customers see it as fixed.' },
  still_raised: { label: 'Launched · still being raised', tag: 'magenta', effect: 'Customers raise it as much as before, so it keeps its full place.' },
  worse: { label: 'Launched · worse since', tag: 'red', effect: 'Customers raise it more than before, so it counts one and a half times and moves up.' },
  improving: { label: 'Launched · improving', tag: 'green', effect: 'Customers raise it less, so it counts half while that holds.' },
  resolved: { label: 'Resolved', tag: 'gray', effect: 'Still quieter at the 90-day review, so it moves to the end of the list. It comes back if customers start raising it again.' },
}

/** The short tag for a topic a launch has addressed: "Launched · watching", "Resolved". */
export const addressedLabel = (a: Addressed) => STATUS[a.status].label
export const addressedTag = (a: Addressed) => STATUS[a.status].tag

/** The sentences for a topic a launch has addressed: what launched, what customers say about this topic since, and what that does to its place. */
export const addressedNote = (a: Addressed) =>
  `${a.launchName} launched on ${new Date(`${a.startedOn}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} to address this. ${a.reason} ${STATUS[a.status].effect}`

// The shared verdict (server/topic-verdicts.ts): how sure the reading is, and what each channel says on its own.
const CONFIDENCE: Record<Addressed['confidence'], string> = { too_early: 'Too early to tell', early: 'Early signal', confirmed: 'Confirmed' }
const DIRECTION: Record<Addressed['direction'], string> = { better: 'better', unchanged: 'no change', worse: 'worse', unclear: 'not enough said yet' }
/** "Early signal" or "Confirmed": confirmed from 90 days after the go. */
export const confidenceLabel = (a: Addressed) => CONFIDENCE[a.confidence]
/** One line per channel the topic is heard in: "Call notes: better". */
export const sourceLines = (a: Addressed, label: (channel: string) => string) => a.sources.map((s) => ({ channel: s.channel, text: `${label(s.channel)}: ${DIRECTION[s.direction]}`, reason: s.reason }))
/** Said when two sources read the topic differently, so nobody takes one channel's word for all of them. */
export const disagreeNote = 'The sources disagree: check each before treating this as settled.'

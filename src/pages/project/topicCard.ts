// The Customer topics card's rules, apart from the screen so the tests can read them.
import type { TopicLinks } from '../../api/client'

type Link = TopicLinks['links'][number]

/** At most this many "Is this the same problem?" questions at once, strongest first (automatic matching plan, slice 3). */
export const MAX_QUESTIONS = 3

/** What the card shows: the links that count, and the suggestions that wait for a person, strongest first and capped. Pure, so the tests can read it. */
export function splitLinks(links: Link[]): { linked: Link[]; questions: Link[]; more: number } {
  const linked = links.filter((l) => l.counts)
  const waiting = links.filter((l) => !l.counts && l.state === 'suggested').sort((a, b) => (b.strength ?? 0) - (a.strength ?? 0) || a.title.localeCompare(b.title))
  return { linked, questions: waiting.slice(0, MAX_QUESTIONS), more: Math.max(0, waiting.length - MAX_QUESTIONS) }
}

type Known = TopicLinks['known'][number]
type KnownProject = Known['projects'][number]

const STAGE: Record<KnownProject['stage'], string> = { research: 'researching', requirements: 'requirements published', launch: 'preparing launch', launched: 'launched' }
// A launch's result rolled up from its topics (the shared verdict), or on a check made before the roll-up, the launch-level verdict.
const VERDICT: Record<string, string> = { worked: 'worked', needs_attention: 'needs attention', watching: 'still watching', improving: 'improving', no_change: 'no change yet', worse: 'worse', too_early: 'too early to tell', not_enough_signal: 'not enough signal yet' }

/** How far another project on the topic has come, in a few words: "launched, improving", "researching". */
export const projectStatus = (p: Pick<KnownProject, 'stage' | 'verdict'>) => (p.stage === 'launched' && p.verdict && VERDICT[p.verdict] ? `launched, ${VERDICT[p.verdict]}` : STAGE[p.stage])

/** Whether there is anything to say beyond the topic's own signal count. */
export const knowsMore = (k: Known | undefined) => !!k && (k.accounts > 0 || k.projects.length > 0 || k.themes.length > 0)

/**
 * Why a link was made, in words a person reads. A shared-word match stores the word stems it found ("prepar", "mean"), which read as typos, so it is said plainly instead; the
 * model's one-line reason is shown as it is.
 */
export const reasonText = (l: Pick<TopicLinks['links'][number], 'reason'>): string | null => (!l.reason ? null : /^Shares /.test(l.reason) ? 'Uses the same words as this project' : l.reason)

type Reading = NonNullable<Known['reading']>
const DIRECTION: Record<Reading['direction'], string> = { better: 'Better', unchanged: 'Still raised', worse: 'Worse', unclear: 'Too little said yet' }
const CONFIDENCE: Record<Reading['confidence'], string> = { too_early: 'too early', early: 'early signal', confirmed: 'confirmed' }
/** The topic's verdict now, the same one Pulse shows: "Better, early signal", or "Solved" once two sources agree and it is confirmed at 180 days. */
export const readingText = (r: Pick<Reading, 'direction' | 'confidence'> & { solved?: boolean }) => (r.solved ? 'Solved' : `${DIRECTION[r.direction]}, ${CONFIDENCE[r.confidence]}`)
/** The tag colour for a reading: green when better, red when worse or still raised once confirmed, otherwise outlined. */
export const readingTag = (r: Pick<Reading, 'direction' | 'confidence'>): 'green' | 'red' | 'outline' =>
  r.direction === 'better' ? 'green' : r.direction === 'worse' || (r.direction === 'unchanged' && r.confidence === 'confirmed') ? 'red' : 'outline'

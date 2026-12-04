import type { PulseTopic } from '../../api/client'

const VERDICT = { improving: 'improving', no_change: 'no change', worse: 'worse', too_early: 'too early to tell', not_enough_signal: 'not enough signal' } as const

/** The short tag for a topic a launch has addressed: "Launched · watching". */
export const addressedLabel = (a: NonNullable<PulseTopic['addressed']>) => (a.verdict ? `Launched · ${VERDICT[a.verdict]}` : 'Launched · watching')

/** The sentence for a topic a launch has addressed. */
export const addressedNote = (a: NonNullable<PulseTopic['addressed']>) =>
  `${a.launchName} launched on ${new Date(`${a.startedOn}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} to address this. Signals can keep arriving until every account has adopted it, so they are watched${a.verdict ? ` (customers say: ${VERDICT[a.verdict]})` : ''} rather than counted as new work.`

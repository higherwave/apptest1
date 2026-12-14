import styles from './LifecycleStrip.module.scss'

export type LifecycleStage = 'research' | 'requirements' | 'launch' | 'launched'

// The launch's result rolled up from its topics (the shared verdict); a check made before the roll-up carries the launch-level verdict.
const VERDICT = { worked: 'worked', needs_attention: 'needs attention', watching: 'watching', improving: 'improving', no_change: 'no change', worse: 'worse', too_early: 'too early to tell', not_enough_signal: 'not enough signal' } as const
const STEPS = ['Customer signals', 'Research', 'Requirements', 'Launch', 'What customers say'] as const
const CURRENT: Record<LifecycleStage, number> = { research: 1, requirements: 2, launch: 3, launched: 4 }
const dayText = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })

// Where a project is in the thread that starts with what customers said: their signals, the research, the requirements, the launch, and what they say afterwards. The same strip is on a
// topic, on a launch and wherever a project is shown, so the thread reads the same everywhere.
export function LifecycleStrip({ stage, signals, goOn, verdict, label }: { stage: LifecycleStage; signals?: number | null; goOn?: string | null; verdict?: string | null; label: string }) {
  const at = CURRENT[stage]
  const detail = (i: number): string | null => {
    if (i === 0) return signals ? `${signals} ${signals === 1 ? 'signal' : 'signals'}` : null
    if (i === 3) return goOn ? `Go on ${dayText(goOn)}` : stage === 'launch' ? 'Being prepared' : null
    if (i === 4) return stage === 'launched' ? (verdict && verdict in VERDICT ? VERDICT[verdict as keyof typeof VERDICT] : 'Watching') : null
    return null
  }
  return (
    <ol className={styles.strip} aria-label={label} data-testid="lifecycle-strip" data-stage={stage}>
      {STEPS.map((name, i) => {
        const state = i < at ? 'done' : i === at ? 'current' : 'next'
        const d = detail(i)
        return (
          <li key={name} className={styles.step} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
            <span className={styles.name}>{name}</span>
            {d && <span className={styles.detail}>{d}</span>}
          </li>
        )
      })}
    </ol>
  )
}

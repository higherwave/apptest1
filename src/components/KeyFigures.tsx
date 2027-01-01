import { SkeletonText } from '@carbon/react'
import { TrendLine, type TrendPoint } from '../pages/timbre/TrendLine'
import styles from './KeyFigures.module.scss'

export type KeyFigure = {
  id: string
  label: string
  value: string
  /** What moved, in words. */
  note?: string
  /** Earlier values, oldest first, drawn as a line under the figure from zero to `max`. */
  history?: TrendPoint[]
  max?: number
  /** The line's accessible name (default "<label> over time"). */
  historyLabel?: string
}

// The few numbers that matter first, each named, with what moved in words and a line of its history.
export function KeyFigures({ figures, loading }: { figures: KeyFigure[]; loading?: boolean }) {
  return (
    <div className={styles.figures}>
      {figures.map((f) => (
        <section key={f.id} className={styles.figure} aria-labelledby={`figure-${f.id}`} data-testid={f.id}>
          <h2 id={`figure-${f.id}`} className={styles.label}>{f.label}</h2>
          {loading ? <SkeletonText heading /> : <p className={styles.value}>{f.value}</p>}
          {!loading && f.note && <p className={styles.note}>{f.note}</p>}
          {!loading && f.history && <TrendLine max={f.max ?? Math.max(...f.history.map((p) => p.value), 1)} label={f.historyLabel ?? `${f.label} over time`} points={f.history} />}
        </section>
      ))}
    </div>
  )
}

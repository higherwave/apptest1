import type { ReactNode } from 'react'
import styles from './TrendSparkline.module.scss'

// A small line of recent values, oldest first (a key figure's history, a trend column): text-coloured, sized to sit beside text. Carbon has no sparkline,
// so this is the design system's. It is decoration (aria-hidden): what it shows is always said in words beside it (the latest value and its direction).

/** Points for a small line in a 100 x 24 box. */
function sparkPoints(values: number[]): string {
  if (values.length < 2) return ''
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1
  return values.map((v, i) => `${(i / (values.length - 1)) * 100},${22 - ((v - lo) / span) * 20}`).join(' ')
}

export function TrendSparkline({ values }: { values: number[] }) {
  const points = sparkPoints(values)
  if (!points) return null
  return (
    <svg className={styles.spark} viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/** A table cell for a trend column: the small line, then the words that say the latest value and its direction ("63, up 8"). */
export function TrendCell({ values, words }: { values: number[]; words: ReactNode }) {
  return <span className={styles.cell}><TrendSparkline values={values} /><span>{words}</span></span>
}

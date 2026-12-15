import styles from './Timbre.module.scss'

// How one number moved over the checks, oldest first: a line with a point for each, evenly spaced, from zero to `max` so the heights are honest. A dashed upright line marks a check
// held to other rules than the one before, so a step there is not read as the page changing. Each point says its value on hover; the same figures are listed in words nearby.
export type TrendPoint = { value: number; note: string; mark?: boolean }

const W = 320
const H = 72
const PAD = 8

export function TrendLine({ points, max, label }: { points: TrendPoint[]; max: number; label: string }) {
  if (points.length < 2) return null
  const top = Math.max(max, 1)
  const step = (W - 2 * PAD) / (points.length - 1)
  const x = (i: number) => PAD + i * step
  const y = (v: number) => H - PAD - (Math.min(v, top) / top) * (H - 2 * PAD)
  return (
    <svg className={styles.trend} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <line className={styles.trendBase} x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} />
      <line className={styles.trendGrid} x1={PAD} x2={W - PAD} y1={PAD} y2={PAD} />
      {points.map((p, i) => p.mark && <line key={i} className={styles.trendMark} data-testid="trend-mark" x1={x(i) - step / 2} x2={x(i) - step / 2} y1={0} y2={H} />)}
      <polyline className={styles.trendPath} points={points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')} />
      {points.map((p, i) => (
        <g key={i}>
          <circle className={styles.trendDot} cx={x(i)} cy={y(p.value)} r={i === points.length - 1 ? 5 : 4} />
          <circle className={styles.trendHit} cx={x(i)} cy={y(p.value)} r={Math.min(12, step / 2)}><title>{p.note}</title></circle>
        </g>
      ))}
    </svg>
  )
}

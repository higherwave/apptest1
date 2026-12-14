import styles from './PageHero.module.scss'

// Resonance's title region picture, after its mark (a ripple of five upright strokes: tall, middle, short, middle, tall). The same figure repeats across the
// row, running from the mark's green through blue and violet to its pink. A picture only: hidden from assistive tech, never takes clicks, does not move.
// Same scale as the other title pictures: 640 by 160, a bar 4 wide every 8.5, filling its area from the right.
const BARS = 75
const PITCH = 8.5
const WIDTH = BARS * PITCH
const HEIGHT = 160
// The five strokes of the mark as shares of its tallest.
const FIGURE = [1, 0.59, 0.21, 0.59, 1]
const PEAK = 100

// Each figure swells and settles with its place in the row, longer toward the middle, so the repeats read as a ripple and do not look stamped.
const bars = Array.from({ length: BARS }, (_, i) => {
  const at = (Math.floor(i / FIGURE.length) * FIGURE.length + 2) / BARS
  const swell = (Math.sin(Math.PI * at) * 0.55 + 0.45) * (Math.sin(at * 9 + 0.6) * 0.18 + 0.82)
  const h = Math.max(8, FIGURE[i % FIGURE.length] * swell * PEAK)
  return { x: i * PITCH + (PITCH - 4) / 2, y: (HEIGHT - h) / 2, h }
})

export function ResonanceGraphic() {
  return (
    <svg className={styles.wave} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="resonance-fill" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={WIDTH} y2="0">
          <stop offset="0%" className={styles.stopGreen} />
          <stop offset="35%" className={styles.stopTeal} />
          <stop offset="60%" className={styles.stopBlue} />
          <stop offset="80%" className={styles.stopViolet} />
          <stop offset="100%" className={styles.stopPink} />
        </linearGradient>
      </defs>
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width="4" height={b.h} rx="2" fill="url(#resonance-fill)" />
      ))}
    </svg>
  )
}

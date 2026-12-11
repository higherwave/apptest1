import styles from './PageHero.module.scss'

// Harmonic's title region picture, after its mark (five staggered bars: centre, raised, centre, lowered, centre). The same figure repeats across the row,
// in the title region's blue to purple (sky, blue, violet, lilac; no mint, so it reads apart from Signal Flow's wave). A picture only: hidden from assistive
// tech, never takes clicks, does not move. Same scale as WaveGraphic: 640 by 160, a bar 4 wide every 8.5, filling its area from the right.
const BARS = 75
const PITCH = 8.5
const WIDTH = BARS * PITCH
const HEIGHT = 160
// How far each bar of the figure sits from the middle, as a share of its length. The mark itself moves a bar by about half its length, but its thick
// strokes overlap a lot; at this size thin bars need a smaller step (about a third) to read as tightly as the mark does (decided 2026-12-10).
const STEP = [0, -0.3, 0, 0.3, 0]
// The longest bar. With its step it reaches 62 / 2 + 62 * 0.3 = 50 from the middle, inside the 62 the title region shows once the picture is scaled to a wide screen (as WaveGraphic caps its bars at 125 of 160).
const PEAK = 62

// A gently varying length, longer toward the middle of the row, so the repeats do not look stamped.
const length = (i: number) => {
  const x = i / BARS
  const envelope = Math.sin(Math.PI * x) * 0.55 + 0.45
  const wave = Math.sin(x * 7 + 1.2) * 0.2 + 0.8
  return envelope * wave
}
const raw = Array.from({ length: BARS }, (_, i) => length(i))
const top = Math.max(...raw)
const bars = raw.map((r, i) => {
  const h = Math.max(10, (r * PEAK) / top)
  const centre = HEIGHT / 2 + STEP[i % STEP.length] * h
  return { x: i * PITCH + (PITCH - 4) / 2, y: centre - h / 2, h }
})

export function HarmonicGraphic() {
  return (
    <svg className={styles.wave} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="harmonic-fill" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={WIDTH} y2="0">
          <stop offset="0%" className={styles.stopSky} />
          <stop offset="40%" className={styles.stopBlue} />
          <stop offset="75%" className={styles.stopViolet} />
          <stop offset="100%" className={styles.stopLilac} />
        </linearGradient>
      </defs>
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width="4" height={b.h} rx="2" fill="url(#harmonic-fill)" />
      ))}
    </svg>
  )
}

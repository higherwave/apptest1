import { useEffect, useId, useRef, useState } from 'react'
import styles from './PageHero.module.scss'

// The one picture behind every title region and the project bar (2026-12-17, "edge rings"): quiet circles centred on the right edge, fading as they grow. It took the
// place of each app's own picture, to take even less attention from the title. It is a picture only (hidden from assistive tech, never takes clicks) and does not move.
// It is drawn in real pixels, from its own size, so the centre stays on the edge and the rings stay round at any width.
const STEP = 44
const SMALLEST_REACH = 360

export function RingsGraphic() {
  const ref = useRef<SVGSVGElement>(null)
  const id = useId()
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const svg = ref.current
    if (!svg) return
    const watcher = new ResizeObserver(([entry]) => setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) }))
    watcher.observe(svg)
    return () => watcher.disconnect()
  }, [])
  const { w, h } = size
  const reach = Math.max(w * 0.9, SMALLEST_REACH)
  const rings = w && h ? Array.from({ length: Math.ceil((reach - STEP / 2) / STEP) }, (_, i) => STEP / 2 + i * STEP) : []
  return (
    <svg ref={ref} className={styles.rings} aria-hidden="true" focusable="false">
      <defs>
        {/* One sweep of colour across the whole picture, shared by every ring. */}
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={w - reach} y1="0" x2={w} y2={h}>
          <stop offset="0%" className={styles.stopMint} />
          <stop offset="33%" className={styles.stopSky} />
          <stop offset="67%" className={styles.stopBlue} />
          <stop offset="100%" className={styles.stopViolet} />
        </linearGradient>
      </defs>
      {rings.map((r) => (
        <circle key={r} cx={w} cy={h / 2} r={r} fill="none" stroke={`url(#${id})`} strokeWidth="1.6" opacity={(Math.max(0, 1 - r / reach) * 0.22).toFixed(3)} />
      ))}
    </svg>
  )
}

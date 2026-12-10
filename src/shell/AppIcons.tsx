// The apps' marks in one colour, for the dark header (the full-colour icons are used in the launcher). Drawn from the same strokes as the icon set:
// Pulse is a heartbeat line and Harmonic three waves; they take the colour of the text around them. Signal Flow is five staggered bars in its brand colours.
import type { AppKey } from './apps'

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export function AppMark({ app, size = 28 }: { app: AppKey; size?: number }) {
  // Signal Flow's mark is in its brand colours (green, a white centre for the dark header, pink), so it is a picture rather than a one-colour drawing.
  if (app !== 'timbre' && app !== 'pulse') return <img src="/app-icons/signal-flow-mark.svg" alt="" width={size} height={size} />
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">
      {app === 'timbre' ? (
        <>
          <path {...line} d="M2.5 12c2-5 4-5 6 0s4 5 6 0 4-5 7 0" />
          <path {...line} d="M2.5 8c2-3 4-3 6 0s4 3 6 0 4-3 7 0" opacity="0.6" />
          <path {...line} d="M2.5 16c2-3 4-3 6 0s4 3 6 0 4-3 7 0" opacity="0.6" />
        </>
      ) : app === 'pulse' ? (
        <>
          <path {...line} d="M2.5 13h3.5l2-4" />
          <path {...line} d="M8 9l3.5 10 3-14" />
          <path {...line} d="M14.5 5l2 8h5" />
        </>
      ) : null}
    </svg>
  )
}

/** The launcher's nine dots (3 by 3), as in the prototype. */
export function LauncherDots({ size = 20 }: { size?: number }) {
  const at = [0, 8, 16]
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden focusable="false">
      {at.flatMap((y) => at.map((x) => <rect key={`${x}-${y}`} x={x} y={y} width={4} height={4} rx={1} fill="currentColor" />))}
    </svg>
  )
}

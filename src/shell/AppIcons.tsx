// The apps' marks for the dark header (the full-colour icons are used in the app switcher): five bars each, in the brand colours, green, a white centre and pink.
import { APPS, type AppKey } from './apps'

export function AppMark({ app, size = 28 }: { app: AppKey; size?: number }) {
  return <img src={APPS[app].mark} alt="" width={size} height={size} />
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

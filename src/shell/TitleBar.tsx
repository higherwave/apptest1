import type { HTMLAttributes, ReactNode } from 'react'
import { RingsGraphic } from './RingsGraphic'
import styles from './TitleBar.module.scss'

// The slim title bar under the app header for a project and for Settings: what you are in, with the rings picture (decorative, hidden from assistive tech) at its right. The
// rings never take clicks and fade out toward the left, so a long project name stays readable.
export function TitleBar({ children, ...rest }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={styles.bar} {...rest}>
      <div className={styles.ribbons} aria-hidden="true">
        <RingsGraphic />
      </div>
      <div className={styles.inner}>{children}</div>
    </div>
  )
}

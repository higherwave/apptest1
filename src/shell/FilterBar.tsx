import type { ReactNode } from 'react'
import styles from './FilterBar.module.scss'

/** One row above a list: the search first (it takes twice the room), then the filters. Items wrap onto more lines as the room runs out. */
export function FilterBar({ label = 'Search and filters', children }: { label?: string; children: ReactNode }) {
  return (
    <div className={styles.bar} role="group" aria-label={label}>
      {children}
    </div>
  )
}

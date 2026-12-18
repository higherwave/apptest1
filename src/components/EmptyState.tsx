import { Button } from '@carbon/react'
import styles from './EmptyState.module.scss'

// What shows where content would be when there is none: a heading, one sentence on why and what to do, and at most one action. Carbon has no empty state
// (IBM's product library does), so this is the design system's. `level` is the heading level under the page's own heading (default 2).
export function EmptyState({ title, message, action, onAction, level = 2 }: { title: string; message?: string; action?: string; onAction?: () => void; level?: 2 | 3 | 4 }) {
  const Heading = `h${level}` as 'h2' | 'h3' | 'h4'
  return (
    <div className={styles.empty}>
      <Heading className={styles.heading}>{title}</Heading>
      {message && <p className={styles.message}>{message}</p>}
      {action && <Button kind="primary" onClick={onAction}>{action}</Button>}
    </div>
  )
}

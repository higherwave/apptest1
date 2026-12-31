import { Button } from '@carbon/react'
import type { ReactNode } from 'react'
import styles from './EmptyState.module.scss'

// What shows where content would be when there is none. Carbon has no empty state (IBM's product library does), so this is the design system's, in two sizes:
// - EmptyState, for an empty page: a heading, one sentence on why and what to do, and at most one action. `level` is the heading level under the page's own
//   heading (default 2). `secondary` is for the rare page with a second way in that is offered nowhere else on it.
// - EmptyNote, for an empty part of a page (a list in a section, a search that matched nothing): one line, no heading, no button.
type Act = { label: string; onClick: () => void; disabled?: boolean; testId?: string }

export function EmptyState({ title, message, action, secondary, level = 2, testId }: { title: string; message?: string; action?: Act; secondary?: Act; level?: 2 | 3 | 4; testId?: string }) {
  const Heading = `h${level}` as 'h2' | 'h3' | 'h4'
  const button = (a: Act, kind: 'primary' | 'ghost') => (
    <Button kind={kind} size="md" disabled={a.disabled} data-testid={a.testId} onClick={a.onClick}>{a.label}</Button>
  )
  return (
    <div className={styles.empty} data-testid={testId}>
      <Heading className={styles.heading}>{title}</Heading>
      {message && <p className={styles.message}>{message}</p>}
      {(action || secondary) && (
        <div className={styles.actions}>
          {action && button(action, 'primary')}
          {secondary && button(secondary, 'ghost')}
        </div>
      )}
    </div>
  )
}

// `live` is for a line that appears as someone types or filters, so it is announced.
export function EmptyNote({ children, live, testId }: { children: ReactNode; live?: boolean; testId?: string }) {
  return <p className={styles.note} role={live ? 'status' : undefined} data-testid={testId}>{children}</p>
}

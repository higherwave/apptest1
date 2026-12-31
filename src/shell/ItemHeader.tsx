import { ChevronLeft } from '@carbon/icons-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import styles from './ItemHeader.module.scss'

/** The way back to the list an item came from, above its title. It stays put while the item loads. */
export function BackLink({ to, label, testId }: { to: string; label: string; testId?: string }) {
  return (
    <div>
      <Link to={to} className={styles.back} data-testid={testId}>
        <ChevronLeft size={20} aria-hidden />
        {label}
      </Link>
    </div>
  )
}

type ItemHeaderProps = {
  /** What kind of item this is, in small type above the title. */
  eyebrow?: ReactNode
  title: ReactNode
  summary?: ReactNode
  /** Facts about the item, at the left of the row under the title. */
  meta?: ReactNode
  /** Buttons for the item, at the right of that row. */
  actions?: ReactNode
  /** A line under the row, such as what a button just did. */
  children?: ReactNode
  testIds?: { eyebrow?: string; title?: string; summary?: string; meta?: string }
}

// The title of one item's own page (a case study, pattern, prototype or design): the third title piece beside PageHero and ProjectHeader.
export function ItemHeader({ eyebrow, title, summary, meta, actions, children, testIds }: ItemHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.text}>
        {eyebrow && <p className={styles.eyebrow} data-testid={testIds?.eyebrow}>{eyebrow}</p>}
        <h1 className={styles.title} data-testid={testIds?.title}>{title}</h1>
        {summary && <p className={styles.summary} data-testid={testIds?.summary}>{summary}</p>}
      </div>
      {(meta || actions) && (
        <div className={styles.bar}>
          <div className={styles.meta} data-testid={testIds?.meta}>{meta}</div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </div>
      )}
      {children}
    </header>
  )
}

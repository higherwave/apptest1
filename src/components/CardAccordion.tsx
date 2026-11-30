import { ChevronDown, ChevronUp } from '@carbon/icons-react'
import { Button } from '@carbon/react'
import { useId, useState, type ReactNode } from 'react'
import styles from './CardAccordion.module.scss'

// A settings section in its own card that opens and closes: the title and a one-line summary sit in a button (with the chevron) that shows or hides the body. Closed by default, so a page of
// several sections reads as a short list; the body is built only while it is open. It is a section with a heading, not a Carbon Accordion (that is not in the design system's list), and follows
// the same pattern as the accordion rows on Case studies and Design: the heading holds the button, and the button says whether it is expanded.
export function CardAccordion({ title, summary, ariaLabel, testId, defaultOpen = false, children }: { title: string; summary?: string; ariaLabel?: string; testId?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  const bodyId = useId()
  return (
    <section className={styles.card} aria-label={ariaLabel ?? title} data-testid={testId} data-open={open}>
      <h3 className={styles.heading}>
        <Button kind="ghost" size="md" className={styles.trigger} renderIcon={open ? ChevronUp : ChevronDown} aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
          <span className={styles.titles}>
            <span className={styles.title}>{title}</span>
            {summary && <span className={styles.summary}>{summary}</span>}
          </span>
        </Button>
      </h3>
      {open && (
        <div id={bodyId} className={styles.body}>
          {children}
        </div>
      )}
    </section>
  )
}

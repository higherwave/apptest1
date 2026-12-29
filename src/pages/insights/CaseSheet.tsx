import type { Sheet } from './caseEntries'
import styles from './CaseSheet.module.scss'

// The storyboard sheet of a case study: the title and how it turned out across the top, then a panel for each beat of the story.
export function CaseSheet({ sheet }: { sheet: Sheet }) {
  return (
    <div className={styles.sheet} data-testid="case-sheet">
      <p className={styles.kicker}>Case study{sheet.kicker ? ` · ${sheet.kicker}` : ''}</p>
      <p className={styles.title}>{sheet.title}</p>
      {sheet.outcome && <p className={styles.outcome}>{sheet.outcome}</p>}
      <div className={styles.board}>
        {sheet.panels.map((p) => (
          <section key={p.heading} className={styles.panel}>
            <h3 className={styles.heading}>{p.heading}</h3>
            {p.lines.map((l) => (
              <p key={l.text} className={styles.line}>
                {l.text}
                {l.sub && <span className={styles.sub}> · {l.sub}</span>}
              </p>
            ))}
            {(p.quotes ?? []).map((q) => (
              <blockquote key={q.text} className={styles.quote}>
                <p className={styles.quoteText}>“{q.text}”</p>
                <p className={styles.sub}>{q.by}</p>
              </blockquote>
            ))}
            {p.lines.length === 0 && !p.quotes?.length && <p className={styles.empty}>{p.empty}</p>}
          </section>
        ))}
      </div>
    </div>
  )
}

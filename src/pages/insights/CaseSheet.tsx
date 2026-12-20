import type { Sheet } from './caseEntries'
import styles from './CaseSheet.module.scss'

// The storyboard sheet of a case study: the title and how it turned out across the top, then a panel for each beat of the story. `compact` is the gallery's thumbnail (the
// first lines of each panel, cut short); otherwise the whole sheet, enlarged, as on a case study's page. Decorative in the gallery (the card's title names it).
export function CaseSheet({ sheet, compact = false }: { sheet: Sheet; compact?: boolean }) {
  return (
    <div className={styles.sheet} data-compact={compact || undefined} data-testid={compact ? undefined : 'case-sheet'}>
      <p className={styles.kicker}>Case study{sheet.kicker ? ` · ${sheet.kicker}` : ''}</p>
      <p className={styles.title}>{sheet.title}</p>
      {sheet.outcome && <p className={styles.outcome}>{sheet.outcome}</p>}
      <div className={styles.board}>
        {sheet.panels.map((p) => (
          <section key={p.heading} className={styles.panel}>
            <h3 className={styles.heading}>{p.heading}</h3>
            {(compact ? p.lines.slice(0, 2) : p.lines).map((l) => (
              <p key={l.text} className={styles.line}>
                {l.text}
                {!compact && l.sub && <span className={styles.sub}> · {l.sub}</span>}
              </p>
            ))}
            {(compact ? (p.quotes ?? []).slice(0, 1) : (p.quotes ?? [])).map((q) => (
              <blockquote key={q.text} className={styles.quote}>
                <p className={styles.quoteText}>“{q.text}”</p>
                {!compact && <p className={styles.sub}>{q.by}</p>}
              </blockquote>
            ))}
            {p.lines.length === 0 && !p.quotes?.length && <p className={styles.empty}>{p.empty}</p>}
          </section>
        ))}
      </div>
    </div>
  )
}

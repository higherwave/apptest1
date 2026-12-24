import type { MouseEvent, ReactNode } from 'react'
import styles from './PageHero.module.scss'
import { RingsGraphic } from './RingsGraphic'

// The title area at the top of a main screen, reaching to the edges of the content area. Whatever is passed as children (a button, a switcher) sits at its right.
// `tabs` puts a row of links along the bottom of the region, for the sections of one area (Harmonic's Design system: Latest version ... Source); `onTab` goes to one.
// variant "wave" is the newer look (Platform Insights, Projects, Resonance and others): a white region with a hairline below and the shared rings picture (RingsGraphic.tsx) behind it. `flush` is for a title region that sits outside the page's padded area (under the app header, as on Settings): it carries its own side padding and does not reach back out through the page's. The default is the slate blue wash.
export type HeroTab = { label: string; to: string; active: boolean; testId?: string }

export function PageHero({ title, subtitle, description, glow = 'right', variant, flush = false, tabs, tabsLabel, onTab, children }: { title: string; subtitle?: string; description: string; glow?: 'left' | 'right'; variant?: 'wave'; flush?: boolean; tabs?: HeroTab[]; tabsLabel?: string; onTab?: (to: string) => void; children?: ReactNode }) {
  const go = (to: string) => (e: MouseEvent) => {
    if (!onTab || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    onTab(to)
  }
  return (
    <header className={styles.hero} data-glow={glow} data-variant={variant} data-flush={flush} data-tabs={!!tabs?.length}>
      {variant === 'wave' && (
        <div className={styles.art} aria-hidden="true">
          <RingsGraphic />
        </div>
      )}
      <div className={styles.inner}>
        <div>
          <h1 className={styles.title}>{title}</h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
          <p className={styles.description}>{description}</p>
        </div>
        {children}
      </div>
      {!!tabs?.length && (
        <nav className={styles.tabRow} aria-label={tabsLabel ?? title}>
          <div className={styles.tabs}>
            {tabs.map((t) => (
              <a key={t.to} href={t.to} className={styles.tab} data-label={t.label} data-testid={t.testId} aria-current={t.active ? 'page' : undefined} onClick={go(t.to)}>
                {t.label}
              </a>
            ))}
          </div>
        </nav>
      )}
    </header>
  )
}

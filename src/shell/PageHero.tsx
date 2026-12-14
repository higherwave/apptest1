import type { MouseEvent, ReactNode } from 'react'
import styles from './PageHero.module.scss'
import { PulseGraphic } from './PulseGraphic'
import { WaveGraphic } from './WaveGraphic'
import { HarmonicGraphic } from './HarmonicGraphic'
import { ResonanceGraphic } from './ResonanceGraphic'

// The title area at the top of a main screen, reaching to the edges of the content area. Whatever is passed as children (a button, a switcher) sits at its right.
// `tabs` puts a row of links along the bottom of the region, for the sections of one area (Harmonic's Design system: Latest version ... Version history); `onTab` goes to one.
// variant "wave" is the newer look (Platform Insights, Projects, Resonance): a white region with a hairline below and a row of signal bars behind its right side. `graphic` picks the picture: the signal bars (default), Pulse's heartbeat line, Harmonic's staggered bars or Resonance's ripple (each after its mark). `flush` is for a title region that sits outside the page's padded area (under the app header, as on Settings): it carries its own side padding and does not reach back out through the page's. The default is the slate blue wash.
export type HeroTab = { label: string; to: string; active: boolean; testId?: string }

export function PageHero({ title, description, glow = 'right', variant, graphic = 'wave', flush = false, tabs, tabsLabel, onTab, children }: { title: string; description: string; glow?: 'left' | 'right'; variant?: 'wave'; graphic?: 'wave' | 'pulse' | 'harmonic' | 'resonance'; flush?: boolean; tabs?: HeroTab[]; tabsLabel?: string; onTab?: (to: string) => void; children?: ReactNode }) {
  const go = (to: string) => (e: MouseEvent) => {
    if (!onTab || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    onTab(to)
  }
  return (
    <header className={styles.hero} data-glow={glow} data-variant={variant} data-flush={flush} data-tabs={!!tabs?.length}>
      {variant === 'wave' && (
        <div className={styles.art} data-graphic={graphic} aria-hidden="true">
          {graphic === 'pulse' ? <PulseGraphic /> : graphic === 'harmonic' ? <HarmonicGraphic /> : graphic === 'resonance' ? <ResonanceGraphic /> : <WaveGraphic />}
        </div>
      )}
      <div className={styles.inner}>
        <div>
          <h1 className={styles.title}>{title}</h1>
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

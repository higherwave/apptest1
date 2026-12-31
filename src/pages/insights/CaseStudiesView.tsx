import { useState } from 'react'
import { ClickableTile, InlineNotification, Search, Tag } from '@carbon/react'
import { useNavigate } from 'react-router-dom'
import type { CaseBrief, CaseStudy } from '../../api/client'
import { PageHero } from '../../shell/PageHero'
import timbre from '../timbre/Timbre.module.scss'
import { caseHref, entriesOf } from './caseEntries'
import styles from './CaseStudiesView.module.scss'
import { EmptyNote, EmptyState } from '../../components/EmptyState'
import { LoadingSkeleton } from '../../components/Skeletons'

export type CaseStudiesViewProps = {
  state: 'loading' | 'error' | 'empty' | 'ready'
  cases: CaseStudy[]
  briefs: CaseBrief[]
  errorText?: string
}

// Each card's cover takes the next colour, by its place among all the cases, so a search does not recolour the cards left.
const TINTS = ['sky', 'mint', 'lavender', 'cream', 'rose', 'blue']

// Case studies, laid out like Harmonic's prototype gallery (2026-12-20, `timbre/GalleryPage.tsx`, sharing its styles): a card for each case, its title on a tinted cover, then its
// kind and how it turned out. A card opens the case's own page (large sheet, summary, PDF download). A case is a project's brief (once something it shipped worked) or one written by hand.
export function CaseStudiesView({ state, cases, briefs, errorText }: CaseStudiesViewProps) {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const all = entriesOf(briefs, cases)
  const shown = all.filter((e) => !text.trim() || `${e.sheet.title} ${e.sheet.outcome ?? ''} ${e.sheet.kicker}`.toLowerCase().includes(text.trim().toLowerCase()))
  return (
    <div className={timbre.page}>
      <PageHero title="Case studies" description="What the team changed because of what it learned, for each project where something it shipped worked. Open one for the whole story, and download it as a PDF." glow="left" variant="wave" />
      {errorText && <InlineNotification kind="error" lowContrast hideCloseButton title="Something went wrong" subtitle={errorText} />}
      {state === 'loading' && <LoadingSkeleton label="Loading case studies" shape="cards" rows={4} />}
      {state === 'empty' && <EmptyState testId="cases-empty" title="No case studies yet" message="A project appears here once something it shipped has worked: the latest reading of one of its launch’s measures says Worked, and none says it needs attention." />}
      {state === 'ready' && (
        <>
          <div className={timbre.filters}>
            <Search id="case-q" labelText="Search case studies" placeholder="Search titles and outcomes" size="md" value={text} onChange={(e) => setText(e.target.value)} onClear={() => setText('')} data-testid="case-q" />
          </div>
          {shown.length === 0 && <EmptyNote live>No case study matches that search.</EmptyNote>}
          <div className={timbre.cards} data-testid="case-cards">
            {shown.map((e) => (
              <ClickableTile key={e.key} href={caseHref(e)} className={timbre.galleryTile} data-testid={`case-card-${e.key}`} onClick={(ev) => { ev.preventDefault(); navigate(caseHref(e)) }}>
                <div className={`${timbre.thumb} ${styles.cover}`} data-tint={TINTS[all.indexOf(e) % TINTS.length]}>
                  <h3 className={styles.title}>{e.sheet.title}</h3>
                </div>
                <div className={timbre.card}>
                  <div className={timbre.cardFlags}>
                    <Tag type={e.kind === 'p' ? 'green' : 'blue'} size="sm">{e.kind === 'p' ? 'From a project' : 'Written up'}</Tag>
                  </div>
                  <p className={styles.result}>{e.result}</p>
                </div>
              </ClickableTile>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

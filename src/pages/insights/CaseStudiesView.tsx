import { useState } from 'react'
import { ClickableTile, InlineNotification, Loading, Search, Tag } from '@carbon/react'
import { useNavigate } from 'react-router-dom'
import type { CaseBrief, CaseStudy } from '../../api/client'
import { PageHero } from '../../shell/PageHero'
import timbre from '../timbre/Timbre.module.scss'
import { caseHref, entriesOf } from './caseEntries'
import styles from './CaseStudiesView.module.scss'

export type CaseStudiesViewProps = {
  state: 'loading' | 'error' | 'empty' | 'ready'
  cases: CaseStudy[]
  briefs: CaseBrief[]
  errorText?: string
}

// Case studies, laid out like Harmonic's prototype gallery (2026-12-20, `timbre/GalleryPage.tsx`, sharing its styles): a card for each case, a cover saying how it turned out on top, then its
// kind, title and one line of facts. A card opens the case's own page (large sheet, summary, PDF download). A case is a project's brief (once something it shipped worked) or one written by hand.
export function CaseStudiesView({ state, cases, briefs, errorText }: CaseStudiesViewProps) {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const all = entriesOf(briefs, cases)
  const shown = all.filter((e) => !text.trim() || `${e.sheet.title} ${e.sheet.outcome ?? ''} ${e.sheet.kicker}`.toLowerCase().includes(text.trim().toLowerCase()))
  return (
    <div className={timbre.page}>
      <PageHero title="Case studies" description="What the team changed because of what it learned, for each project where something it shipped worked. Open one for the whole story, and download it as a PDF." glow="left" variant="wave" />
      {errorText && <InlineNotification kind="error" lowContrast hideCloseButton title="Something went wrong" subtitle={errorText} />}
      {state === 'loading' && <Loading small withOverlay={false} description="Loading case studies" />}
      {state === 'empty' && <p className={timbre.empty} data-testid="cases-empty">No case studies yet. A project appears here once something it shipped has worked: the latest reading of one of its launch’s measures says Worked, and none says it needs attention.</p>}
      {state === 'ready' && (
        <>
          <div className={timbre.filters}>
            <Search id="case-q" labelText="Search case studies" placeholder="Search titles and outcomes" size="md" value={text} onChange={(e) => setText(e.target.value)} onClear={() => setText('')} data-testid="case-q" />
          </div>
          {shown.length === 0 && <p className={timbre.empty}>No case study matches that search.</p>}
          <div className={timbre.cards} data-testid="case-cards">
            {shown.map((e) => (
              <ClickableTile key={e.key} href={caseHref(e)} className={timbre.galleryTile} data-testid={`case-card-${e.key}`} onClick={(ev) => { ev.preventDefault(); navigate(caseHref(e)) }}>
                <div className={timbre.thumb}>
                  <div className={styles.cover}>
                    {e.cover.figure && <p className={styles.figure}>{e.cover.figure}</p>}
                    <p className={e.cover.figure ? styles.figureLine : styles.words}>{e.cover.line}</p>
                    {e.cover.measures.length > 0 && <p className={styles.measures}>{e.cover.measures.slice(0, 3).join(' · ')}</p>}
                  </div>
                </div>
                <div className={timbre.card}>
                  <div className={timbre.cardFlags}>
                    <Tag type={e.kind === 'p' ? 'green' : 'blue'} size="sm">{e.kind === 'p' ? 'From a project' : 'Written up'}</Tag>
                  </div>
                  <h3 className={timbre.cardTitle}>{e.sheet.title}</h3>
                  {e.sheet.kicker && <p className={timbre.cardMeta}>{e.sheet.kicker}</p>}
                </div>
              </ClickableTile>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

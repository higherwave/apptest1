import { useState } from 'react'
import { ClickableTile, InlineNotification, Search, Tag } from '@carbon/react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { STARTER_PATTERNS, slotsUsed } from '@higherwave/design-rules'
import { friendlyMessage } from '../../api/client'
import { useMe, useTimbreDesignSystem } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { DesignSystemHeader } from './DesignSystemHeader'
import { PatternThumb } from './PatternThumb'
import { slotName } from './slotData'
import { TimbreNotFound, TimbreOff } from './TimbreNotFound'
import styles from './Timbre.module.scss'
import { EmptyNote } from '../../components/EmptyState'

// Page-level patterns (2026-12-17, laid out like Prototypes): a card with a picture for each pattern; choosing one opens its own page. The search covers
// names, what a pattern is for and the components it uses. An address from before the cards (?pattern=) goes to that pattern's page.
export function PatternsPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const system = useTimbreDesignSystem(!!access)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [q, setQ] = useState('')
  if (!me.data) return null
  if (!access) return me.data.role === 'owner' && me.data.via !== 'anonymous' ? <TimbreOff /> : <TimbreNotFound />
  const old = params.get('pattern')
  if (old) return <Navigate to={`/timbre/patterns/${old}${params.get('system') ? `?system=${params.get('system')}` : ''}`} replace />
  const words = q.trim().toLowerCase()
  const shown = STARTER_PATTERNS.filter((p) => !words || [p.title, p.job, ...slotsUsed(p).map(slotName)].join(' ').toLowerCase().includes(words))
  return (
    <div className={styles.page}>
      <DesignSystemHeader />
      <p className={styles.intro}>Whole pages your products are built from. Open one to see it drawn in full, when to use it and the components it uses.</p>
      <Search id="pattern-q" labelText="Search page patterns" placeholder="Search names, uses and components" size="md" value={q} onChange={(e) => setQ(e.target.value)} data-testid="pattern-q" />
      {system.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(system.error)} />}
      {!system.data && !system.isError && <SkeletonRegion label="Loading page patterns"><SkeletonList cards={2} rows={0} /></SkeletonRegion>}
      {system.data && shown.length === 0 && <EmptyNote live testId="pattern-empty">No page pattern matches.</EmptyNote>}
      {system.data && shown.length > 0 && (
        <div className={styles.cards} data-testid="pattern-cards">
          {shown.map((p) => (
            <ClickableTile key={p.id} href={`/timbre/patterns/${p.id}`} className={styles.galleryTile} data-testid={`timbre-pattern-${p.id}`} onClick={(e) => { e.preventDefault(); navigate(`/timbre/patterns/${p.id}`) }}>
              <PatternThumb pattern={p} values={system.data!.values} />
              <div className={styles.card}>
                <div className={styles.cardFlags}><Tag type="outline" size="sm">{slotsUsed(p).length} components</Tag></div>
                <h3 className={styles.cardTitle}>{p.title}</h3>
                <p className={styles.cardMeta}>{p.job}.</p>
              </div>
            </ClickableTile>
          ))}
        </div>
      )}
    </div>
  )
}

import { useState } from 'react'
import { Button, ClickableTile, InlineNotification, Search, Select, SelectItem, Tag } from '@carbon/react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { friendlyMessage, type TimbreFilter } from '../../api/client'
import { useMe, useTimbrePrototypes } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { CheckMissing } from './CheckMissing'
import { GalleryHeader } from './DesignSystemHeader'
import { PrototypeForm } from './PrototypeForm'
import { PrototypeThumb as Thumb } from './PrototypeThumb'
import { scoreTag } from './scoreTag'
import { STATUS_LABEL } from './statusLabels'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './Timbre.module.scss'
import { EmptyNote, EmptyState } from '../../components/EmptyState'
import { FilterBar } from '../../shell/FilterBar'

const KEYS = ['status', 'owner', 'product', 'pattern', 'tag', 'q'] as const


// The gallery (the Prototype gallery menu item since 2026-12-24, before that the Prototypes tab of Patterns and prototypes): the company's pattern library. Every prototype is a card (since 2026-12-10 with a thumbnail of its page on top, then its status and score, title and facts); a card opens its page with the pattern and how it is used, and from there the prototype opens in a new tab. The filters live in the address,
// so a filtered view can be shared or reloaded.
export function GalleryPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  // The search box keeps its own text: the address updates a beat after each key, and a box driven only by the address drops letters typed in between.
  const [text, setText] = useState(params.get('q') ?? '')
  const filter: TimbreFilter = Object.fromEntries(KEYS.map((k) => [k, params.get(k) ?? undefined]))
  const list = useTimbrePrototypes(filter, !!access)
  const set = (k: (typeof KEYS)[number], v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const canEdit = access === 'owner' || access === 'edit'
  const data = list.data
  const facets = data?.facets
  const filtered = KEYS.some((k) => params.get(k))
  const choose = (id: string, label: string, k: (typeof KEYS)[number], options: { value: string; text: string }[]) => (
    <Select id={id} labelText={label} size="md" value={params.get(k) ?? ''} onChange={(e) => set(k, e.target.value)} data-testid={id}>
      <SelectItem value="" text="All" />
      {options.map((o) => <SelectItem key={o.value} value={o.value} text={o.text} />)}
    </Select>
  )
  return (
    <div className={styles.page}>
      <GalleryHeader />
      <div className={styles.filterBar}>
        <div className={styles.tagRow}>{facets?.tags.map((t) => <Tag key={t} type={params.get('tag') === t ? 'blue' : 'outline'} size="md" onClick={() => set('tag', params.get('tag') === t ? '' : t)} data-testid={`gallery-tag-${t}`}>{t}</Tag>)}</div>
        {canEdit && <Button kind="primary" size="md" data-testid="gallery-add" onClick={() => setAdding(true)}>Add a prototype</Button>}
      </div>
      <FilterBar>
        <Search id="gallery-q" labelText="Search the gallery" placeholder="Search titles, patterns and notes" size="md" value={text} onChange={(e) => { setText(e.target.value); set('q', e.target.value) }} data-testid="gallery-q" />
        {choose('gallery-status', 'Status', 'status', (facets?.statuses ?? []).map((s) => ({ value: s, text: STATUS_LABEL[s] ?? s })))}
        {choose('gallery-owner', 'Owner', 'owner', (facets?.owners ?? []).map((o) => ({ value: o.id, text: o.name })))}
        {choose('gallery-product', 'Product', 'product', (facets?.products ?? []).map((p) => ({ value: p, text: p })))}
        {choose('gallery-pattern', 'Pattern', 'pattern', (facets?.patterns ?? []).map((p) => ({ value: p, text: p })))}
      </FilterBar>
      {canEdit && data && <CheckMissing prototypes={data.prototypes} />}
      {list.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(list.error)} />}
      {!data && !list.isError && <SkeletonRegion label="Loading the gallery"><SkeletonList cards={3} rows={0} /></SkeletonRegion>}
      {data && data.prototypes.length === 0 && (
        filtered
            ? <EmptyNote live testId="gallery-empty">Nothing in the gallery matches these filters.</EmptyNote>
            : <EmptyState testId="gallery-empty" title="The gallery is empty" message={canEdit ? 'Add a prototype by its link to start the pattern library.' : undefined} />
      )}
      {data && data.prototypes.length > 0 && (
        <div className={styles.cards} data-testid="gallery-cards">
          {data.prototypes.map((p) => (
            <ClickableTile key={p.id} href={`/timbre/gallery/${p.id}`} className={styles.galleryTile} data-testid={`gallery-card-${p.id}`} onClick={(e) => { e.preventDefault(); navigate(`/timbre/gallery/${p.id}`) }}>
              <Thumb p={p} />
              <div className={styles.card}>
                <div className={styles.cardFlags}>
                  <Tag type={p.status === 'built' ? 'green' : p.status === 'chosen' ? 'blue' : p.status === 'retired' ? 'gray' : 'outline'} size="sm">{STATUS_LABEL[p.status]}</Tag>
                  {p.check ? <Tag type={scoreTag(p.check.score)} size="sm" data-testid={`gallery-score-${p.id}`}>Score {p.check.score}</Tag> : <span className={styles.cardMeta}>Not checked yet</span>}
                </div>
                <h3 className={styles.cardTitle}>{p.title}</h3>
                {p.pattern && <p className={styles.cardMeta}>Pattern: {p.pattern}</p>}
                <p className={styles.cardMeta}>{[p.product, p.ownerName].filter(Boolean).join(' · ')}</p>
              </div>
            </ClickableTile>
          ))}
        </div>
      )}
      {adding && <PrototypeForm open onClose={() => setAdding(false)} onSaved={(p) => navigate(`/timbre/gallery/${p.id}`)} />}
    </div>
  )
}

import { useEffect, useMemo, useRef } from 'react'
import { Button, ContentSwitcher, Switch, Tag } from '@carbon/react'
import type { TimbreItem } from '../../api/client'
import { COMPONENT_TOKENS, COMPONENT_VARIANTS, componentDocument, hasComponentPreview } from './componentPreview'
import styles from './Timbre.module.scss'

// The first components, in the order they were built; the rest follow in the catalog's order.
const FIRST = ['table', 'title-region', 'card', 'banner', 'highlight-panel']
const rank = (id: string) => (FIRST.includes(id) ? FIRST.indexOf(id) : FIRST.length)

// The Components view of the design system: review only. A menu of components on the left; for the chosen one, what it is and what is held in place above a wide, interactive preview
// drawn with the draft's values (including edits not saved yet), so a change to a token shows its effect on the component at once.
export function ComponentsPanel({ items, values, selected, variant, onSelect, onVariant }: { items: TimbreItem[]; values: Record<string, string>; selected: string | null; variant: string | null; onSelect: (id: string) => void; onVariant: (id: string) => void }) {
  const ordered = useMemo(() => [...items].sort((a, b) => rank(a.id) - rank(b.id)), [items])
  const current = ordered.find((i) => i.id === selected) ?? ordered[0]
  const frame = useRef<HTMLIFrameElement>(null)
  const drawn = !!current && hasComponentPreview(current.id)
  const variants = current ? COMPONENT_VARIANTS[current.id] : undefined
  const activeVariant = variants?.find((v) => v.id === variant) ?? variants?.[0]
  const doc = useMemo(() => (current && drawn ? componentDocument(current.id, values, activeVariant?.id) : ''), [current, drawn, values, activeVariant])

  // The frame reports its own height, so it is as tall as the component and nothing scrolls inside it.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data || e.data.timbre !== 'height') return
      const h = Number(e.data.h)
      if (Number.isFinite(h) && h > 0 && frame.current) frame.current.style.blockSize = `${Math.ceil(h) + 2}px`
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  if (!current) return null
  const reads = COMPONENT_TOKENS[current.id] ?? []
  return (
    <div className={styles.components} data-testid="timbre-components">
      <nav className={styles.componentMenu} aria-label="Components">
        {ordered.map((i) => (
          <Button key={i.id} kind="ghost" size="md" className={styles.componentLink} data-current={i.id === current.id} aria-current={i.id === current.id ? 'true' : undefined} data-testid={`timbre-component-${i.id}`} onClick={() => onSelect(i.id)}>
            {i.name}
          </Button>
        ))}
      </nav>
      <section className={styles.componentMain} aria-label={current.name}>
        <div className={styles.spec}>
          <div className={styles.itemHead}>
            <h3 className={styles.groupTitle}>{current.name}</h3>
            <Tag type="gray" size="sm">Locked</Tag>
          </div>
          <p className={styles.itemText}>{current.description}</p>
          <p className={styles.itemText}><strong>Held in place:</strong> {current.locks}</p>
          {reads.length > 0 && <p className={styles.itemText}><strong>Reads these tokens:</strong> {reads.join(', ')}. Change them on the other tabs and this preview follows.</p>}
        </div>
        {variants && activeVariant && (
          <div className={styles.variants}>
            <ContentSwitcher key={`${current.id}:${activeVariant.id}`} size="md" selectedIndex={variants.indexOf(activeVariant)} onChange={(e) => onVariant(variants[e.index ?? 0].id)} aria-label={`${current.name} variants`}>
              {variants.map((v) => <Switch key={v.id} name={v.id} text={v.label} data-testid={`timbre-variant-${v.id}`} />)}
            </ContentSwitcher>
            <p className={styles.itemText}>{activeVariant.note}</p>
          </div>
        )}
        {drawn ? (
          <iframe ref={frame} key={`${current.id}:${activeVariant?.id ?? ''}`} className={styles.componentPreview} title={`Preview of the ${current.name} component`} srcDoc={doc} sandbox="allow-scripts" scrolling="no" data-testid="timbre-component-preview" />
        ) : (
          <p className={styles.empty}>The {current.name.toLowerCase()} preview is not drawn yet. Its description and what is held in place are above.</p>
        )}
      </section>
    </div>
  )
}

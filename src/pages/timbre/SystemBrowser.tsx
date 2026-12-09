import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, ContentSwitcher, Select, SelectItem, Switch, Tag, TextInput } from '@carbon/react'
import { ChevronDown, ChevronRight } from '@carbon/icons-react'
import type { TimbreContrast, TimbreItem } from '../../api/client'
import { COMPONENT_GUIDE, TIER_POLICY, contrastRatio } from './componentGuide'
import { COMPONENT_STATES, COMPONENT_TOKENS, COMPONENT_VARIANTS, componentDocument, hasComponentPreview } from './componentPreview'
import { LivePreview } from './LivePreview'
import styles from './SystemBrowser.module.scss'

// The design system as a browser (Harmonic components design, 2026-12-08): the catalog on the left in collapsible sections, the chosen token or component in the middle, and how it
// is used on the right. The right panel moves under the middle one when the space is narrow. Edits to tokens are kept by the page until Save, across every item, as before.

export const SECTIONS = ['Color', 'Type', 'Shape', 'Layout', 'Components'] as const
const TIER: Record<TimbreItem['tier'], { label: string; type: 'blue' | 'cool-gray' | 'gray' }> = {
  free: { label: 'Free', type: 'blue' },
  bounded: { label: 'Bounded', type: 'cool-gray' },
  locked: { label: 'Locked', type: 'gray' },
}
// The first components, in the order they were built; the rest follow in the catalog's order.
const FIRST = ['table', 'title-region', 'card', 'banner', 'highlight-panel']
const rank = (i: TimbreItem) => (i.kind === 'component' ? (FIRST.includes(i.id) ? FIRST.indexOf(i.id) : FIRST.length) : 0)

function Swatch({ value }: { value: string }) {
  return (
    <svg className={styles.swatch} viewBox="0 0 24 24" aria-hidden focusable="false">
      <rect x="0.5" y="0.5" width="23" height="23" rx="4" fill={value} stroke="currentColor" strokeOpacity="0.35" />
    </svg>
  )
}

export type BrowserProps = {
  items: TimbreItem[]
  /** The values the previews draw: saved values with every edit that has no refusal on it. */
  values: Record<string, string>
  contrast: TimbreContrast[]
  canEdit: boolean
  busy: boolean
  edits: Record<string, string>
  errors: Record<string, string>
  selected: string
  variant: string | null
  state: string | null
  onSelect: (id: string) => void
  onVariant: (id: string) => void
  onState: (id: string) => void
  onChange: (id: string, value: string) => void
  onReset: (id: string) => void
}

export function SystemBrowser(p: BrowserProps) {
  const groups = useMemo(() => SECTIONS.map((s) => ({ section: s, items: p.items.filter((i) => i.category === s).sort((a, b) => rank(a) - rank(b)) })).filter((g) => g.items.length), [p.items])
  const current = p.items.find((i) => i.id === p.selected) ?? groups.at(-1)?.items[0]
  // A section is open when a person opens it, and the chosen item's section is always open.
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const isOpen = (s: string) => open[s] ?? s === current?.category
  if (!current) return null
  const byId = new Map(p.items.map((i) => [i.id, i]))

  return (
    <div className={styles.frame}>
      <div className={styles.browser} data-testid="timbre-browser">
        <nav className={styles.nav} aria-label="Design system">
          {groups.map((g) => (
            <div key={g.section} className={styles.section}>
              <Button kind="ghost" size="md" className={styles.sectionToggle} aria-expanded={isOpen(g.section)} data-testid={`timbre-section-${g.section.toLowerCase()}`} onClick={() => setOpen((o) => ({ ...o, [g.section]: !isOpen(g.section) }))}>
                {isOpen(g.section) ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                <span className={styles.sectionName}>{g.section}</span>
                <span className={styles.count}>{g.items.length}</span>
              </Button>
              {isOpen(g.section) && (
                <ul className={styles.navItems}>
                  {g.items.map((i) => {
                    const on = i.id === current.id
                    const edited = p.edits[i.id] !== undefined
                    return (
                      <li key={i.id}>
                        <Button kind="ghost" size="sm" className={styles.navItem} data-current={on} aria-current={on ? 'true' : undefined} data-testid={i.kind === 'component' ? `timbre-component-${i.id}` : `timbre-token-${i.id}`} onClick={() => p.onSelect(i.id)}>
                          {i.type === 'color' && <Swatch value={p.values[i.id] ?? i.value ?? ''} />}
                          <span>{i.name}</span>
                          {p.errors[i.id] ? <span className={styles.flag} data-kind="error">Needs a fix</span> : edited ? <span className={styles.flag}>Not saved</span> : null}
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          ))}
        </nav>
        <section className={styles.main} aria-labelledby="timbre-item-title">
          <header className={styles.head}>
            <p className={styles.eyebrow}>{current.category}</p>
            <div className={styles.titleRow}>
              <h2 id="timbre-item-title" className={styles.title}>{current.name}</h2>
              <Tag type={TIER[current.tier].type} size="md">{TIER[current.tier].label}</Tag>
              {current.overridden && <Tag type="outline" size="md">Changed</Tag>}
            </div>
            <p className={styles.description}>{current.description}</p>
          </header>
          {current.kind === 'token' ? <TokenMain {...p} item={current} /> : <ComponentMain {...p} item={current} />}
        </section>
        <aside className={styles.rail} aria-labelledby="timbre-usage-title" data-testid="timbre-usage">
          <h2 id="timbre-usage-title" className={styles.railTitle}>How it’s used</h2>
          {current.kind === 'token' ? <TokenUsage item={current} items={p.items} onSelect={p.onSelect} /> : <ComponentUsage item={current} values={p.values} byId={byId} onSelect={p.onSelect} />}
        </aside>
      </div>
    </div>
  )
}

// A token: its value (a box to change it, for those who may), then the draft drawn on sample components.
function TokenMain({ item, canEdit, busy, edits, errors, values, contrast, onChange, onReset }: BrowserProps & { item: TimbreItem }) {
  const editable = canEdit && item.tier !== 'locked'
  const draft = edits[item.id] ?? item.value ?? ''
  const error = errors[item.id] ?? null
  const range = item.min !== undefined && item.max !== undefined ? `Allowed from ${item.min}${item.unit ?? ''} to ${item.max}${item.unit ?? ''}.` : null
  const failing = contrast.filter((c) => !c.pass)
  return (
    <>
      <div className={styles.valueCard} data-testid={`timbre-item-${item.id}`}>
        {editable ? (
          <div className={styles.valueRow}>
            {item.type === 'color' && !error && <Swatch value={draft.trim() || (item.value ?? '')} />}
            {item.type === 'enum' ? (
              <Select id={`timbre-${item.id}`} labelText="Value" size="lg" invalid={!!error} invalidText={error ?? ''} value={draft} onChange={(e) => onChange(item.id, e.target.value)} className={styles.field}>
                {item.options?.map((o) => <SelectItem key={o} value={o} text={o} />)}
              </Select>
            ) : (
              <TextInput id={`timbre-${item.id}`} labelText="Value" size="lg" invalid={!!error} invalidText={error ?? ''} data-error-for={item.id} value={draft} onChange={(e) => onChange(item.id, e.target.value)} className={styles.field} />
            )}
            {edits[item.id] === undefined && item.overridden && (
              <Button size="md" kind="ghost" disabled={busy} data-testid={`timbre-reset-${item.id}`} onClick={() => onReset(item.id)}>Back to core ({item.default})</Button>
            )}
          </div>
        ) : (
          <>
            <p className={styles.label}>Value</p>
            <div className={styles.valueRow}>{item.type === 'color' && item.value && <Swatch value={item.value} />}<span className={styles.code}>{item.value}</span></div>
          </>
        )}
        {range && <p className={styles.hint}>{range}</p>}
        {item.overridden && item.releasedValue !== item.value && <p className={styles.hint}>Released: {item.releasedValue ?? `the core value, ${item.default}`}</p>}
      </div>
      <div className={styles.block}>
        <h3 className={styles.blockTitle}>Live preview</h3>
        <LivePreview values={values} />
      </div>
      {failing.length > 0 && (
        <div className={styles.block}>
          <h3 className={styles.blockTitle}>Not readable together</h3>
          <ul className={styles.contrast} data-testid="timbre-contrast">
            {failing.map((c) => (
              <li key={`${c.text}-${c.on}`}><Tag type="red" size="sm">Fails</Tag><span>{c.label}: {c.ratio} to 1 (needs {c.needs})</span></li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

// A component: review only. Its variants and states above a wide, interactive preview drawn with the draft's values, including edits not saved yet.
function ComponentMain({ item, values, variant, state, onVariant, onState }: BrowserProps & { item: TimbreItem }) {
  const variants = COMPONENT_VARIANTS[item.id]
  const active = variants?.find((v) => v.id === variant) ?? variants?.[0]
  const states = COMPONENT_STATES[item.id]
  const activeState = states?.find((s) => s.id === state) ?? states?.[0]
  const drawn = hasComponentPreview(item.id)
  const doc = useMemo(() => (drawn ? componentDocument(item.id, values, active?.id, activeState?.id) : ''), [item.id, drawn, values, active, activeState])
  const frame = useRef<HTMLIFrameElement>(null)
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
  return (
    <>
      {variants && active && variants.length > 1 && (
        <div className={styles.block}>
          <ContentSwitcher key={`${item.id}:${active.id}`} size="lg" selectedIndex={variants.indexOf(active)} onChange={(e) => onVariant(variants[e.index ?? 0].id)} aria-label={`${item.name} variants`}>
            {variants.map((v) => <Switch key={v.id} name={v.id} text={v.label} data-testid={`timbre-variant-${v.id}`} />)}
          </ContentSwitcher>
          <p className={styles.note}>{active.note}</p>
        </div>
      )}
      <div className={styles.stage}>
        {states && activeState && (
          <div className={styles.states} role="group" aria-label={`${item.name} states`}>
            {states.map((s) => (
              <Button key={s.id} kind={s.id === activeState.id ? 'primary' : 'tertiary'} size="sm" aria-pressed={s.id === activeState.id} data-testid={`timbre-state-${s.id}`} onClick={() => onState(s.id)}>{s.label}</Button>
            ))}
          </div>
        )}
        {drawn ? (
          <iframe ref={frame} key={`${item.id}:${active?.id ?? ''}:${activeState?.id ?? ''}`} className={styles.componentPreview} title={`Preview of the ${item.name} component`} srcDoc={doc} sandbox="allow-scripts" scrolling="no" data-testid="timbre-component-preview" />
        ) : (
          <p className={styles.note}>The {item.name.toLowerCase()} preview is not drawn yet.</p>
        )}
      </div>
    </>
  )
}

function TokenUsage({ item, items, onSelect }: { item: TimbreItem; items: TimbreItem[]; onSelect: (id: string) => void }) {
  const readBy = items.filter((c) => c.kind === 'component' && (COMPONENT_TOKENS[c.id] ?? []).includes(item.id))
  return (
    <div className={styles.railBody}>
      <div className={styles.fact}>
        <h3 className={styles.factTitle}>CSS variable</h3>
        <p className={styles.codeBlock}>var(--{item.id})</p>
      </div>
      <div className={styles.fact}>
        <div className={styles.titleRow}><h3 className={styles.factTitle}>Policy</h3><Tag type={TIER[item.tier].type} size="sm">{TIER[item.tier].label}</Tag></div>
        <p className={styles.factText}>{TIER_POLICY[item.tier]}</p>
      </div>
      <div className={styles.fact}>
        <h3 className={styles.factTitle}>Read by {readBy.length} {readBy.length === 1 ? 'component' : 'components'}</h3>
        {readBy.length > 0 ? (
          <ul className={styles.links}>
            {readBy.map((c) => <li key={c.id}><Button kind="ghost" size="sm" className={styles.linkRow} data-testid={`timbre-readby-${c.id}`} onClick={() => onSelect(c.id)}><span>{c.name}</span><span aria-hidden>→</span></Button></li>)}
          </ul>
        ) : (
          <p className={styles.factText}>No component preview reads it yet; it is used by the sample page.</p>
        )}
      </div>
    </div>
  )
}

function ComponentUsage({ item, values, byId, onSelect }: { item: TimbreItem; values: Record<string, string>; byId: Map<string, TimbreItem>; onSelect: (id: string) => void }) {
  const guide = COMPONENT_GUIDE[item.id]
  const reads = COMPONENT_TOKENS[item.id] ?? []
  const [fg, bg] = guide?.contrast ?? ['foreground', 'background']
  const ratio = contrastRatio(values[fg], values[bg])
  return (
    <div className={styles.railBody}>
      {guide && <div className={styles.fact}><h3 className={styles.factTitle}>Use it for</h3><p className={styles.factText}>{guide.use}</p></div>}
      {guide && <div className={styles.fact}><h3 className={styles.factTitle}>Avoid it for</h3><p className={styles.factText}>{guide.avoid}</p></div>}
      <div className={styles.fact}><h3 className={styles.factTitle}>Held in place</h3><p className={styles.factText}>{item.locks}</p></div>
      {reads.length > 0 && (
        <div className={styles.fact}>
          <h3 className={styles.factTitle}>Reads these tokens</h3>
          <div className={styles.chips}>
            {reads.map((k) => <Button key={k} kind="tertiary" size="sm" className={styles.chip} disabled={!byId.has(k)} data-testid={`timbre-reads-${k}`} onClick={() => onSelect(k)}>{byId.get(k)?.name ?? k}</Button>)}
          </div>
          <p className={styles.hint}>Change a token and the preview follows.</p>
        </div>
      )}
      {guide && (
        <div className={styles.a11y} data-testid="timbre-a11y">
          <div className={styles.titleRow}><h2 className={styles.railTitle}>Accessibility</h2><Tag type="green" size="sm">WCAG 2.2 AA</Tag></div>
          <ul className={styles.criteria}>
            {guide.a11y.map(([sc, name, how]) => (
              <li key={sc}><p className={styles.criterion}><span className={styles.code}>{sc}</span> <strong>{name}</strong></p><p className={styles.factText}>{how}</p></li>
            ))}
          </ul>
          <div className={styles.keys}>
            <h3 className={styles.factTitle}>Keyboard</h3>
            <ul className={styles.keyList}>
              {guide.keys.map(([k, does]) => <li key={k}><kbd className={styles.kbd}>{k}</kbd><span>{does}</span></li>)}
            </ul>
          </div>
          {ratio !== null && (
            <div className={styles.fact} data-testid="timbre-a11y-contrast">
              <div className={styles.titleRow}><h3 className={styles.factTitle}>Contrast with the draft’s colors</h3><Tag type={ratio >= 4.5 ? 'green' : 'red'} size="sm">{ratio >= 4.5 ? 'Passes AA' : 'Fails AA'}</Tag></div>
              <p className={styles.factText}>{byId.get(fg)?.name ?? fg} on {byId.get(bg)?.name ?? bg} is {ratio.toFixed(1)} to 1{ratio >= 4.5 ? '.' : '; it needs 4.5 to 1.'}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

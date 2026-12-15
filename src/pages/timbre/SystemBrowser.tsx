import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from '@carbon/icons-react'
import { Button, ContentSwitcher, Select, SelectItem, Switch, Tab, TabList, TabPanel, TabPanels, Tabs, Tag, TextInput } from '@carbon/react'
import { CATEGORICAL, DIVERGING, SEQUENTIAL, STARTER_PATTERNS, STARTER_SLOTS, STATUS, bindPattern, checkChartColours, slotsUsed, type ChartCheck, type SlotState } from '@higherwave/design-rules'
import type { TimbreContrast, TimbreItem } from '../../api/client'
import { FIXTURES, PAGE_DATA } from '../../previews/fixtures'
import { SYSTEMS, type SystemId } from '../../previews/protocol'
import { LivePreview } from './LivePreview'
import { SlotFrame } from './SlotFrame'
import { GROUP_LABEL, MAPPINGS, SLOTS, STATE_LABEL, SYSTEM_LABEL, SYSTEM_NOTE, slotName } from './slotData'
import { TIER_POLICY } from './tiers'
import styles from './SystemBrowser.module.scss'

// The design system as a browser (Harmonic components design, 2026-12-08; slots 2026-12-09; sections as tabs 2026-12-10; page patterns moved to their own Design system tab the same day): the catalog's sections (Foundation, Slots, Data visualization; Color, Type, Shape and Spacing sit under Foundation since 2026-12-14) as
// tabs across the top, the chosen section's items on the left, the chosen token or slot in the
// middle, and how it is used (a token) or mapped (a slot) on the right. The right panel moves under the middle one when the space is narrow. Edits to tokens are kept by the page
// until Save, across every item, as before. A slot is drawn by a real bundle of the chosen design system's components, in a sandboxed frame (SlotFrame).

/** The Foundation tab: the token categories every page is built from, as groups in its menu. */
export const FOUNDATION = ['Color', 'Type', 'Shape', 'Spacing'] as const
const FOUNDATION_SECTION = 'Foundation'
const TIER: Record<TimbreItem['tier'], { label: string; type: 'blue' | 'cool-gray' | 'gray' }> = {
  free: { label: 'Free', type: 'blue' },
  bounded: { label: 'Bounded', type: 'cool-gray' },
  locked: { label: 'Locked', type: 'gray' },
}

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
  /** The chosen token's id, or null when a slot is chosen. */
  selected: string | null
  /** The chosen slot's id, or null when a token or a page pattern is chosen. */
  slot: string | null
  /** The chosen page pattern's id, or null. */
  pattern: string | null
  /** The Page-level patterns tab of Design system: only the patterns, with no section tabs (they are not a section of the catalog since 2026-12-10). */
  patternsOnly?: boolean
  system: SystemId
  state: string | null
  onSelect: (id: string) => void
  onSlot: (id: string) => void
  onPattern: (id: string) => void
  onSystem: (id: SystemId) => void
  onState: (id: string) => void
  onChange: (id: string, value: string) => void
  onReset: (id: string) => void
}

const SLOT_SECTION = 'Slots'
const PATTERN_SECTION = 'Page patterns'
/** Charts and the slots that show data (key figures): their colours and slots share a tab. */
const VIZ_SECTION = 'Data visualization'
const VIZ_SLOTS = SLOTS.filter((s) => s.section === 'data-visualization')
const PLAIN_SLOTS = SLOTS.filter((s) => s.section !== 'data-visualization')
/** The Data visualization tab's menu, by the job each colour does. */
const VIZ_GROUPS: { label: string; ids: readonly string[] }[] = [
  { label: 'Series', ids: CATEGORICAL },
  { label: 'Scales', ids: [...SEQUENTIAL, ...DIVERGING] },
  { label: 'Status', ids: STATUS },
]

export function SystemBrowser(p: BrowserProps) {
  const groups = useMemo(() => FOUNDATION.map((s) => ({ section: s, items: p.items.filter((i) => i.kind === 'token' && i.category === s) })).filter((g) => g.items.length), [p.items])
  const pattern = p.patternsOnly ? STARTER_PATTERNS.find((x) => x.id === p.pattern) ?? STARTER_PATTERNS[0] : null
  const slot = p.slot ? SLOTS.find((s) => s.id === p.slot) ?? null : null
  const current = slot || pattern ? null : p.items.find((i) => i.kind === 'token' && i.id === p.selected) ?? null
  const chosenSlot = slot ?? (current || pattern ? null : PLAIN_SLOTS[0])
  const vizSlot = !!chosenSlot && VIZ_SLOTS.some((s) => s.id === chosenSlot.id)
  const vizItems = p.items.filter((i) => i.kind === 'token' && i.category === VIZ_SECTION)
  // A tab says when an item in it is not saved or needs a fix, since only the chosen tab's items are listed.
  // The tab is the chosen item's section. Each tab remembers the item last chosen in it, so going back to a tab returns to it; a tab never chosen opens on its first item.
  const active = pattern ? PATTERN_SECTION : chosenSlot ? (vizSlot ? VIZ_SECTION : SLOT_SECTION) : current?.category === VIZ_SECTION ? VIZ_SECTION : FOUNDATION_SECTION
  const foundation = groups.flatMap((g) => g.items)
  const last = useRef<Record<string, string>>({})
  last.current[active] = pattern?.id ?? chosenSlot?.id ?? current?.id ?? ''
  const tabs = [
    ...(foundation.length
      ? [{ section: FOUNDATION_SECTION, count: foundation.length, flag: foundation.some((i) => p.errors[i.id]) ? 'Needs a fix' : foundation.some((i) => p.edits[i.id] !== undefined) ? 'Not saved' : null, open: () => p.onSelect(last.current[FOUNDATION_SECTION] || foundation[0].id) }]
      : []),
    { section: SLOT_SECTION, count: PLAIN_SLOTS.length, flag: null, open: () => p.onSlot(last.current[SLOT_SECTION] || PLAIN_SLOTS[0].id) },
    {
      section: VIZ_SECTION, count: vizItems.length + VIZ_SLOTS.length,
      flag: vizItems.some((i) => p.errors[i.id]) ? 'Needs a fix' : vizItems.some((i) => p.edits[i.id] !== undefined) ? 'Not saved' : null,
      open: () => { const at = last.current[VIZ_SECTION]; if (at && !VIZ_SLOTS.some((s) => s.id === at)) p.onSelect(at); else p.onSlot(at || VIZ_SLOTS[0].id) },
    },
  ]
  const at = Math.max(0, tabs.findIndex((t) => t.section === active))

  const body = (
    <div className={styles.browser} data-testid="timbre-browser" data-view={chosenSlot || pattern ? 'slot' : 'token'}>
                  <nav className={styles.nav} aria-label={active}>
                    <ul className={styles.navItems}>
                      {active === VIZ_SECTION
                        ? <VizNav {...p} items={vizItems} current={current?.id ?? null} slotOn={vizSlot ? chosenSlot!.id : null} />
                        : active === SLOT_SECTION
                        ? PLAIN_SLOTS.map((s) => {
                            const on = s.id === chosenSlot?.id
                            const gaps = MAPPINGS[p.system].get(s.id)?.gaps.length ?? 0
                            return (
                              <li key={s.id}>
                                <Button kind="ghost" size="sm" className={styles.navItem} data-current={on} aria-current={on ? 'true' : undefined} data-testid={`timbre-slot-${s.id}`} onClick={() => p.onSlot(s.id)}>
                                  <span>{slotName(s.id)}</span>
                                  {gaps > 0 && <span className={styles.flag}>{gaps === 1 ? '1 gap' : `${gaps} gaps`}</span>}
                                </Button>
                              </li>
                            )
                          })
                        : active === PATTERN_SECTION
                          ? STARTER_PATTERNS.map((x) => {
                              const on = x.id === pattern?.id
                              return (
                                <li key={x.id}>
                                  <Button kind="ghost" size="sm" className={styles.navItem} data-current={on} aria-current={on ? 'true' : undefined} data-testid={`timbre-pattern-${x.id}`} onClick={() => p.onPattern(x.id)}>
                                    <span>{x.title}</span>
                                  </Button>
                                </li>
                              )
                            })
                          : <FoundationNav {...p} groups={groups} current={current?.id ?? null} />}
                    </ul>
                  </nav>
                  {pattern ? (
                    <PatternView {...p} patternId={pattern.id} />
                  ) : chosenSlot ? (
                    <SlotView {...p} slotId={chosenSlot.id} />
                  ) : current ? (
                    <>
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
                        {current.category === VIZ_SECTION ? <ChartColourMain {...p} item={current} /> : <TokenMain {...p} item={current} />}
                      </section>
                      <aside className={styles.rail} aria-labelledby="timbre-usage-title" data-testid="timbre-usage">
                        <h2 id="timbre-usage-title" className={styles.railTitle}>How it’s used</h2>
                        <TokenUsage item={current} />
                      </aside>
                    </>
                  ) : null}
    </div>
  )
  if (p.patternsOnly) return <div className={styles.frame}>{body}</div>

  return (
    <div className={styles.frame}>
      <Tabs selectedIndex={at} onChange={({ selectedIndex }) => { if (selectedIndex !== at) tabs[selectedIndex].open() }}>
        <TabList aria-label="Design system sections" className={styles.tabs}>
          {tabs.map((t) => (
            <Tab key={t.section} data-testid={`timbre-section-${t.section.toLowerCase().replace(/ /g, '-')}`}>
              {t.section} <span className={styles.count}>{t.count}</span>{t.flag && <span className={styles.tabFlag}> · {t.flag}</span>}
            </Tab>
          ))}
        </TabList>
        <TabPanels>
          {tabs.map((t, i) => (
            <TabPanel key={t.section} className={styles.tabPanel}>
              {i === at && body}
            </TabPanel>
          ))}
        </TabPanels>
      </Tabs>
    </div>
  )
}

// A slot: the chosen system's real components drawing it with sample data, in any of the states the slot must show; beside it, how the system fills it.
function SlotView({ slotId, system, state, values, onSystem, onState }: BrowserProps & { slotId: string }) {
  const slot = SLOTS.find((s) => s.id === slotId)!
  const mapping = MAPPINGS[system].get(slotId)
  const shown = (slot.states.includes(state as SlotState) ? state : slot.states[0]) as SlotState
  const fixture = FIXTURES[slotId]
  const name = slotName(slotId)
  return (
    <>
      <section className={styles.main} aria-labelledby="timbre-item-title">
        <header className={styles.head}>
          <p className={styles.eyebrow}>Slot · {GROUP_LABEL[slot.group]}</p>
          <div className={styles.titleRow}>
            <h2 id="timbre-item-title" className={styles.title}>{name}</h2>
            {mapping && (mapping.gaps.length ? <Tag type="warm-gray" size="md">{mapping.gaps.length === 1 ? '1 gap' : `${mapping.gaps.length} gaps`}</Tag> : <Tag type="green" size="md">Full fit</Tag>)}
            {mapping && <Tag type="outline" size="md">{mapping.confirmedBy ? `Confirmed by ${mapping.confirmedBy}` : 'Not confirmed yet'}</Tag>}
          </div>
          <p className={styles.description}>{slot.job}.</p>
        </header>
        <div className={styles.block}>
          <ContentSwitcher key={system} size="lg" className={styles.switcher} selectedIndex={SYSTEMS.indexOf(system)} onChange={(e) => onSystem(SYSTEMS[e.index ?? 0])} aria-label="Design system to draw it with">
            {SYSTEMS.map((id) => <Switch key={id} name={id} text={SYSTEM_LABEL[id]} data-testid={`timbre-system-${id}`} />)}
          </ContentSwitcher>
          <p className={styles.note}>{SYSTEM_NOTE[system]}</p>
        </div>
        <div className={styles.stage}>
          {slot.states.length > 1 && (
            <div className={styles.states} role="group" aria-label={`${name} states`}>
              {slot.states.map((s) => (
                <Button key={s} kind={s === shown ? 'primary' : 'tertiary'} size="sm" aria-pressed={s === shown} data-testid={`timbre-state-${s}`} onClick={() => onState(s)}>{STATE_LABEL[s] ?? s}</Button>
              ))}
            </div>
          )}
          {mapping && fixture ? (
            <SlotFrame key={system} system={system} slot={slotId} state={shown} props={fixture.props} nested={fixture.children} values={values} title={`${name}, drawn with ${SYSTEM_LABEL[system]}`} />
          ) : (
            <p className={styles.note}>{SYSTEM_LABEL[system]} does not fill this slot yet.</p>
          )}
        </div>
      </section>
      <aside className={styles.rail} aria-labelledby="timbre-usage-title" data-testid="timbre-mapping">
        <h2 id="timbre-usage-title" className={styles.railTitle}>How it’s mapped in {SYSTEM_LABEL[system]}</h2>
        {mapping ? (
          <Tabs>
            <TabList aria-label={`${name}: usage and accessibility`}>
              <Tab data-testid="timbre-mapping-usage">Usage</Tab>
              <Tab data-testid="timbre-mapping-a11y">Accessibility</Tab>
            </TabList>
            <TabPanels>
              <TabPanel className={styles.panelBody} data-testid="timbre-mapping-usage-panel">
                <div className={styles.fact}>
                  <h3 className={styles.factTitle}>Components</h3>
                  <ul className={styles.defs}>
                    {mapping.components.map((c) => <li key={c.name}><span className={styles.term}>{c.name}</span><span className={styles.code}>{c.import}</span></li>)}
                  </ul>
                </div>
                <div className={styles.fact}>
                  <h3 className={styles.factTitle}>What it can’t do yet</h3>
                  {mapping.gaps.length ? <ul className={styles.bullets} data-testid="timbre-gaps">{mapping.gaps.map((g) => <li key={g}>{g}</li>)}</ul> : <p className={styles.factText}>Nothing: a full fit.</p>}
                </div>
                <div className={styles.fact}>
                  <h3 className={styles.factTitle}>Props</h3>
                  <ul className={styles.defs}>{Object.entries(mapping.props).map(([k, v]) => <li key={k}><span className={styles.term}>{k}</span><span className={styles.factText}>{v}</span></li>)}</ul>
                </div>
                <div className={styles.fact}>
                  <h3 className={styles.factTitle}>States</h3>
                  <ul className={styles.defs}>{Object.entries(mapping.states).map(([k, v]) => <li key={k}><span className={styles.term}>{STATE_LABEL[k] ?? k}</span><span className={styles.factText}>{v}</span></li>)}</ul>
                </div>
              </TabPanel>
              <TabPanel className={styles.panelBody} data-testid="timbre-mapping-a11y-panel">
                <div className={styles.fact}>
                  <h3 className={styles.factTitle}>What the slot asks for</h3>
                  <p className={styles.factText}>Every system that fills this slot must do these, whatever its components.</p>
                  <ul className={styles.bullets}>{slot.a11y.map((a) => <li key={a}>{a}</li>)}</ul>
                </div>
              </TabPanel>
            </TabPanels>
          </Tabs>
        ) : (
          <p className={styles.factText}>Not mapped yet.</p>
        )}
      </aside>
    </>
  )
}

// A page pattern: the whole page drawn by the chosen system, exactly as the pattern is shipped, with only its sample data filled in (bindPattern);
// under it, the slots it uses and what each system's mapping cannot do yet. Data that does not meet a slot's contract is listed, not drawn.
function PatternView({ patternId, system, values, onSystem, onSlot }: BrowserProps & { patternId: string }) {
  const pattern = STARTER_PATTERNS.find((x) => x.id === patternId)!
  const { pattern: bound, problems } = useMemo(() => bindPattern(pattern, PAGE_DATA[pattern.id] ?? {}, STARTER_SLOTS), [pattern])
  const used = slotsUsed(pattern)
  const unmapped = used.filter((id) => !MAPPINGS[system].has(id))
  // A panel or dialog the data opens covers part of the page; it can be closed here to see the page behind it (the pattern is not changed).
  const opens = bound.slots.some((n) => n.props?.open === true)
  const [closed, setClosed] = useState(false)
  const page = useMemo(() => (closed ? bound.slots.map((n) => (typeof n.props?.open === 'boolean' ? { ...n, props: { ...n.props, open: false } } : n)) : bound.slots), [bound, closed])
  return (
    <>
      <section className={styles.main} aria-labelledby="timbre-item-title">
        <header className={styles.head}>
          <p className={styles.eyebrow}>Page pattern</p>
          <div className={styles.titleRow}>
            <h2 id="timbre-item-title" className={styles.title}>{pattern.title}</h2>
            <Tag type="outline" size="md">{used.length} slots</Tag>
          </div>
          <p className={styles.description}>{pattern.job}.</p>
        </header>
        <div className={styles.block}>
          <ContentSwitcher key={system} size="lg" className={styles.switcher} selectedIndex={SYSTEMS.indexOf(system)} onChange={(e) => onSystem(SYSTEMS[e.index ?? 0])} aria-label="Design system to draw it with">
            {SYSTEMS.map((id) => <Switch key={id} name={id} text={SYSTEM_LABEL[id]} data-testid={`timbre-system-${id}`} />)}
          </ContentSwitcher>
          <p className={styles.note}>Drawn from the pattern as shipped, unedited; only the sample data is filled in. {SYSTEM_NOTE[system]}</p>
        </div>
        <div className={styles.stage}>
          {opens && (
            <div className={styles.states} role="group" aria-label="What the page shows">
              <Button kind={closed ? 'tertiary' : 'primary'} size="sm" aria-pressed={!closed} data-testid="timbre-page-open" onClick={() => setClosed(false)}>Panel open</Button>
              <Button kind={closed ? 'primary' : 'tertiary'} size="sm" aria-pressed={closed} data-testid="timbre-page-closed" onClick={() => setClosed(true)}>Panel closed</Button>
            </div>
          )}
          {problems.length || unmapped.length ? (
            <ul className={styles.bullets} data-testid="timbre-pattern-problems">
              {unmapped.map((id) => <li key={id}>{SYSTEM_LABEL[system]} does not fill the {slotName(id).toLowerCase()} slot yet.</li>)}
              {problems.map((x) => <li key={x}>{x}</li>)}
            </ul>
          ) : (
            <SlotFrame key={system} system={system} slot="page" state="default" props={{}} page={page} values={values} title={`${pattern.title}, drawn with ${SYSTEM_LABEL[system]}`} />
          )}
        </div>
      </section>
      <aside className={styles.rail} aria-labelledby="timbre-usage-title" data-testid="timbre-pattern-slots">
        <h2 id="timbre-usage-title" className={styles.railTitle}>The slots it uses, in {SYSTEM_LABEL[system]}</h2>
        <ul className={styles.slotList}>
          {used.map((id) => {
            const gaps = MAPPINGS[system].get(id)?.gaps ?? []
            return (
              <li key={id} className={styles.fact}>
                <Button kind="ghost" size="sm" className={styles.factLink} data-testid={`timbre-pattern-slot-${id}`} onClick={() => onSlot(id)}>{slotName(id)}</Button>
                {gaps.length ? <ul className={styles.bullets}>{gaps.map((g) => <li key={g}>{g}</li>)}</ul> : <p className={styles.factText}>A full fit.</p>}
              </li>
            )
          })}
        </ul>
      </aside>
    </>
  )
}

// A token: its value (a box to change it, for those who may), then the draft drawn on sample components.
function TokenMain({ item, canEdit, busy, edits, errors, values, contrast, onChange, onReset, preview = true }: BrowserProps & { item: TimbreItem; preview?: boolean }) {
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
      {preview && (
        <div className={styles.block}>
          <h3 className={styles.blockTitle}>Live preview</h3>
          <LivePreview values={values} />
        </div>
      )}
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

// The Foundation and Data visualization tabs' menus are accordions. A group the person has not touched is open when it holds the chosen item, so a link to a token shows it in the menu.
function useNavGroups(prefix: string, holds: (label: string) => boolean, openAtFirst?: string) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  return (label: string, count: number, flag: string | null, body: ReactNode) => {
    const key = label.toLowerCase()
    const on = open[label] ?? (label === openAtFirst || holds(label))
    return (
      <li key={label} className={styles.navGroup}>
        <Button kind="ghost" size="sm" className={styles.groupToggle} aria-expanded={on} aria-controls={`timbre-${prefix}-${key}`} data-testid={`timbre-${prefix}-group-${key}`} onClick={() => setOpen((o) => ({ ...o, [label]: !on }))}>
          {on ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
          <span className={styles.groupName}>{label}</span>
          {flag && !on && <span className={styles.flag} data-kind={flag === 'Needs a fix' ? 'error' : undefined}>{flag}</span>}
          <span className={styles.count}>{count}</span>
        </Button>
        {on && <ul id={`timbre-${prefix}-${key}`} className={styles.groupItems}>{body}</ul>}
      </li>
    )
  }
}

const flagFor = (p: BrowserProps, ids: readonly string[]) => (ids.some((id) => p.errors[id]) ? 'Needs a fix' : ids.some((id) => p.edits[id] !== undefined) ? 'Not saved' : null)

// One token in a menu, with its colour beside it where it is a colour.
function TokenItem({ p, item, on }: { p: BrowserProps; item: TimbreItem; on: boolean }) {
  return (
    <li>
      <Button kind="ghost" size="sm" className={styles.navItem} data-current={on} aria-current={on ? 'true' : undefined} data-testid={`timbre-token-${item.id}`} onClick={() => p.onSelect(item.id)}>
        {item.type === 'color' && <Swatch value={p.values[item.id] ?? item.value ?? ''} />}
        <span>{item.name}</span>
        {p.errors[item.id] ? <span className={styles.flag} data-kind="error">Needs a fix</span> : p.edits[item.id] !== undefined ? <span className={styles.flag}>Not saved</span> : null}
      </Button>
    </li>
  )
}

function FoundationNav(p: BrowserProps & { groups: { section: string; items: TimbreItem[] }[]; current: string | null }) {
  const group = useNavGroups('foundation', (label) => !!p.groups.find((g) => g.section === label)?.items.some((i) => i.id === p.current))
  return <>{p.groups.map((g) => group(g.section, g.items.length, flagFor(p, g.items.map((i) => i.id)), g.items.map((i) => <TokenItem key={i.id} p={p} item={i} on={i.id === p.current} />)))}</>
}

// Data visualization: the colours by job (Series, Scales, Status) and the slots that show data. Slots is open at first, the rest closed.
function VizNav(p: BrowserProps & { items: TimbreItem[]; current: string | null; slotOn: string | null }) {
  const byId = new Map(p.items.map((i) => [i.id, i]))
  const toggle = useNavGroups('viz', (label) => (label === 'Slots' ? !!p.slotOn : VIZ_GROUPS.find((g) => g.label === label)!.ids.includes(p.current ?? '')), 'Slots')
  return (
    <>
      {VIZ_GROUPS.map((g) => {
        const items = g.ids.map((id) => byId.get(id)).filter((i): i is TimbreItem => !!i)
        return toggle(g.label, items.length, flagFor(p, g.ids), items.map((i) => <TokenItem key={i.id} p={p} item={i} on={i.id === p.current} />))
      })}
      {toggle('Slots', VIZ_SLOTS.length, null, VIZ_SLOTS.map((s) => {
        const on = s.id === p.slotOn
        return (
          <li key={s.id}>
            <Button kind="ghost" size="sm" className={styles.navItem} data-current={on} aria-current={on ? 'true' : undefined} data-testid={`timbre-slot-${s.id}`} onClick={() => p.onSlot(s.id)}>
              <span>{slotName(s.id)}</span>
            </Button>
          </li>
        )
      }))}
    </>
  )
}

const CHECK_TAG: Record<string, { type: 'green' | 'red' | 'warm-gray'; label: string }> = {
  pass: { type: 'green', label: 'Passes' },
  error: { type: 'red', label: 'Blocks a release' },
  warning: { type: 'warm-gray', label: 'To note' },
}

// A chart colour: its value, the whole palette as charts will use it, and every chart check worked out on the values being edited.
function ChartColourMain(p: BrowserProps & { item: TimbreItem }) {
  const checks = useMemo(() => checkChartColours(p.values), [p.values])
  const mine = (c: ChartCheck) => c.tokens.includes(p.item.id)
  const ordered = [...checks.filter((c) => !c.pass && mine(c)), ...checks.filter((c) => !c.pass && !mine(c)), ...checks.filter((c) => c.pass)]
  return (
    <>
      <TokenMain {...p} preview={false} />
      <div className={styles.block}>
        <h3 className={styles.blockTitle}>The palette as charts use it</h3>
        <p className={styles.note}>Series take these colours in order and keep them when another series is hidden. The chosen colour is outlined.</p>
        <PaletteStrip values={p.values} chosen={p.item.id} />
      </div>
      <div className={styles.block}>
        <h3 className={styles.blockTitle}>Chart checks</h3>
        <p className={styles.note}>Worked out as you edit. A check that blocks a release must pass before a version can be asked for; one to note is said, and the chart contract (a legend, labels and a table) covers it.</p>
        <ul className={styles.checks} data-testid="timbre-chart-checks">
          {ordered.map((c) => {
            const tag = CHECK_TAG[c.pass ? 'pass' : c.level]
            return (
              <li key={c.id} data-testid={`timbre-chart-check-${c.id}`} data-state={c.pass ? 'pass' : c.level}>
                <Tag type={tag.type} size="sm">{tag.label}</Tag>
                <span><span className={styles.term}>{c.label}</span>: {c.detail}</span>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}

// Swatches of every chart colour, in the order charts use them; the sequential and diverging scales as bands between their ends.
function PaletteStrip({ values, chosen }: { values: Record<string, string>; chosen: string }) {
  const cell = (id: string, x: number, y: number, w: number, label: string) => (
    <g key={id}>
      <rect x={x} y={y} width={w} height={28} rx={4} fill={values[id]} stroke="currentColor" strokeOpacity={id === chosen ? 1 : 0.2} strokeWidth={id === chosen ? 2 : 1} />
      <text x={x + w / 2} y={y + 44} textAnchor="middle" className={styles.stripLabel}>{label}</text>
    </g>
  )
  const band = (id: string, ids: readonly string[], y: number, label: string) => (
    <g key={id}>
      <defs>
        <linearGradient id={`timbre-${id}`} x1="0" x2="1" y1="0" y2="0">
          {ids.map((t, i) => <stop key={t} offset={i / (ids.length - 1)} stopColor={values[t]} />)}
        </linearGradient>
      </defs>
      <rect x={0} y={y} width={472} height={20} rx={4} fill={`url(#timbre-${id})`} stroke="currentColor" strokeOpacity={ids.includes(chosen) ? 1 : 0.2} strokeWidth={ids.includes(chosen) ? 2 : 1} />
      <text x={0} y={y + 36} className={styles.stripLabel}>{label}</text>
    </g>
  )
  return (
    <svg className={styles.strip} viewBox="0 0 480 236" role="img" aria-label={`Series ${CATEGORICAL.map((id) => values[id]).join(', ')}; sequential from ${values['chart-sequential-low']} to ${values['chart-sequential-high']}; diverging ${DIVERGING.map((id) => values[id]).join(' to ')}; status ${STATUS.map((id) => values[id]).join(', ')}`} data-testid="timbre-palette">
      {CATEGORICAL.map((id, i) => cell(id, 4 + i * 59, 4, 52, String(i + 1)))}
      {band('sequential', SEQUENTIAL, 72, 'Sequential, low to high')}
      {band('diverging', DIVERGING, 128, 'Diverging, negative to positive')}
      {STATUS.map((id, i) => cell(id, 4 + i * 120, 184, 112, ['Good', 'Warning', 'Bad'][i]))}
    </svg>
  )
}

const VIZ_USE: Record<string, string> = {
  series: 'In every chart, in order: the first series is chart-1, the second chart-2, and so on to chart-8; more series fold into "Other". A series keeps its colour when another is hidden.',
  sequential: 'In charts that show how much (heatmaps, choropleths): one hue from low to high, the high end strongest against the page.',
  diverging: 'In charts that show which side of a baseline (change, sentiment): two sides meeting at a grey middle.',
  status: 'Wherever a status is shown (health bands, a key figure that is off track), always with an icon and a label, never alone. Kept for status: never series 4.',
}
const vizUse = (id: string) => VIZ_USE[id.startsWith('status-') ? 'status' : id.includes('sequential') ? 'sequential' : id.includes('diverging') ? 'diverging' : 'series']

function TokenUsage({ item }: { item: TimbreItem }) {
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
        <h3 className={styles.factTitle}>Where it shows</h3>
        <p className={styles.factText}>{item.category === VIZ_SECTION ? vizUse(item.id) : 'In the live preview here, and in every slot drawn with the Tailwind + shadcn/ui starter, whose tokens go by the same names.'}</p>
      </div>
    </div>
  )
}

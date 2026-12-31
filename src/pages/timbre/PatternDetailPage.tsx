import { useMemo, useState, type ReactNode } from 'react'
import { Button, ContentSwitcher, InlineNotification, Switch, Tag } from '@carbon/react'
import { ChevronLeft } from '@carbon/icons-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { STARTER_PATTERNS, STARTER_SLOTS, bindPattern, slotsUsed, type PagePattern } from '@higherwave/design-rules'
import { friendlyMessage } from '../../api/client'
import { useMe, useTimbreDesignSystem } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { PAGE_DATA } from '../../previews/fixtures'
import { SYSTEMS, type SystemId } from '../../previews/protocol'
import { PATTERN_GUIDANCE } from './patternGuidance'
import { SlotFrame } from './SlotFrame'
import { MAPPINGS, SYSTEM_LABEL, SYSTEM_NOTE, slotName } from './slotData'
import { TimbreNotFound, TimbreOff } from './TimbreNotFound'
import styles from './Timbre.module.scss'

// One page pattern, laid out like a prototype's page (2026-12-17): what it is for, three cards (the design system it is drawn with, the slots it uses,
// when to use it), then the whole page, exactly as the pattern is shipped with only its sample data filled in (bindPattern). Data that
// does not meet a slot's contract is listed, not drawn.
export function PatternDetailPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const system = useTimbreDesignSystem(!!access)
  const { id } = useParams()
  const pattern = STARTER_PATTERNS.find((x) => x.id === id)
  if (!me.data) return null
  if (!access) return me.data.role === 'owner' && me.data.via !== 'anonymous' ? <TimbreOff /> : <TimbreNotFound />
  if (!pattern) return <TimbreNotFound />
  return (
    <div className={styles.page}>
      <div><Link to="/timbre/patterns" className={styles.protoBack} data-testid="pattern-back"><ChevronLeft size={20} aria-hidden />Page-level patterns</Link></div>
      {system.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(system.error)} />}
      {!system.data && !system.isError && <SkeletonRegion label="Loading the pattern"><SkeletonCard lines={4} /></SkeletonRegion>}
      {system.data && <Pattern key={pattern.id} pattern={pattern} values={system.data.values} />}
    </div>
  )
}

const card = (id: string, title: string, body: ReactNode) => (
  <section className={styles.protoCard} aria-labelledby={id} data-testid={id}>
    <h2 id={id} className={styles.protoCardTitle}>{title}</h2>
    {body}
  </section>
)

function Pattern({ pattern, values }: { pattern: PagePattern; values: Record<string, string> }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const system: SystemId = (SYSTEMS as readonly string[]).includes(params.get('system') ?? '') ? (params.get('system') as SystemId) : 'carbon'
  const { pattern: bound, problems } = useMemo(() => bindPattern(pattern, PAGE_DATA[pattern.id] ?? {}, STARTER_SLOTS), [pattern])
  const used = slotsUsed(pattern)
  const unmapped = used.filter((id) => !MAPPINGS[system].has(id))
  const guidance = PATTERN_GUIDANCE[pattern.id]
  // A panel or dialog the data opens covers part of the page; it can be closed here to see the page behind it (the pattern is not changed).
  const opens = bound.slots.some((n) => n.props?.open === true)
  const [closed, setClosed] = useState(false)
  const page = useMemo(() => (closed ? bound.slots.map((n) => (typeof n.props?.open === 'boolean' ? { ...n, props: { ...n.props, open: false } } : n)) : bound.slots), [bound, closed])
  return (
    <>
      <header className={styles.protoHead}>
        <div className={styles.protoHeadText}>
          <p className={styles.protoEyebrow}>Page pattern</p>
          <h1 className={styles.protoTitle}>{pattern.title}</h1>
          <p className={styles.protoSummary}>{pattern.job}.</p>
        </div>
        <div className={styles.protoBar}>
          <div className={styles.protoMeta}><Tag type="outline" size="sm">{used.length} slots</Tag></div>
        </div>
      </header>
      <div className={styles.protoCards}>
        {card('pattern-card-system', 'Drawn with', (
          <>
            <ContentSwitcher key={system} size="md" selectedIndex={SYSTEMS.indexOf(system)} onChange={(e) => setParams({ system: SYSTEMS[e.index ?? 0] }, { replace: true })} aria-label="Design system to draw it with">
              {SYSTEMS.map((s) => <Switch key={s} name={s} text={SYSTEM_LABEL[s]} data-testid={`timbre-system-${s}`} />)}
            </ContentSwitcher>
            <p className={styles.protoEmpty}>Drawn from the pattern as shipped, unedited; only the sample data is filled in. {SYSTEM_NOTE[system]}</p>
          </>
        ))}
        {card('timbre-pattern-slots', 'The components it uses', (
          <ul className={styles.patternSlots}>
            {used.map((s) => <li key={s}><Button kind="ghost" size="sm" data-testid={`timbre-pattern-slot-${s}`} onClick={() => navigate(`/timbre/system?${new URLSearchParams({ slot: s, system })}`)}>{slotName(s)}</Button></li>)}
          </ul>
        ))}
        {card('pattern-card-when', 'When to use it', guidance ? (
          <>
            <ul className={styles.protoPoints}>{guidance.use.map((x) => <li key={x}>{x}</li>)}</ul>
            <h3 className={styles.protoCardTitle}>Choose something else when</h3>
            <ul className={styles.protoPoints}>{guidance.avoid.map((x) => <li key={x}>{x}</li>)}</ul>
          </>
        ) : <p className={styles.protoEmpty}>Not written yet.</p>)}
      </div>
      {opens && (
        <div className={styles.actions} role="group" aria-label="What the page shows">
          <Button kind={closed ? 'tertiary' : 'primary'} size="sm" aria-pressed={!closed} data-testid="timbre-page-open" onClick={() => setClosed(false)}>Panel open</Button>
          <Button kind={closed ? 'primary' : 'tertiary'} size="sm" aria-pressed={closed} data-testid="timbre-page-closed" onClick={() => setClosed(true)}>Panel closed</Button>
        </div>
      )}
      <div className={styles.patternStage}>
        {problems.length || unmapped.length ? (
          <ul className={styles.protoPoints} data-testid="timbre-pattern-problems">
            {unmapped.map((s) => <li key={s}>{SYSTEM_LABEL[system]} does not have the {slotName(s).toLowerCase()} component yet.</li>)}
            {problems.map((x) => <li key={x}>{x}</li>)}
          </ul>
        ) : (
          <SlotFrame key={system} system={system} slot="page" state="default" props={{}} page={page} values={values} title={`${pattern.title}, drawn with ${SYSTEM_LABEL[system]}`} />
        )}
      </div>
    </>
  )
}

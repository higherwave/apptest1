import { Fragment, useState, type ReactNode } from 'react'
import { Button, Checkbox, ClickableTile, Column, DataTableSkeleton, DatePicker, DatePickerInput, Dropdown, Form, FormGroup, Grid, InlineLoading, InlineNotification, Modal, NumberInput, ProgressIndicator, ProgressStep, RadioTile, Select, SelectItem, SkeletonText, Stack, Table, TableBatchAction, TableBatchActions, TableBody, TableCell, TableContainer, TableExpandHeader, TableExpandRow, TableExpandedRow, TableHead, TableHeader, TableRow, TableSelectAll, TableSelectRow, TableToolbar, TableToolbarContent, TableToolbarSearch, Tag, TextArea, TextInput, Tile, TileGroup, Search } from '@carbon/react'
import type { PatternNode, PropValue, SlotState } from '@higherwave/design-rules'
import { RightPanel } from '../../components/RightPanel'
import { ProjectHeader } from '../../pages/project/ProjectHeader'
import { ItemHeader } from '../../shell/ItemHeader'
import { CardAccordion } from '../../components/CardAccordion'
import { FilterBar } from '../../shell/FilterBar'
import { SaveControls } from '../../pages/project/SaveBar'
import { Sparkline } from '../../pages/insights/Sparkline'
import { TrendLine } from '../../pages/timbre/TrendLine'
import { PanelLinks } from '../../shell/PanelLinks'
import { PageBanner } from '../../shell/PageBanner'
import { PageHero } from '../../shell/PageHero'
import { LoadingSkeleton as LoadingSkeletonPart, type SkeletonShape } from '../../components/Skeletons'
import { STATE_TEXT, flag, list, num, text } from '../protocol'
import { historyOf, trendWords } from '../charts'
import { StatusTag } from '../../components/StatusTag'
import { EmptyNote, EmptyState as EmptyStatePart } from '../../components/EmptyState'
import { LiveStatus } from '../../components/LiveStatus'
import table from '../../components/DataTable.module.scss'
import styles from './Preview.module.scss'

// The 18 starter slots drawn with Carbon as Signal Flow uses it, following vendor/design-rules/pack/mappings (the Carbon mappings). Each takes
// the slot's props (sample data) and the state to show. Interactions work (sort, expand, select, choose) so a reviewer can try them.
export type SlotProps = {
  props: Record<string, PropValue>
  state: SlotState
  nested?: PatternNode[]
  render: (node: PatternNode, state: SlotState) => ReactNode
  /** Drawn as part of a whole page: a panel or dialog opens over the page itself, with no stand-in note and no button to open it. */
  inPage?: boolean
  /** Drawn alone as its own example, so a component that comes in sizes shows each. */
  sizes?: boolean
}

type Row = Record<string, PropValue>
type Column = { key: string; label: string; sortable: boolean; end: boolean; trend: boolean }
const columnsOf = (v: PropValue | undefined): Column[] => list(v).map((c) => ({ key: text(c.key), label: text(c.label), sortable: flag(c.sortable), end: c.align === 'end', trend: c.kind === 'trend' }))
const cell = (row: Record<string, PropValue>, key: string) => text(row[key])
// What a column shows in a row: its text, or for a trend column the small line with the latest value and its direction in words.
// A trend column: the app's small chart, then the words for it.
function TrendCell({ values, words }: { values: number[]; words: string }) {
  const [first, last] = [values[0], values[values.length - 1]]
  const trend = last > first ? 'growing' : last < first ? 'fading' : 'steady'
  return <span className={styles.trendCell}><Sparkline values={values} trend={trend} label={`Trend: ${words}`} note={words} /><span>{words}</span></span>
}

const show = (row: Record<string, PropValue>, c: Column) => (c.trend ? <TrendCell values={historyOf(row[c.key])} words={trendWords(historyOf(row[c.key]))} /> : cell(row, c.key))

function useSort(rows: Record<string, PropValue>[]) {
  const [sort, setSort] = useState<{ key: string; dir: 'ASC' | 'DESC' } | null>(null)
  const sorted = !sort ? rows : [...rows].sort((a, b) => {
    const x = a[sort.key], y = b[sort.key]
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : text(x).localeCompare(text(y))
    return sort.dir === 'ASC' ? c : -c
  })
  const header = (c: Column) => ({
    isSortable: c.sortable,
    sortDirection: sort?.key === c.key ? sort.dir : ('NONE' as const),
    onClick: c.sortable ? () => setSort((s) => (s?.key === c.key && s.dir === 'ASC' ? { key: c.key, dir: 'DESC' } : { key: c.key, dir: 'ASC' })) : undefined,
  })
  return { sorted, header }
}

/** The shared table style's cell classes: the first column names the row, numbers sit at the end. */
const cellClass = (c: Column, i: number) => [i === 0 && table.name, c.end && table.end].filter(Boolean).join(' ') || undefined

/** What every table shows for its non-data states, or null when it shows rows. */
function tableState(state: SlotState, columns: Column[], render: SlotProps['render'], rowCount = 5) {
  if (state === 'loading') return <DataTableSkeleton headers={columns.map((c) => ({ key: c.key, header: c.label }))} rowCount={rowCount} columnCount={columns.length} showToolbar={false} showHeader={false} />
  if (state === 'empty') return render({ slot: 'empty-state', props: { title: STATE_TEXT.empty.title, message: STATE_TEXT.empty.message } }, 'default')
  return null
}

const errorNote = (state: SlotState) => state === 'error' && <InlineNotification kind="error" lowContrast hideCloseButton title={STATE_TEXT.error} />

// The app's own two title pieces. A main screen takes PageHero (the rings picture, and links for the sections of one area); a step inside a project takes
// ProjectHeader; one item's own page takes ItemHeader. On a page it is the main one; on its own the example shows all three.
export function PageTitleRegion({ props, inPage, sizes }: SlotProps) {
  const tabs = list(props.tabs)
  const at = Math.max(0, tabs.findIndex((t) => t.id === props.selectedTab))
  const ranges = list(props.ranges).map((r) => ({ id: text(r.id), label: text(r.label) }))
  const actions = (id: string) => (
    <div className={styles.row}>
      {ranges.length > 0 && (
        <Dropdown id={id} className={styles.range} titleText="Time range" label="Time range" items={ranges} itemToString={(r) => r?.label ?? ''}
          initialSelectedItem={ranges.find((r) => r.id === text(props.selectedRange)) ?? ranges[0]} data-testid={id} />
      )}
      {props.primaryAction && <Button kind="primary">{text(props.primaryAction)}</Button>}
    </div>
  )
  const main = (
    <PageHero title={text(props.title)} description={text(props.description)} variant="wave" flush tabsLabel={`${text(props.title)} sections`} onTab={() => undefined}
      tabs={tabs.map((t, i) => ({ label: text(t.label), to: `#${text(t.id)}`, active: i === at }))}>
      {actions('page-range')}
    </PageHero>
  )
  if (inPage || !sizes) return main
  return (
    <div className={styles.step}>
      <p className={styles.muted}>Main page</p>
      {main}
      <p className={styles.muted}>Project step</p>
      <ProjectHeader title={text(props.title)} description={text(props.description)} actions={actions('step-range')} />
      <p className={styles.muted}>One item</p>
      <ItemHeader eyebrow="Kind of item" title={text(props.title)} summary={text(props.description)} meta={<span>Owner: Sam Rivera</span>} actions={actions('item-range')} />
    </div>
  )
}

export function DetailPanel({ props, state, nested, render, inPage }: SlotProps) {
  const panel = (
    <RightPanel open={state === 'open'} heading={text(props.title)} closeLabel={typeof props.closeLabel === 'string' ? props.closeLabel : undefined} onClose={() => undefined}>
      <div className={styles.step} data-panel-start tabIndex={-1}>{nested?.map((c, i) => <Fragment key={i}>{render(c, 'default')}</Fragment>)}</div>
    </RightPanel>
  )
  if (inPage) return panel
  return (
    <div className={styles.overlay}>
      <p className={styles.muted}>The list stays behind the panel.</p>
      {panel}
    </div>
  )
}

export function EditBar({ props, state, sizes }: SlotProps) {
  const n = num(props.changes)
  return (
    <div className={styles.step}>
      <div className={styles.between}>
        <p className={styles.live} aria-live="polite">{n} unsaved {n === 1 ? 'change' : 'changes'}</p>
        <div className={styles.row}>
          <Button kind="secondary" disabled={state === 'saving'}>{text(props.cancel)}</Button>
          {state === 'saving' ? <InlineLoading description={STATE_TEXT.saving} /> : <Button kind="primary">{text(props.save)}</Button>}
        </div>
      </div>
      {state === 'error' && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={text(props.error, STATE_TEXT.error)} />}
      {sizes && (
        <>
          <p className={styles.muted}>In a title region</p>
          <SaveControls dirty={state !== 'saving'} saving={state === 'saving'} canEdit saveLabel={text(props.save)} conflict={false} onSave={() => {}} onReload={() => {}} onOverwrite={() => {}} />
        </>
      )}
    </div>
  )
}

export function PageBannerSlot({ props }: SlotProps) {
  const action = text(props.action)
  return (
    <PageBanner kind={text(props.kind, 'info') as 'info' | 'success' | 'warning' | 'error'} title={text(props.title)} message={text(props.message)} action={action ? { label: action, onClick: () => {} } : undefined} onDismiss={flag(props.dismissible) ? () => {} : undefined} />
  )
}

// On its own the notice is shown with a stand-in field it describes; on a page it sits by the item the page puts it next to.
export function InlineNotice({ props, inPage, sizes }: SlotProps) {
  const kind = text(props.kind, 'info') as 'info' | 'success' | 'warning' | 'error'
  return (
    <div className={styles.step}>
      {!inPage && <TextInput id="notice-field" labelText="Renews on" defaultValue="2027-02-01" aria-describedby="notice" />}
      <InlineNotification id="notice" kind={kind} lowContrast hideCloseButton title={text(props.message)} subtitle={text(props.fix)} role={kind === 'error' ? 'alert' : 'status'} />
      {sizes && (
        <>
          <p className={styles.muted}>About a section or an action</p>
          <InlineNotification kind="error" lowContrast hideCloseButton title="Could not load" subtitle="The requests did not load. Try again." role="alert" />
          <InlineNotification kind="success" lowContrast hideCloseButton title="Saved" subtitle="The account team sees the change now." role="status" />
        </>
      )}
    </div>
  )
}

export function FilterRail({ props, state }: SlotProps) {
  const facets = list(props.facets)
  const start = state === 'selected' ? list(props.applied).map((a) => `${text(a.facet)}:${text(a.value)}`) : []
  const [on, setOn] = useState<string[]>(start)
  if (state === 'empty' || !facets.length) return <p className={styles.muted}>No filters for this list.</p>
  const label = (key: string) => {
    const [f, v] = key.split(':')
    return list(facets.find((x) => x.id === f)?.options).find((o) => o.value === v)?.label
  }
  return (
    <aside className={styles.rail} aria-label="Filters">
      {on.length > 0 && (
        <div className={styles.row}>
          {on.map((k) => <Tag key={k} type="gray" filter onClose={() => setOn((x) => x.filter((y) => y !== k))}>{text(label(k))}</Tag>)}
        </div>
      )}
      <p className={styles.live} aria-live="polite">{on.length ? `${on.length} ${on.length === 1 ? 'filter' : 'filters'} on` : 'No filters on'}</p>
      {facets.map((f) => (
        <FormGroup key={text(f.id)} legendText={text(f.label)}>
          {list(f.options).map((o) => {
            const key = `${text(f.id)}:${text(o.value)}`
            return <Checkbox key={key} id={key} labelText={o.count !== undefined ? `${text(o.label)} (${num(o.count)})` : text(o.label)} checked={on.includes(key)} onChange={(_, { checked }) => setOn((x) => (checked ? [...x, key] : x.filter((y) => y !== key)))} />
          })}
        </FormGroup>
      ))}
      {props.clear && <Button kind="ghost" size="sm" disabled={!on.length} onClick={() => setOn([])}>{text(props.clear)}</Button>}
    </aside>
  )
}

export function DataTableSlot({ props, state, render }: SlotProps) {
  const columns = columnsOf(props.columns)
  const rows = list(props.rows)
  const { sorted, header } = useSort(state === 'many' ? [...rows, ...rows, ...rows].map((r, i): Row => ({ ...r, id: `${text(r.id)}-${i}` })) : rows)
  const other = tableState(state, columns, render)
  return (
    <div className={styles.step}>
      {errorNote(state)}
      <TableContainer className={table.table} title={text(props.title)}>
        {state === 'many' && <TableToolbar><TableToolbarContent><TableToolbarSearch persistent labelText="Find an account" placeholder="Find an account" onChange={() => undefined} /></TableToolbarContent></TableToolbar>}
        {other ?? (
          <Table aria-label={text(props.title)}>
            <TableHead><TableRow>{columns.map((c) => <TableHeader key={c.key} {...header(c)} className={c.end ? table.end : undefined}>{c.label}</TableHeader>)}</TableRow></TableHead>
            <TableBody>
              {sorted.map((r) => (
                <TableRow key={text(r.id)}>
                  {columns.map((c, i) => (
                    <TableCell key={c.key} className={cellClass(c, i)}>{i === 0 && props.open ? <a href="#open" onClick={(e) => e.preventDefault()}>{cell(r, c.key)}</a> : show(r, c)}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </TableContainer>
    </div>
  )
}

export function ExpandableTable({ props, state, render }: SlotProps) {
  const columns = columnsOf(props.columns)
  const { sorted, header } = useSort(list(props.rows))
  const [open, setOpen] = useState<string[]>(state === 'expanded' ? [text(list(props.rows)[1]?.id)] : [])
  const other = tableState(state, columns, render)
  return (
    <div className={styles.step}>
      {errorNote(state)}
      <TableContainer className={table.table} title={text(props.title)}>
        {other ?? (
          <Table aria-label={text(props.title)}>
            <TableHead><TableRow><TableExpandHeader aria-label="Details" />{columns.map((c) => <TableHeader key={c.key} {...header(c)} className={c.end ? table.end : undefined}>{c.label}</TableHeader>)}</TableRow></TableHead>
            <TableBody>
              {sorted.map((r) => {
                const id = text(r.id)
                const isOpen = open.includes(id)
                return (
                  <Fragment key={id}>
                    <TableExpandRow isExpanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} details for ${cell(r, columns[0]?.key ?? 'id')}`} onExpand={() => setOpen((x) => (isOpen ? x.filter((y) => y !== id) : [...x, id]))}>
                      {columns.map((c, i) => <TableCell key={c.key} className={cellClass(c, i)}>{show(r, c)}</TableCell>)}
                    </TableExpandRow>
                    {isOpen && <TableExpandedRow colSpan={columns.length + 1}><p className={styles.body}>{cell(r, text(props.detailKey))}</p></TableExpandedRow>}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        )}
      </TableContainer>
    </div>
  )
}

export function BulkActionTable({ props, state, render }: SlotProps) {
  const columns = columnsOf(props.columns)
  const rows = list(props.rows)
  const { sorted, header } = useSort(rows)
  const [chosen, setChosen] = useState<string[]>(state === 'selected' ? rows.slice(1, 4).map((r) => text(r.id)) : [])
  const other = tableState(state, columns, render)
  const all = chosen.length === rows.length && rows.length > 0
  return (
    <div className={styles.step}>
      {errorNote(state)}
      <TableContainer className={table.table} title={text(props.title)}>
        <TableToolbar aria-label={`${text(props.title)} actions`}>
          <TableBatchActions shouldShowBatchActions={chosen.length > 0} totalSelected={chosen.length} onCancel={() => setChosen([])}>
            {list(props.bulkActions).map((a) => <TableBatchAction key={text(a.label)}>{text(a.label)}</TableBatchAction>)}
          </TableBatchActions>
          <TableToolbarContent aria-hidden={chosen.length > 0}><p className={styles.muted}>Choose rows to act on them.</p></TableToolbarContent>
        </TableToolbar>
        {other ?? (
          <Table aria-label={text(props.title)}>
            <TableHead>
              <TableRow>
                <TableSelectAll id="select-all" name="select-all" aria-label="Select all rows" checked={all} indeterminate={chosen.length > 0 && !all} onSelect={() => setChosen(all ? [] : rows.map((r) => text(r.id)))} />
                {columns.map((c) => <TableHeader key={c.key} {...header(c)} className={c.end ? table.end : undefined}>{c.label}</TableHeader>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {sorted.map((r) => {
                const id = text(r.id)
                const on = chosen.includes(id)
                return (
                  <TableRow key={id} isSelected={on}>
                    <TableSelectRow id={`select-${id}`} name={`select-${id}`} aria-label={`Select ${cell(r, columns[0]?.key ?? 'id')}`} checked={on} onSelect={() => setChosen((x) => (on ? x.filter((y) => y !== id) : [...x, id]))} />
                    {columns.map((c, i) => <TableCell key={c.key} className={cellClass(c, i)}>{show(r, c)}</TableCell>)}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </TableContainer>
    </div>
  )
}

const KIND = ['neutral', 'info', 'success', 'warning', 'error'] as const
const kindOf = (v: PropValue | undefined) => KIND.find((k) => k === v) ?? 'neutral'

export function StatusCardGrid({ props, state, render }: SlotProps) {
  if (state === 'loading') return render({ slot: 'loading-skeleton', props: { shape: 'cards', rows: 4 } }, 'loading')
  if (state === 'empty') return render({ slot: 'empty-state', props: { title: STATE_TEXT.empty.title, message: STATE_TEXT.empty.message } }, 'default')
  const cards = list(props.cards)
  const shown = state === 'many' ? [...cards, ...cards].map((c, i): Row => ({ ...c, id: `${text(c.id)}-${i}` })) : cards
  return (
    <ul className={styles.cards}>
      {shown.map((c) => (
        <li key={text(c.id)}>
          <ClickableTile href="#" className={styles.tile} onClick={(e) => e.preventDefault()}>
            <h3 className={styles.cardTitle}>{text(c.title)}</h3>
            {c.status && <StatusTag kind={kindOf(c.statusKind)} size="sm">{text(c.status)}</StatusTag>}
            {c.meta && <p className={styles.muted}>{text(c.meta)}</p>}
            {c.description && <p className={styles.body}>{text(c.description)}</p>}
          </ClickableTile>
        </li>
      ))}
    </ul>
  )
}

export function StepCard({ props }: SlotProps) {
  const ask = flag(props.needsAnswer)
  const actions = list(props.actions)
  return (
    <ol className={styles.stepList}>
      <li>
        <Tile className={ask ? styles.stepAsk : styles.stepCard}>
          <div className={styles.stepRow}>
            <div className={styles.stepMain}>
              {props.number !== undefined && <span className={styles.stepNum} aria-hidden="true">{num(props.number)}</span>}
              <div className={styles.stepCopy}>
                <p className={styles.body}>{text(props.text)}</p>
                {props.source && <p className={styles.muted}>{text(props.source)}</p>}
              </div>
            </div>
            {props.status && <StatusTag kind={kindOf(props.statusKind)} size="md">{text(props.status)}</StatusTag>}
          </div>
          {ask && actions.length > 0 && (
            <div className={styles.stepActions}>
              {actions.map((a, i) => <Button key={text(a.id)} kind={i === 0 ? 'primary' : 'secondary'} size="sm">{text(a.label)}</Button>)}
            </div>
          )}
        </Tile>
      </li>
    </ol>
  )
}

export function SideNavSlot({ props }: SlotProps) {
  const stay = () => (e: { preventDefault: () => void }) => e.preventDefault()
  const links = (v: PropValue | undefined) => list(v).map((i) => ({ key: text(i.id), label: text(i.label), to: '#', current: flag(i.current) }))
  return (
    <nav className={styles.sideNav} aria-label={text(props.label, 'Sections')}>
      {props.title && <p className={styles.navTitle}>{text(props.title)}</p>}
      <PanelLinks items={links(props.items)} onGo={stay} />
      {list(props.groups).map((g) => <PanelLinks key={text(g.label)} label={text(g.label)} items={links(g.items)} onGo={stay} />)}
    </nav>
  )
}

const TREND = { up: 'Up', down: 'Down', flat: 'No change' } as const

export function KeyFigures({ props, state }: SlotProps) {
  return (
    <Grid narrow>
      {list(props.figures).map((f) => (
        <Column key={text(f.label)} sm={2} md={4} lg={4}>
          <Tile className={styles.tile}>
            <p className={styles.label}>{text(f.label)}</p>
            {state === 'loading' ? <SkeletonText heading /> : <p className={styles.figure}>{text(f.value)}</p>}
            {state !== 'loading' && <TrendLine max={Math.max(...historyOf(f.history), 1)} label={`${text(f.label)} over time`} points={historyOf(f.history).map((v) => ({ value: v, note: String(v) }))} />}
            {state !== 'loading' && f.change && <p className={styles.muted}>{f.trend ? `${TREND[text(f.trend) as keyof typeof TREND]}: ` : ''}{text(f.change)}</p>}
          </Tile>
        </Column>
      ))}
    </Grid>
  )
}

export function ChoiceCards({ props, state }: SlotProps) {
  const [value, setValue] = useState(state === 'selected' || state === 'disabled' ? text(props.selected) : '')
  return (
    <TileGroup legend={text(props.label)} name="choice" valueSelected={value} disabled={state === 'disabled'} onChange={(v) => setValue(String(v))}>
      {list(props.options).map((o) => (
        <RadioTile key={text(o.id)} id={`choice-${text(o.id)}`} value={text(o.id)}>
          <span className={styles.step}><strong>{text(o.title)}</strong>{o.description && <span className={styles.muted}>{text(o.description)}</span>}</span>
        </RadioTile>
      ))}
    </TileGroup>
  )
}

export function FilterBarSlot({ props, state }: SlotProps) {
  return (
    <FilterBar>
      <Search size="md" labelText={text(props.search)} placeholder={text(props.search)} />
      {list(props.filters).map((f) => {
        const options = list(f.options)
        return (
          <Select key={`${text(f.id)}-${state}`} id={`filter-bar-${text(f.id)}`} size="md" labelText={text(f.label)} defaultValue={state === 'selected' ? text(options[0]?.value) : ''}>
            <SelectItem value="" text="All" />
            {options.map((o) => <SelectItem key={text(o.value)} value={text(o.value)} text={text(o.label)} />)}
          </Select>
        )
      })}
    </FilterBar>
  )
}

export function CollapsibleCard({ props, state, nested, render }: SlotProps) {
  return (
    <CardAccordion key={state} title={text(props.title)} summary={text(props.summary)} defaultOpen={state === 'open'}>
      {nested?.map((c, i) => <Fragment key={i}>{render(c, 'default')}</Fragment>)}
    </CardAccordion>
  )
}

export function FormDialog({ props, state, inPage }: SlotProps) {
  if (inPage && state === 'closed') return null
  const dialog = (
    <Modal
      open={state !== 'closed'}
      size="sm"
      modalHeading={text(props.title)}
      primaryButtonText={state === 'saving' ? STATE_TEXT.saving : text(props.submit)}
      secondaryButtonText={text(props.cancel, 'Cancel')}
      primaryButtonDisabled={state === 'saving'}
      onRequestClose={() => undefined}
    >
      <div className={styles.step}>
        {list(props.fields).map((f) => f.kind === 'textarea'
          ? <TextArea key={text(f.name)} id={`form-dialog-${text(f.name)}`} labelText={text(f.label)} helperText={text(f.help)} rows={3} />
          : <TextInput key={text(f.name)} id={`form-dialog-${text(f.name)}`} labelText={text(f.label)} helperText={text(f.help)} />)}
        {state === 'error' && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={text(props.error, STATE_TEXT.error)} />}
      </div>
    </Modal>
  )
  if (inPage) return dialog
  return (
    <div className={styles.overlay}>
      <p className={styles.muted}>The page stays behind the dialog.</p>
      {dialog}
    </div>
  )
}

export function ConfirmDialog({ props, state, inPage }: SlotProps) {
  if (inPage && state === 'closed') return null
  const dialog = (
      <Modal
        open={state !== 'closed'}
        alert
        size="sm"
        danger={flag(props.danger)}
        modalHeading={text(props.title)}
        primaryButtonText={text(props.confirm)}
        secondaryButtonText={text(props.cancel, 'Cancel')}
        loadingStatus={state === 'saving' ? 'active' : 'inactive'}
        loadingDescription={STATE_TEXT.saving}
        onRequestClose={() => undefined}
      >
        <p className={styles.body}>{text(props.message)}</p>
      </Modal>
  )
  if (inPage) return dialog
  return (
    <div className={styles.overlay}>
      <p className={styles.muted}>The page stays behind the dialog.</p>
      {dialog}
    </div>
  )
}

const STEP = { todo: {}, current: { current: true }, done: { complete: true }, error: { invalid: true } } as const

export function SetupWizard({ props, state, nested, render }: SlotProps) {
  const steps = list(props.steps)
  const current = state === 'done' ? steps.length - 1 : Math.max(0, steps.findIndex((s) => s.status === 'current'))
  const status = (s: Record<string, PropValue>, i: number) => (state === 'done' ? STEP.done : state === 'error' && i === current ? STEP.error : STEP[(text(s.status, 'todo') as keyof typeof STEP)] ?? {})
  return (
    <div className={styles.wizard}>
      <ProgressIndicator vertical currentIndex={current}>
        {steps.map((s, i) => <ProgressStep key={text(s.id)} label={text(s.title)} {...status(s, i)} />)}
      </ProgressIndicator>
      <section className={styles.step} aria-labelledby="step-title">
        <p className={styles.label}>Step {current + 1} of {steps.length}</p>
        <h2 id="step-title" className={styles.heading} tabIndex={-1}>{state === 'done' ? 'All set' : text(steps[current]?.title)}</h2>
        {state === 'done' ? <p className={styles.body}>Your CRM is connected and the health fields are mapped.</p> : nested?.map((c, i) => <Fragment key={i}>{render(c, 'selected')}</Fragment>)}
        {state === 'error' && <InlineNotification kind="error" lowContrast hideCloseButton title="This step needs a fix" subtitle={STATE_TEXT.error} />}
        {state !== 'done' && (
          <div className={styles.row}>
            {props.back && <Button kind="secondary" disabled={current === 0}>{text(props.back)}</Button>}
            {props.next && (state === 'saving' ? <InlineLoading description={STATE_TEXT.saving} /> : <Button kind="primary">{text(props.next)}</Button>)}
          </div>
        )}
      </section>
    </div>
  )
}

export function FormSection({ props, state }: SlotProps) {
  const off = state === 'disabled' || state === 'saving'
  const fields = list(props.fields)
  return (
    <Form aria-labelledby="form-title" onSubmit={(e) => e.preventDefault()}>
      <FormGroup legendText={<span id="form-title" className={styles.heading}>{text(props.title)}</span>}>
        <Stack gap={5}>
          {props.description && <p className={styles.muted}>{text(props.description)}</p>}
          {fields.map((f) => {
            const id = `field-${text(f.name)}`
            const label = `${text(f.label)}${flag(f.required) ? ' (required)' : ''}`
            const invalid = state === 'error' && !!f.error
            const common = { id, disabled: off, helperText: text(f.help) || undefined, invalid, invalidText: text(f.error) }
            switch (f.kind) {
              case 'number': return <NumberInput key={id} {...common} label={label} defaultValue={25} min={0} />
              case 'textarea': return <TextArea key={id} {...common} labelText={label} rows={3} />
              case 'select': return <Select key={id} {...common} labelText={label} defaultValue="">{[<SelectItem key="" value="" text="Choose…" />]}</Select>
              case 'checkbox': return <Checkbox key={id} id={id} labelText={label} disabled={off} helperText={text(f.help) || undefined} />
              case 'date': return <DatePicker key={id} datePickerType="single"><DatePickerInput {...common} labelText={label} placeholder="mm/dd/yyyy" /></DatePicker>
              default: return <TextInput key={id} {...common} labelText={label} />
            }
          })}
          {props.submit && (state === 'saving' ? <InlineLoading description={STATE_TEXT.saving} /> : <div><Button kind="primary" type="submit" disabled={off}>{text(props.submit)}</Button></div>)}
        </Stack>
      </FormGroup>
    </Form>
  )
}

// On its own the example shows both sizes; on a page, or inside a table, it is the full one.
export function EmptyState({ props, inPage, sizes }: SlotProps) {
  const full = <EmptyStatePart title={text(props.title)} message={props.message ? text(props.message) : undefined} action={props.action ? { label: text(props.action), onClick: () => undefined } : undefined} />
  if (inPage || !sizes) return full
  return (
    <div className={styles.step}>
      <p className={styles.muted}>Full, for an empty page</p>
      {full}
      <p className={styles.muted}>Section, for an empty part of a page</p>
      <EmptyNote>No notes on this account yet.</EmptyNote>
    </div>
  )
}

export function LoadingSkeletonSlot({ props, inPage, sizes }: SlotProps) {
  const rows = num(props.rows, 5)
  const shape = text(props.shape, 'table') as SkeletonShape
  if (inPage || !sizes) return <LoadingSkeletonPart label={STATE_TEXT.loading} shape={shape} rows={rows} />
  return (
    <div className={styles.step}>
      {(['table', 'list', 'cards', 'panel', 'form'] as const).map((s) => (
        <Fragment key={s}>
          <p className={styles.muted}>{SHAPE_USE[s]}</p>
          <LoadingSkeletonPart label={STATE_TEXT.loading} shape={s} rows={3} />
        </Fragment>
      ))}
    </div>
  )
}
const SHAPE_USE: Record<SkeletonShape, string> = { table: 'Table', list: 'List', cards: 'Cards', panel: 'Panel', form: 'Form' }

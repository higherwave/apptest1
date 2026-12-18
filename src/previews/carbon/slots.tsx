import { Fragment, useState, type ReactNode } from 'react'
import {
  ActionableNotification, Button, Checkbox, ClickableTile, Column, DataTableSkeleton, DatePicker, DatePickerInput, Dropdown, Form, FormGroup, Grid, InlineLoading,
  InlineNotification, Modal, NumberInput, ProgressIndicator, ProgressStep, RadioTile, Select, SelectItem, SkeletonText, Stack, Tab, Table, TableBatchAction,
  TableBatchActions, TableBody, TableCell, TableContainer, TableExpandHeader, TableExpandRow, TableExpandedRow, TableHead, TableHeader, TableRow, TableSelectAll,
  SideNav, SideNavItems, SideNavLink, TableSelectRow, TableToolbar, TableToolbarContent, TableToolbarSearch, Tabs, TabList, Tag, TextArea, TextInput, Tile, TileGroup,
} from '@carbon/react'
import type { PatternNode, PropValue, SlotState } from '@higherwave/design-rules'
import { RightPanel } from '../../components/RightPanel'
import { SkeletonCard, SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { STATE_TEXT, flag, list, num, text } from '../protocol'
import { historyOf, trendWords } from '../charts'
import { StatusTag } from '../../components/StatusTag'
import { TrendCell, TrendSparkline } from '../../components/TrendSparkline'
import { EmptyState as EmptyStatePart } from '../../components/EmptyState'
import { LiveStatus } from '../../components/LiveStatus'
import { SideNavGroup } from '../../components/SideNavGroup'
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
}

type Row = Record<string, PropValue>
type Column = { key: string; label: string; sortable: boolean; end: boolean; trend: boolean }
const columnsOf = (v: PropValue | undefined): Column[] => list(v).map((c) => ({ key: text(c.key), label: text(c.label), sortable: flag(c.sortable), end: c.align === 'end', trend: c.kind === 'trend' }))
const cell = (row: Record<string, PropValue>, key: string) => text(row[key])
// What a column shows in a row: its text, or for a trend column the small line with the latest value and its direction in words.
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

/** What every table shows for its non-data states, or null when it shows rows. */
function tableState(state: SlotState, columns: Column[], render: SlotProps['render'], rowCount = 5) {
  if (state === 'loading') return <DataTableSkeleton headers={columns.map((c) => ({ key: c.key, header: c.label }))} rowCount={rowCount} columnCount={columns.length} showToolbar={false} />
  if (state === 'empty') return render({ slot: 'empty-state', props: { title: STATE_TEXT.empty.title, message: STATE_TEXT.empty.message } }, 'default')
  return null
}

const errorNote = (state: SlotState) => state === 'error' && <InlineNotification kind="error" lowContrast hideCloseButton title={STATE_TEXT.error} />

export function PageTitleRegion({ props }: SlotProps) {
  const tabs = list(props.tabs)
  const at = Math.max(0, tabs.findIndex((t) => t.id === props.selectedTab))
  const ranges = list(props.ranges).map((r) => ({ id: text(r.id), label: text(r.label) }))
  return (
    <header className={styles.step}>
      <div className={styles.between}>
        <div className={styles.step}>
          <h1 className={styles.title}>{text(props.title)}</h1>
          {props.description && <p className={styles.description}>{text(props.description)}</p>}
        </div>
        <div className={styles.row}>
          {ranges.length > 0 && (
            <Dropdown id="page-range" className={styles.range} titleText="Time range" label="Time range" items={ranges} itemToString={(r) => r?.label ?? ''}
              initialSelectedItem={ranges.find((r) => r.id === text(props.selectedRange)) ?? ranges[0]} data-testid="page-range" />
          )}
          {props.primaryAction && <Button kind="primary">{text(props.primaryAction)}</Button>}
        </div>
      </div>
      {tabs.length > 0 && (
        <Tabs defaultSelectedIndex={at}>
          <TabList aria-label={`${text(props.title)} views`}>{tabs.map((t) => <Tab key={text(t.id)}>{text(t.label)}</Tab>)}</TabList>
        </Tabs>
      )}
    </header>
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

export function EditBar({ props, state }: SlotProps) {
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
    </div>
  )
}

export function PageBanner({ props }: SlotProps) {
  const kind = text(props.kind, 'info') as 'info' | 'success' | 'warning' | 'error'
  return (
    <ActionableNotification inline lowContrast kind={kind} title={text(props.title)} subtitle={text(props.message)} actionButtonLabel={text(props.action)} hideCloseButton={!flag(props.dismissible)} role={kind === 'error' ? 'alert' : 'status'} />
  )
}

// On its own the notice is shown with a stand-in field it describes; on a page it sits by the item the page puts it next to.
export function InlineNotice({ props, inPage }: SlotProps) {
  const kind = text(props.kind, 'info') as 'info' | 'warning' | 'error'
  return (
    <div className={styles.step}>
      {!inPage && <TextInput id="notice-field" labelText="Renews on" defaultValue="2027-02-01" aria-describedby="notice" />}
      <InlineNotification id="notice" kind={kind} lowContrast hideCloseButton title={text(props.message)} subtitle={text(props.fix)} role={kind === 'error' ? 'alert' : 'status'} />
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
      <TableContainer title={text(props.title)}>
        {state === 'many' && <TableToolbar><TableToolbarContent><TableToolbarSearch persistent labelText="Find an account" placeholder="Find an account" onChange={() => undefined} /></TableToolbarContent></TableToolbar>}
        {other ?? (
          <Table aria-label={text(props.title)}>
            <TableHead><TableRow>{columns.map((c) => <TableHeader key={c.key} {...header(c)} className={c.end ? styles.end : undefined}>{c.label}</TableHeader>)}</TableRow></TableHead>
            <TableBody>
              {sorted.map((r) => (
                <TableRow key={text(r.id)}>
                  {columns.map((c, i) => (
                    <TableCell key={c.key} className={c.end ? styles.end : undefined}>{i === 0 && props.open ? <Button kind="ghost" size="sm">{cell(r, c.key)}</Button> : show(r, c)}</TableCell>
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
      <TableContainer title={text(props.title)}>
        {other ?? (
          <Table aria-label={text(props.title)}>
            <TableHead><TableRow><TableExpandHeader aria-label="Details" />{columns.map((c) => <TableHeader key={c.key} {...header(c)} className={c.end ? styles.end : undefined}>{c.label}</TableHeader>)}</TableRow></TableHead>
            <TableBody>
              {sorted.map((r) => {
                const id = text(r.id)
                const isOpen = open.includes(id)
                return (
                  <Fragment key={id}>
                    <TableExpandRow isExpanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} details for ${cell(r, columns[0]?.key ?? 'id')}`} onExpand={() => setOpen((x) => (isOpen ? x.filter((y) => y !== id) : [...x, id]))}>
                      {columns.map((c) => <TableCell key={c.key} className={c.end ? styles.end : undefined}>{show(r, c)}</TableCell>)}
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
      <TableContainer title={text(props.title)}>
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
                {columns.map((c) => <TableHeader key={c.key} {...header(c)} className={c.end ? styles.end : undefined}>{c.label}</TableHeader>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {sorted.map((r) => {
                const id = text(r.id)
                const on = chosen.includes(id)
                return (
                  <TableRow key={id} isSelected={on}>
                    <TableSelectRow id={`select-${id}`} name={`select-${id}`} aria-label={`Select ${cell(r, columns[0]?.key ?? 'id')}`} checked={on} onSelect={() => setChosen((x) => (on ? x.filter((y) => y !== id) : [...x, id]))} />
                    {columns.map((c) => <TableCell key={c.key} className={c.end ? styles.end : undefined}>{show(r, c)}</TableCell>)}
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
  return (
    <nav className={styles.sideNav} aria-label={text(props.label, 'Sections')}>
      {props.title && <p className={styles.navTitle}>{text(props.title)}</p>}
      <SideNav aria-label={text(props.label, 'Sections')} expanded isFixedNav isChildOfHeader={false}>
        <SideNavItems>
          {list(props.items).map((i) => <SideNavLink key={text(i.id)} href="#" isActive={flag(i.current)} onClick={(e) => e.preventDefault()}>{text(i.label)}</SideNavLink>)}
        </SideNavItems>
      </SideNav>
      {list(props.groups).map((g) => (
        <SideNavGroup key={text(g.label)} label={text(g.label)} items={list(g.items).map((i) => ({ id: text(i.id), label: text(i.label), href: '#', current: flag(i.current), ...(i.count !== undefined ? { count: num(i.count) } : {}) }))} onNavigate={() => undefined} />
      ))}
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
            {state !== 'loading' && <TrendSparkline values={historyOf(f.history)} />}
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

export function PeopleAndRoles({ props, state, render }: SlotProps) {
  const columns: Column[] = [{ key: 'name', label: 'Name', sortable: false, end: false, trend: false }, { key: 'email', label: 'Email', sortable: false, end: false, trend: false }, { key: 'role', label: 'Role', sortable: false, end: false, trend: false }]
  const people = list(props.people)
  const shown = state === 'many' ? [...people, ...people, ...people].map((p, i): Row => ({ ...p, id: `${text(p.id)}-${i}` })) : people
  const [said, setSaid] = useState('')
  const roles = list(props.roles)
  return (
    <TableContainer title="People">
      <TableToolbar aria-label="People actions">
        <TableToolbarContent>
          {state === 'many' && <TableToolbarSearch persistent labelText="Find a person" placeholder="Find a person" onChange={() => undefined} />}
          {props.invite && <Button kind="primary">{text(props.invite)}</Button>}
        </TableToolbarContent>
      </TableToolbar>
      <LiveStatus message={said} />
      {tableState(state, columns, render, 4) ?? (
        <Table aria-label="People and their roles">
          <TableHead><TableRow>{columns.map((c) => <TableHeader key={c.key}>{c.label}</TableHeader>)}</TableRow></TableHead>
          <TableBody>
            {shown.map((p) => (
              <TableRow key={text(p.id)}>
                <TableCell>{text(p.name)}</TableCell>
                <TableCell>{text(p.email)}</TableCell>
                <TableCell>
                  <Select id={`role-${text(p.id)}`} labelText={`Role for ${text(p.name)}`} hideLabel size="sm" defaultValue={text(p.role)} onChange={(e) => setSaid(`${text(p.name)} is now ${(roles.find((r) => r.id === e.target.value)?.label as string | undefined)?.toLowerCase() ?? e.target.value}.`)}>
                    {roles.map((r) => <SelectItem key={text(r.id)} value={text(r.id)} text={text(r.label)} />)}
                  </Select>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </TableContainer>
  )
}

export function EmptyState({ props }: SlotProps) {
  return <EmptyStatePart title={text(props.title)} message={props.message ? text(props.message) : undefined} action={props.action ? text(props.action) : undefined} />
}

export function LoadingSkeleton({ props }: SlotProps) {
  const rows = num(props.rows, 5)
  const shape = text(props.shape, 'table')
  return (
    <SkeletonRegion label={STATE_TEXT.loading}>
      {shape === 'table' && <DataTableSkeleton rowCount={rows} columnCount={4} showHeader={false} showToolbar={false} />}
      {shape === 'cards' && <SkeletonList cards={rows} rows={0} />}
      {shape === 'panel' && <SkeletonCard lines={rows} />}
      {shape === 'form' && <SkeletonCard lines={rows * 2} headingWidth="40%" />}
    </SkeletonRegion>
  )
}

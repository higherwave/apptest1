import { Fragment, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import {
  Alert, AlertDescription, AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, Avatar, AvatarFallback, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Collapsible, CollapsibleContent,
  CollapsibleTrigger, Input, Label, Progress, RadioGroup, RadioGroupItem, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Separator, Sheet,
  SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle, Skeleton, Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsList,
  TabsTrigger, Textarea, AlertTitle,
} from '@/components/ui'
import type { PatternNode, PropValue, SlotState } from '@higherwave/design-rules'
import { STATE_TEXT, flag, list, num, text } from '../protocol'
import { historyOf } from '../charts'
import { Sparkline, TrendCell } from './charts'

// The 18 starter slots drawn with the Tailwind + shadcn/ui starter (vendor/design-rules/starters/shadcn), following its mappings. Each takes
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
const cell = (row: Row, key: string) => text(row[key])
// What a column shows in a row: its text, or for a trend column the small line with the latest value and its direction in words.
const show = (row: Row, c: Column) => (c.trend ? <TrendCell values={historyOf(row[c.key])} /> : cell(row, c.key))
const endClass = (c: Column) => (c.end ? 'text-right' : undefined)
const many = (rows: Row[], times = 3) => Array.from({ length: times }, () => rows).flat().map((r, i): Row => ({ ...r, id: `${text(r.id)}-${i}` }))

function useSort(rows: Row[]) {
  const [sort, setSort] = useState<{ key: string; dir: 'ascending' | 'descending' } | null>(null)
  const sorted = !sort ? rows : [...rows].sort((a, b) => {
    const x = a[sort.key], y = b[sort.key]
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : text(x).localeCompare(text(y))
    return sort.dir === 'ascending' ? c : -c
  })
  const head = (c: Column) => {
    const dir = sort?.key === c.key ? sort.dir : undefined
    if (!c.sortable) return { aria: undefined, label: c.label }
    const Icon = dir === 'ascending' ? ArrowUp : dir === 'descending' ? ArrowDown : ArrowUpDown
    return {
      aria: dir ?? ('none' as const),
      label: (
        <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setSort((s) => (s?.key === c.key && s.dir === 'ascending' ? { key: c.key, dir: 'descending' } : { key: c.key, dir: 'ascending' }))}>
          {c.label}<Icon aria-hidden className="size-4" />
        </Button>
      ),
    }
  }
  return { sorted, head }
}

function Heads({ columns, head, lead }: { columns: Column[]; head: ReturnType<typeof useSort>['head']; lead?: ReactNode }) {
  return (
    <TableHeader>
      <TableRow>
        {lead}
        {columns.map((c) => {
          const h = head(c)
          return <TableHead key={c.key} aria-sort={h.aria} className={endClass(c)}>{h.label}</TableHead>
        })}
      </TableRow>
    </TableHeader>
  )
}

/** What every table shows for its non-data states, or null when it shows rows. */
function tableState(state: SlotState, render: SlotProps['render'], rows = 5) {
  if (state === 'loading') return render({ slot: 'loading-skeleton', props: { shape: 'table', rows } }, 'loading')
  if (state === 'empty') return render({ slot: 'empty-state', props: { title: STATE_TEXT.empty.title, message: STATE_TEXT.empty.message } }, 'default')
  return null
}

const errorNote = (state: SlotState) =>
  state === 'error' && (
    <Alert variant="destructive"><CircleAlert aria-hidden /><AlertDescription>{STATE_TEXT.error}</AlertDescription></Alert>
  )

export function PageTitleRegion({ props }: SlotProps) {
  const tabs = list(props.tabs)
  const ranges = list(props.ranges).map((r) => ({ id: text(r.id), label: text(r.label) }))
  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{text(props.title)}</h1>
          {props.description && <p className="text-muted-foreground">{text(props.description)}</p>}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {ranges.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="page-range">Time range</Label>
              <Select defaultValue={text(props.selectedRange, ranges[0].id)}>
                <SelectTrigger id="page-range" className="w-44" data-testid="page-range"><SelectValue /></SelectTrigger>
                <SelectContent>{ranges.map((r) => <SelectItem key={r.id} value={r.id}>{r.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {props.primaryAction && <Button>{text(props.primaryAction)}</Button>}
        </div>
      </div>
      {tabs.length > 0 && (
        <Tabs defaultValue={text(props.selectedTab, text(tabs[0].id))}>
          <TabsList aria-label={`${text(props.title)} views`}>{tabs.map((t) => <TabsTrigger key={text(t.id)} value={text(t.id)}>{text(t.label)}</TabsTrigger>)}</TabsList>
        </Tabs>
      )}
    </header>
  )
}

export function DetailPanel({ props, state, nested, render, inPage }: SlotProps) {
  const [open, setOpen] = useState(state === 'open')
  // On a page the panel sits beside the list without a backdrop (not modal), as it would in the app.
  const sheet = (
      <Sheet open={open} onOpenChange={setOpen} modal={!inPage}>
        <SheetContent side="right" showCloseButton={false}>
          <SheetHeader className="flex-row items-center justify-between">
            <SheetTitle>{text(props.title)}</SheetTitle>
            <SheetClose asChild><Button variant="ghost" size="icon" aria-label={text(props.closeLabel, 'Close')}><X aria-hidden /></Button></SheetClose>
          </SheetHeader>
          <div className="flex flex-col gap-4 px-4">{nested?.map((c, i) => <Fragment key={i}>{render(c, 'default')}</Fragment>)}</div>
        </SheetContent>
      </Sheet>
  )
  if (inPage) return sheet
  return (
    <div className="min-h-[34rem]">
      <p className="text-muted-foreground">The list stays behind the panel.</p>
      {!open && <Button variant="outline" className="mt-4" onClick={() => setOpen(true)}>Open {text(props.title)}</Button>}
      {sheet}
    </div>
  )
}

export function EditBar({ props, state }: SlotProps) {
  const n = num(props.changes)
  const saving = state === 'saving'
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-muted px-4 py-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">{n} unsaved {n === 1 ? 'change' : 'changes'}</p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={saving}>{text(props.cancel)}</Button>
          <Button disabled={saving}>{saving ? STATE_TEXT.saving : text(props.save)}</Button>
        </div>
      </div>
      {state === 'error' && <Alert variant="destructive"><CircleAlert aria-hidden /><AlertTitle>Not saved</AlertTitle><AlertDescription>{text(props.error, STATE_TEXT.error)}</AlertDescription></Alert>}
    </div>
  )
}

const KIND_ICON = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert } as const
const KIND_WORD = { info: 'Information', success: 'Done', warning: 'Warning', error: 'Error' } as const

export function PageBanner({ props }: SlotProps) {
  const kind = text(props.kind, 'info') as keyof typeof KIND_ICON
  const Icon = KIND_ICON[kind] ?? Info
  const [shown, setShown] = useState(true)
  if (!shown) return <p className="text-muted-foreground">The banner was dismissed.</p>
  return (
    <Alert variant={kind === 'error' ? 'destructive' : 'default'} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon role="img" aria-label={KIND_WORD[kind]} />
      <AlertTitle>{text(props.title)}</AlertTitle>
      <AlertDescription>
        <p>{text(props.message)}</p>
        <div className="mt-2 flex gap-2">
          {props.action && <Button size="sm" variant="outline">{text(props.action)}</Button>}
          {flag(props.dismissible) && <Button size="sm" variant="ghost" onClick={() => setShown(false)}>Dismiss</Button>}
        </div>
      </AlertDescription>
    </Alert>
  )
}

// On its own the notice is shown with a stand-in field it describes; on a page it sits by the item the page puts it next to.
export function InlineNotice({ props, inPage }: SlotProps) {
  const kind = text(props.kind, 'info') as 'info' | 'warning' | 'error'
  const Icon = KIND_ICON[kind] ?? Info
  return (
    <div className="flex max-w-sm flex-col gap-2">
      {!inPage && <Label htmlFor="notice-field">Renews on</Label>}
      {!inPage && <Input id="notice-field" defaultValue="2027-02-01" aria-describedby="notice" aria-invalid={kind === 'error'} />}
      <Alert id="notice" variant={kind === 'error' ? 'destructive' : 'default'} role={kind === 'error' ? 'alert' : 'status'} className="py-2">
        <Icon role="img" aria-label={KIND_WORD[kind]} />
        <AlertDescription>{text(props.message)} {text(props.fix)}</AlertDescription>
      </Alert>
    </div>
  )
}

export function FilterRail({ props, state }: SlotProps) {
  const facets = list(props.facets)
  const [on, setOn] = useState<string[]>(state === 'selected' ? list(props.applied).map((a) => `${text(a.facet)}:${text(a.value)}`) : [])
  if (state === 'empty' || !facets.length) return <p className="text-muted-foreground">No filters for this list.</p>
  const label = (key: string) => {
    const [f, v] = key.split(':')
    return text(list(facets.find((x) => x.id === f)?.options).find((o) => o.value === v)?.label)
  }
  return (
    <aside className="flex max-w-xs flex-col gap-4" aria-label="Filters">
      {on.length > 0 && <div className="flex flex-wrap gap-2">{on.map((k) => <Badge key={k} variant="secondary">{label(k)}</Badge>)}</div>}
      <p className="text-sm text-muted-foreground" aria-live="polite">{on.length ? `${on.length} ${on.length === 1 ? 'filter' : 'filters'} on` : 'No filters on'}</p>
      {facets.map((f, i) => (
        <Fragment key={text(f.id)}>
          {i > 0 && <Separator />}
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-medium">{text(f.label)}</legend>
            {list(f.options).map((o) => {
              const key = `${text(f.id)}:${text(o.value)}`
              return (
                <div key={key} className="flex items-center gap-2">
                  <Checkbox id={key} checked={on.includes(key)} onCheckedChange={(c) => setOn((x) => (c === true ? [...x, key] : x.filter((y) => y !== key)))} />
                  <Label htmlFor={key} className="font-normal">{text(o.label)}{o.count !== undefined && <span className="text-muted-foreground"> ({num(o.count)})</span>}</Label>
                </div>
              )
            })}
          </fieldset>
        </Fragment>
      ))}
      {props.clear && <Button variant="ghost" size="sm" className="self-start" disabled={!on.length} onClick={() => setOn([])}>{text(props.clear)}</Button>}
    </aside>
  )
}

export function DataTableSlot({ props, state, render }: SlotProps) {
  const columns = columnsOf(props.columns)
  const rows = list(props.rows)
  const { sorted, head } = useSort(state === 'many' ? many(rows) : rows)
  const other = tableState(state, render)
  return (
    <div className="flex flex-col gap-3">
      {errorNote(state)}
      {state === 'many' && <Input className="max-w-xs" aria-label="Find an account" placeholder="Find an account" />}
      {other ?? (
        <Table>
          <TableCaption className="caption-top text-left text-base font-semibold text-foreground">{text(props.title)}</TableCaption>
          <Heads columns={columns} head={head} />
          <TableBody>
            {sorted.map((r) => (
              <TableRow key={text(r.id)}>
                {columns.map((c, i) => <TableCell key={c.key} className={endClass(c)}>{i === 0 && props.open ? <Button variant="link" className="h-auto p-0">{cell(r, c.key)}</Button> : show(r, c)}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

export function ExpandableTable({ props, state, render }: SlotProps) {
  const columns = columnsOf(props.columns)
  const rows = list(props.rows)
  const { sorted, head } = useSort(state === 'many' ? many(rows) : rows)
  const [open, setOpen] = useState<string[]>(state === 'expanded' ? [text(rows[1]?.id)] : [])
  const other = tableState(state, render)
  return (
    <div className="flex flex-col gap-3">
      {errorNote(state)}
      {other ?? (
        <Table>
          <TableCaption className="caption-top text-left text-base font-semibold text-foreground">{text(props.title)}</TableCaption>
          <Heads columns={columns} head={head} lead={<TableHead className="w-10"><span className="sr-only">Details</span></TableHead>} />
          {sorted.map((r) => {
            const id = text(r.id)
            const isOpen = open.includes(id)
            return (
              <Collapsible key={id} asChild open={isOpen} onOpenChange={(o) => setOpen((x) => (o ? [...x, id] : x.filter((y) => y !== id)))}>
                <TableBody>
                  <TableRow>
                    <TableCell>
                      <CollapsibleTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={`Show details for ${cell(r, columns[0]?.key ?? 'id')}`}>{isOpen ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}</Button>
                      </CollapsibleTrigger>
                    </TableCell>
                    {columns.map((c) => <TableCell key={c.key} className={endClass(c)}>{show(r, c)}</TableCell>)}
                  </TableRow>
                  <CollapsibleContent asChild>
                    <TableRow className="bg-muted/50 hover:bg-muted/50"><TableCell colSpan={columns.length + 1} className="whitespace-normal">{cell(r, text(props.detailKey))}</TableCell></TableRow>
                  </CollapsibleContent>
                </TableBody>
              </Collapsible>
            )
          })}
        </Table>
      )}
    </div>
  )
}

export function BulkActionTable({ props, state, render }: SlotProps) {
  const columns = columnsOf(props.columns)
  const rows = list(props.rows)
  const { sorted, head } = useSort(state === 'many' ? many(rows) : rows)
  const [chosen, setChosen] = useState<string[]>(state === 'selected' ? rows.slice(1, 4).map((r) => text(r.id)) : [])
  const all = chosen.length === sorted.length && sorted.length > 0
  const other = tableState(state, render)
  return (
    <div className="flex flex-col gap-3">
      {errorNote(state)}
      <div className="flex min-h-10 flex-wrap items-center gap-2 rounded-lg border bg-muted px-3 py-2">
        <p className="mr-auto text-sm" aria-live="polite">{chosen.length ? `${chosen.length} selected` : 'Choose rows to act on them.'}</p>
        {chosen.length > 0 && list(props.bulkActions).map((a) => <Button key={text(a.label)} size="sm" variant={a.intent === 'danger' ? 'destructive' : 'default'}>{text(a.label)}</Button>)}
        {chosen.length > 0 && <Button size="sm" variant="ghost" onClick={() => setChosen([])}>Cancel</Button>}
      </div>
      {other ?? (
        <Table>
          <TableCaption className="caption-top text-left text-base font-semibold text-foreground">{text(props.title)}</TableCaption>
          <Heads columns={columns} head={head} lead={<TableHead className="w-10"><Checkbox aria-label="Select all rows" checked={all ? true : chosen.length ? 'indeterminate' : false} onCheckedChange={() => setChosen(all ? [] : sorted.map((r) => text(r.id)))} /></TableHead>} />
          <TableBody>
            {sorted.map((r) => {
              const id = text(r.id)
              const on = chosen.includes(id)
              return (
                <TableRow key={id} data-state={on ? 'selected' : undefined}>
                  <TableCell><Checkbox aria-label={`Select ${cell(r, columns[0]?.key ?? 'id')}`} checked={on} onCheckedChange={() => setChosen((x) => (on ? x.filter((y) => y !== id) : [...x, id]))} /></TableCell>
                  {columns.map((c) => <TableCell key={c.key} className={endClass(c)}>{show(r, c)}</TableCell>)}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

const TONE = { neutral: 'outline', info: 'secondary', success: 'secondary', warning: 'secondary', error: 'destructive' } as const

export function StatusCardGrid({ props, state, render }: SlotProps) {
  if (state === 'loading') return render({ slot: 'loading-skeleton', props: { shape: 'cards', rows: 4 } }, 'loading')
  if (state === 'empty') return render({ slot: 'empty-state', props: { title: STATE_TEXT.empty.title, message: STATE_TEXT.empty.message } }, 'default')
  const cards = list(props.cards)
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {(state === 'many' ? many(cards, 2) : cards).map((c) => (
        <li key={text(c.id)}>
          <Card className="relative h-full transition-colors hover:bg-accent/50">
            <CardHeader>
              <CardTitle><h3><a href="#" className="after:absolute after:inset-0 focus-visible:outline-none" onClick={(e) => e.preventDefault()}>{text(c.title)}</a></h3></CardTitle>
              {c.meta && <CardDescription>{text(c.meta)}</CardDescription>}
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-2">
              {c.status && <Badge variant={TONE[(text(c.statusKind, 'neutral') as keyof typeof TONE)] ?? 'outline'}>{text(c.status)}</Badge>}
              {c.description && <p className="text-sm">{text(c.description)}</p>}
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  )
}

export function StepCard({ props }: SlotProps) {
  const ask = flag(props.needsAnswer)
  const actions = list(props.actions)
  return (
    <ol>
      <li>
        <Card className={ask ? 'border-amber-500 bg-amber-50' : undefined}>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                {props.number !== undefined && <span aria-hidden="true" className="flex size-6 flex-none items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{num(props.number)}</span>}
                <div className="flex flex-col gap-1">
                  <p className="text-sm">{text(props.text)}</p>
                  {props.source && <p className="text-xs text-muted-foreground">{text(props.source)}</p>}
                </div>
              </div>
              {props.status && <Badge variant={TONE[(text(props.statusKind, 'neutral') as keyof typeof TONE)] ?? 'outline'}>{text(props.status)}</Badge>}
            </div>
            {ask && actions.length > 0 && (
              <div className="flex flex-wrap gap-2 pl-9">
                {actions.map((a, i) => <Button key={text(a.id)} size="sm" variant={i === 0 ? 'default' : 'outline'}>{text(a.label)}</Button>)}
              </div>
            )}
          </CardContent>
        </Card>
      </li>
    </ol>
  )
}

export function SideNavSlot({ props }: SlotProps) {
  const link = (i: Record<string, PropValue>) => (
    <li key={text(i.id)}>
      <Button variant="ghost" asChild className={flag(i.current) ? 'w-full justify-start bg-accent' : 'w-full justify-start'}>
        <a href="#" aria-current={flag(i.current) ? 'page' : undefined} onClick={(e) => e.preventDefault()}>{text(i.label)}</a>
      </Button>
    </li>
  )
  return (
    <nav aria-label={text(props.label, 'Sections')} className="flex max-w-64 flex-col gap-6">
      {props.title && <p className="px-3 font-medium">{text(props.title)}</p>}
      <ul className="flex flex-col gap-1">{list(props.items).map(link)}</ul>
      {list(props.groups).map((g) => (
        <div key={text(g.label)} className="flex flex-col gap-1">
          <p className="px-3 text-xs text-muted-foreground">{text(g.label)}</p>
          <ul className="flex flex-col gap-1">{list(g.items).map(link)}</ul>
        </div>
      ))}
    </nav>
  )
}

const TREND = { up: 'Up', down: 'Down', flat: 'No change' } as const

export function KeyFigures({ props, state }: SlotProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {list(props.figures).map((f) => (
        <Card key={text(f.label)}>
          <CardHeader>
            <CardDescription>{text(f.label)}</CardDescription>
            {state === 'loading' ? <Skeleton className="h-9 w-16" /> : <p className="text-3xl font-semibold tabular-nums">{text(f.value)}</p>}
          </CardHeader>
          {state !== 'loading' && historyOf(f.history).length > 1 && <CardContent><Sparkline values={historyOf(f.history)} /></CardContent>}
          {state !== 'loading' && f.change && <CardContent className="text-sm text-muted-foreground">{f.trend ? `${TREND[text(f.trend) as keyof typeof TREND]}: ` : ''}{text(f.change)}</CardContent>}
        </Card>
      ))}
    </div>
  )
}

export function ChoiceCards({ props, state }: SlotProps) {
  const [value, setValue] = useState(state === 'selected' || state === 'disabled' ? text(props.selected) : '')
  return (
    <div className="flex flex-col gap-3">
      <p id="choice-label" className="font-medium">{text(props.label)}</p>
      <RadioGroup aria-labelledby="choice-label" value={value} onValueChange={setValue} disabled={state === 'disabled'} className="grid gap-3 sm:grid-cols-3">
        {list(props.options).map((o) => (
          <Label key={text(o.id)} htmlFor={`choice-${text(o.id)}`} className="flex cursor-pointer items-start gap-3 rounded-lg border p-4 font-normal has-[[data-state=checked]]:border-primary has-[[data-disabled]]:cursor-not-allowed has-[[data-disabled]]:opacity-60">
            <RadioGroupItem id={`choice-${text(o.id)}`} value={text(o.id)} className="mt-0.5" />
            <span className="flex flex-col gap-1"><span className="font-medium">{text(o.title)}</span>{o.description && <span className="text-sm text-muted-foreground">{text(o.description)}</span>}</span>
          </Label>
        ))}
      </RadioGroup>
    </div>
  )
}

export function FilterBar({ props, state }: SlotProps) {
  return (
    <div className="flex flex-wrap items-end gap-4" role="group" aria-label="Search and filters">
      <div className="flex min-w-0 flex-[2_1_14rem] flex-col gap-2">
        <Label htmlFor="filter-bar-search">{text(props.search)}</Label>
        <Input id="filter-bar-search" type="search" />
      </div>
      {list(props.filters).map((f) => {
        const options = list(f.options)
        return (
          <div key={`${text(f.id)}-${state}`} className="flex min-w-0 flex-[1_1_10rem] flex-col gap-2">
            <Label htmlFor={`filter-bar-${text(f.id)}`}>{text(f.label)}</Label>
            <Select defaultValue={state === 'selected' ? text(options[0]?.value) : undefined}>
              <SelectTrigger id={`filter-bar-${text(f.id)}`} className="w-full"><SelectValue placeholder="All" /></SelectTrigger>
              <SelectContent>{options.map((o) => <SelectItem key={text(o.value)} value={text(o.value)}>{text(o.label)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )
      })}
    </div>
  )
}

export function CollapsibleCard({ props, state, nested, render }: SlotProps) {
  return (
    <Collapsible key={state} defaultOpen={state === 'open'}>
      <Card>
        <CardHeader>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" className="h-auto w-full justify-between p-0 text-left">
              <span className="flex flex-col gap-1">
                <CardTitle>{text(props.title)}</CardTitle>
                <CardDescription>{text(props.summary)}</CardDescription>
              </span>
              <ChevronDown aria-hidden />
            </Button>
          </CollapsibleTrigger>
        </CardHeader>
        <CollapsibleContent>
          <CardContent>{nested?.map((c, i) => <Fragment key={i}>{render(c, 'default')}</Fragment>)}</CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}

export function FormDialog({ props, state, inPage }: SlotProps) {
  const [open, setOpen] = useState(state !== 'closed')
  if (inPage && state === 'closed') return null
  const dialog = (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{text(props.title)}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4">
          {list(props.fields).map((f) => (
            <div key={text(f.name)} className="flex flex-col gap-2">
              <Label htmlFor={`form-dialog-${text(f.name)}`}>{text(f.label)}</Label>
              {f.kind === 'textarea' ? <Textarea id={`form-dialog-${text(f.name)}`} /> : <Input id={`form-dialog-${text(f.name)}`} />}
              {f.help && <p className="text-sm text-muted-foreground">{text(f.help)}</p>}
            </div>
          ))}
          {state === 'error' && <Alert variant="destructive"><AlertDescription>{text(props.error, STATE_TEXT.error)}</AlertDescription></Alert>}
        </div>
        <SheetFooter>
          <Button disabled={state === 'saving'}>{state === 'saving' ? STATE_TEXT.saving : text(props.submit)}</Button>
          <Button variant="outline" onClick={() => setOpen(false)}>{text(props.cancel, 'Cancel')}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
  if (inPage) return dialog
  return (
    <div className="min-h-[34rem]">
      <p className="text-muted-foreground">The page stays behind the panel.</p>
      {!open && <Button variant="outline" className="mt-4" onClick={() => setOpen(true)}>{text(props.title)}</Button>}
      {dialog}
    </div>
  )
}

export function ConfirmDialog({ props, state, inPage }: SlotProps) {
  const [open, setOpen] = useState(state !== 'closed')
  const saving = state === 'saving'
  if (inPage && state === 'closed') return null
  const dialog = (
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{text(props.title)}</AlertDialogTitle>
            <AlertDialogDescription>{text(props.message)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{text(props.cancel, 'Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant={flag(props.danger) ? 'destructive' : 'default'} disabled={saving} onClick={(e) => e.preventDefault()}>{saving ? STATE_TEXT.saving : text(props.confirm)}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
  )
  if (inPage) return dialog
  return (
    <div className="min-h-[34rem]">
      <p className="text-muted-foreground">The page stays behind the dialog.</p>
      {!open && <Button variant="outline" className="mt-4" onClick={() => setOpen(true)}>{text(props.confirm)}</Button>}
      {dialog}
    </div>
  )
}

const STEP_WORD = { todo: 'To do', current: 'Current', done: 'Done', error: 'Needs a fix' } as const

export function SetupWizard({ props, state, nested, render }: SlotProps) {
  const steps = list(props.steps)
  const current = state === 'done' ? steps.length - 1 : Math.max(0, steps.findIndex((s) => s.status === 'current'))
  const statusOf = (s: Row, i: number): keyof typeof STEP_WORD => (state === 'done' ? 'done' : state === 'error' && i === current ? 'error' : (text(s.status, 'todo') as keyof typeof STEP_WORD))
  const done = steps.filter((s, i) => statusOf(s, i) === 'done').length
  return (
    <div className="grid gap-8 sm:grid-cols-[14rem_1fr]">
      <ol className="flex flex-col gap-3">
        {steps.map((s, i) => {
          const st = statusOf(s, i)
          return (
            <li key={text(s.id)} aria-current={i === current && state !== 'done' ? 'step' : undefined} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 aria-[current=step]:bg-accent">
              <span className="text-sm">{text(s.title)}</span>
              <Badge variant={st === 'error' ? 'destructive' : st === 'done' ? 'secondary' : 'outline'}>{STEP_WORD[st]}</Badge>
            </li>
          )
        })}
      </ol>
      <section className="flex flex-col gap-4" aria-labelledby="step-title">
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">Step {current + 1} of {steps.length}</p>
          <Progress value={(done / Math.max(1, steps.length)) * 100} aria-label={`${done} of ${steps.length} steps done`} />
        </div>
        <h2 id="step-title" className="text-lg font-semibold" tabIndex={-1}>{state === 'done' ? 'All set' : text(steps[current]?.title)}</h2>
        {state === 'done' ? <p>Your CRM is connected and the health fields are mapped.</p> : nested?.map((c, i) => <Fragment key={i}>{render(c, 'selected')}</Fragment>)}
        {state === 'error' && <Alert variant="destructive"><CircleAlert aria-hidden /><AlertTitle>This step needs a fix</AlertTitle><AlertDescription>{STATE_TEXT.error}</AlertDescription></Alert>}
        {state !== 'done' && (
          <div className="flex gap-2">
            {props.back && <Button variant="outline" disabled={current === 0}>{text(props.back)}</Button>}
            {props.next && <Button disabled={state === 'saving'}>{state === 'saving' ? STATE_TEXT.saving : text(props.next)}</Button>}
          </div>
        )}
      </section>
    </div>
  )
}

export function FormSection({ props, state }: SlotProps) {
  const off = state === 'disabled' || state === 'saving'
  return (
    <form className="flex max-w-lg flex-col gap-4" onSubmit={(e) => e.preventDefault()}>
      <fieldset className="flex flex-col gap-4" disabled={off}>
        <legend className="text-lg font-semibold">{text(props.title)}</legend>
        {props.description && <p className="-mt-2 text-sm text-muted-foreground">{text(props.description)}</p>}
        {list(props.fields).map((f) => {
          const id = `field-${text(f.name)}`
          const label = `${text(f.label)}${flag(f.required) ? ' (required)' : ''}`
          const invalid = state === 'error' && !!f.error
          const help = text(f.help) ? `${id}-help` : undefined
          const err = invalid ? `${id}-error` : undefined
          const described = [help, err].filter(Boolean).join(' ') || undefined
          const notes = (
            <>
              {help && <p id={help} className="text-sm text-muted-foreground">{text(f.help)}</p>}
              {err && <p id={err} className="text-sm text-destructive">{text(f.error)}</p>}
            </>
          )
          if (f.kind === 'checkbox') {
            return <div key={id} className="flex flex-col gap-1"><div className="flex items-center gap-2"><Checkbox id={id} disabled={off} aria-describedby={described} /><Label htmlFor={id} className="font-normal">{label}</Label></div>{notes}</div>
          }
          const control =
            f.kind === 'textarea' ? <Textarea id={id} aria-invalid={invalid} aria-describedby={described} />
            : f.kind === 'select' ? (
              <Select disabled={off}>
                <SelectTrigger id={id} className="w-full" aria-invalid={invalid} aria-describedby={described}><SelectValue placeholder="Choose…" /></SelectTrigger>
                <SelectContent><SelectItem value="starter">Starter</SelectItem><SelectItem value="growth">Growth</SelectItem></SelectContent>
              </Select>
            )
            : <Input id={id} type={f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : 'text'} aria-invalid={invalid} aria-describedby={described} defaultValue={f.kind === 'number' ? 25 : undefined} />
          return <div key={id} className="flex flex-col gap-2"><Label htmlFor={id}>{label}</Label>{control}{notes}</div>
        })}
        {props.submit && <Button type="submit" className="self-start">{state === 'saving' ? STATE_TEXT.saving : text(props.submit)}</Button>}
      </fieldset>
    </form>
  )
}

export function EmptyState({ props }: SlotProps) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <h2 className="text-lg font-semibold">{text(props.title)}</h2>
      <p className="max-w-md text-muted-foreground">{text(props.message)}</p>
      {props.action && <Button className="mt-2">{text(props.action)}</Button>}
    </div>
  )
}

export function LoadingSkeleton({ props }: SlotProps) {
  const rows = num(props.rows, 5)
  const shape = text(props.shape, 'table')
  const bar = 'motion-reduce:animate-none'
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">{STATE_TEXT.loading}</span>
      <div aria-hidden className="flex flex-col gap-3">
        {shape === 'table' && <><Skeleton className={`h-8 w-full ${bar}`} />{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={`h-10 w-full ${bar}`} />)}</>}
        {shape === 'cards' && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={`h-32 ${bar}`} />)}</div>}
        {shape === 'panel' && <><Skeleton className={`h-6 w-1/3 ${bar}`} />{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={`h-4 w-full ${bar}`} />)}</>}
        {shape === 'form' && Array.from({ length: rows }, (_, i) => <div key={i} className="flex flex-col gap-2"><Skeleton className={`h-4 w-24 ${bar}`} /><Skeleton className={`h-9 w-full ${bar}`} /></div>)}
      </div>
    </div>
  )
}

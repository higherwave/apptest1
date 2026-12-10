import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import {
  Alert, AlertDescription, AlertTitle, Button, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, ChartContainer, ChartLegend,
  ChartLegendContent, ChartTooltip, ChartTooltipContent, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList,
  TabsTrigger,
} from '@/components/ui'
import { num, text } from '../protocol'
import { CHART_TEXT, asOfText, capitalise, heading, partsOf, rowsOf, seriesOf, sortRows, trendWords, valueAxis, type ChartRow, type Series } from '../charts'
import type { SlotProps } from './slots'

// The chart slots drawn with the starter's chart.tsx (shadcn's own) around Recharts, following the starter's mappings: a Card with the
// title, summary and as-of line, Chart | Table tabs, and the empty, loading and error states in place of the plot. Series take
// --chart-1 to --chart-8 in order (the draft's values, as they are typed); Recharts' accessibility layer opens tooltips from the keyboard.

type Config = ComponentProps<typeof ChartContainer>['config']
// A series key may not be a CSS-safe name, so the config (and so the --color-* variables) uses s1, s2... in order.
const configOf = (series: Series[]): Config => Object.fromEntries(series.map((s, i) => [`s${i + 1}`, { label: s.name, color: `var(--chart-${i + 1})` }]))
const keyed = (rows: ChartRow[], series: Series[]) => rows.map((r) => ({ ...r, ...Object.fromEntries(series.map((s, i) => [`s${i + 1}`, num(r[s.key])])) }))

function ChartCard({ props, state, label, labelName, rows, series, tools, plot }: SlotProps & { label: string; labelName: string; rows: ChartRow[]; series: Series[]; tools?: ReactNode; plot: ReactNode }) {
  const id = useId()
  const units = text(props.units)
  const asOf = asOfText(props.asOf)
  const body = state === 'loading' ? <Skeleton className="h-72 w-full" />
    : state === 'error' ? <Alert variant="destructive"><AlertTitle>{CHART_TEXT.errorTitle}</AlertTitle><AlertDescription>{CHART_TEXT.errorBody}</AlertDescription></Alert>
    : state === 'empty' || rows.length === 0 ? <p className="text-sm text-muted-foreground">{CHART_TEXT.empty}</p>
    : null
  return (
    <Card aria-labelledby={`${id}-title`}>
      <CardHeader>
        <CardTitle id={`${id}-title`} className="text-lg">{text(props.title)}</CardTitle>
        <CardDescription id={`${id}-summary`}>{text(props.summary)}</CardDescription>
      </CardHeader>
      <CardContent>
        {body ?? (
          <Tabs defaultValue="chart" className="gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <TabsList aria-label="Show as" data-testid="chart-view"><TabsTrigger value="chart">Chart</TabsTrigger><TabsTrigger value="table">Table</TabsTrigger></TabsList>
              {tools}
            </div>
            <TabsContent value="chart">
              <figure aria-labelledby={`${id}-title`} aria-describedby={`${id}-summary`} data-testid="chart-plot">{plot}</figure>
            </TabsContent>
            <TabsContent value="table">
              <Table aria-label={`${text(props.title)}, as a table`} data-testid="chart-table">
                <TableHeader><TableRow><TableHead>{labelName}</TableHead>{series.map((s) => <TableHead key={s.key} className="text-right">{heading(s.name, s.units ?? units)}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={text(r[label])}>
                      <TableCell>{text(r[label])}</TableCell>
                      {series.map((s) => <TableCell key={s.key} className="text-right tabular-nums">{num(r[s.key])}</TableCell>)}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
      {asOf && <CardFooter className="text-sm text-muted-foreground">{asOf}</CardFooter>}
    </Card>
  )
}

const tooltip = (units: string) => <ChartTooltip content={<ChartTooltipContent labelFormatter={(l) => `${String(l)} · ${units}`} />} />

export function TrendOverTime(p: SlotProps) {
  const { props } = p
  const series = seriesOf(props.series)
  const rows = rowsOf(props.rows, series, props.series)
  const x = text(props.x)
  const units = text(props.units)
  const target = typeof props.target === 'number' ? props.target : null
  const axis = valueAxis(rows, series, { zero: false, target })
  const plot = (
    <ChartContainer config={configOf(series)} className="aspect-auto h-72 w-full">
      <LineChart data={keyed(rows, series)} margin={{ top: 16, left: 8, right: 16 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey={x} tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis tickLine={false} axisLine={false} width={40} domain={axis.domain} ticks={axis.ticks} label={{ value: capitalise(units), angle: -90, position: 'insideLeft' }} />
        {tooltip(units)}
        <ChartLegend content={<ChartLegendContent />} itemSorter={null} />
        {target !== null && <ReferenceLine y={target} stroke="var(--foreground)" strokeDasharray="4 4" label={{ value: text(props.targetLabel, `Target ${target}`), position: 'insideTopLeft', fill: 'var(--foreground)' }} />}
        {series.map((s, i) => <Line key={s.key} dataKey={`s${i + 1}`} name={s.name} type="monotone" stroke={`var(--color-s${i + 1})`} strokeWidth={2} dot={{ r: 4 }} />)}
      </LineChart>
    </ChartContainer>
  )
  return <ChartCard {...p} label={x} labelName={capitalise(x)} rows={rows} series={series} plot={plot} />
}

export function CompareCategories(p: SlotProps) {
  const { props } = p
  const series = seriesOf(props.series)
  const category = text(props.category)
  const units = text(props.units)
  const [by, setBy] = useState<'value' | 'name'>(props.sort === 'name' ? 'name' : 'value')
  const rows = sortRows(rowsOf(props.rows, series, props.series), category, series, by)
  const axis = valueAxis(rows, series, { zero: true })
  const plot = (
    <ChartContainer config={configOf(series)} className="aspect-auto h-72 w-full">
      <BarChart data={keyed(rows, series)} margin={{ top: 16, left: 8, right: 16 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey={category} tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis tickLine={false} axisLine={false} width={40} domain={axis.domain} ticks={axis.ticks} label={{ value: capitalise(units), angle: -90, position: 'insideLeft' }} />
        {tooltip(units)}
        <ChartLegend content={<ChartLegendContent />} itemSorter={null} />
        {series.map((s, i) => <Bar key={s.key} dataKey={`s${i + 1}`} name={s.name} fill={`var(--color-s${i + 1})`} radius={[4, 4, 0, 0]} />)}
      </BarChart>
    </ChartContainer>
  )
  const tools = (
    <div className="flex items-center gap-2">
      <p className="text-sm text-muted-foreground" data-testid="chart-sort">Sorted by {by}</p>
      <Button variant="ghost" size="sm" onClick={() => setBy(by === 'value' ? 'name' : 'value')}>Sort by {by === 'value' ? 'name' : 'value'}</Button>
    </div>
  )
  return <ChartCard {...p} label={category} labelName={capitalise(category)} rows={rows} series={series} tools={tools} plot={plot} />
}

export function PartOfWhole(p: SlotProps) {
  const { props } = p
  const series = seriesOf(props.series).slice(0, 1)
  const category = text(props.category)
  const units = text(props.units)
  const parts = partsOf(rowsOf(props.rows, series, props.series), category, series[0]?.key ?? '', text(props.status))
  const rows: ChartRow[] = parts.map((x) => ({ [category]: x.name, value: x.value, share: x.share }))
  const tableSeries: Series[] = [{ key: 'value', name: series[0]?.name ?? capitalise(units) }, { key: 'share', name: 'Share', units: '%' }]
  // A part's colour: its status colour when the parts are statuses, else --chart-1, --chart-2... in order.
  const config: Config = Object.fromEntries(parts.map((x, i) => [`p${i + 1}`, { label: x.name, color: x.status ? `var(--status-${x.status})` : `var(--chart-${i + 1})` }]))
  const data = parts.map((x, i) => ({ part: `p${i + 1}`, name: x.name, value: x.value, share: x.share }))
  const plot = (
    <ChartContainer config={config} className="mx-auto aspect-auto h-72 w-full">
      <PieChart>
        <ChartTooltip content={<ChartTooltipContent nameKey="part" hideLabel formatter={(v, _n, item) => `${(item.payload as { name: string }).name}: ${String(v)} ${units} (${(item.payload as { share: number }).share}%)`} />} />
        <Pie data={data} dataKey="value" nameKey="part" innerRadius="55%" outerRadius="85%" stroke="var(--background)" strokeWidth={2} label={({ payload }) => `${(payload as { share: number }).share}%`}>
          {data.map((d) => <Cell key={d.part} fill={`var(--color-${d.part})`} />)}
        </Pie>
        <ChartLegend content={<ChartLegendContent nameKey="part" />} itemSorter={null} />
      </PieChart>
    </ChartContainer>
  )
  return <ChartCard {...p} label={category} labelName={capitalise(category)} rows={rows} series={tableSeries} plot={plot} />
}

/** A small line of recent values in --chart-1: decoration (aria-hidden), what it shows is said beside it. */
export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  return (
    <div aria-hidden="true">
      <ChartContainer config={{ v: { label: 'Recent values', color: 'var(--chart-1)' } }} className="aspect-auto h-6 w-24">
        <LineChart data={values.map((v) => ({ v }))} margin={{ top: 2, bottom: 2, left: 2, right: 2 }} accessibilityLayer={false}>
          <YAxis hide domain={['dataMin', 'dataMax']} />
          <Line dataKey="v" type="linear" stroke="var(--color-v)" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ChartContainer>
    </div>
  )
}

/** A table cell for a trend column: the small line, then the latest value and its direction in words. */
export function TrendCell({ values }: { values: number[] }) {
  return <span className="inline-flex items-center gap-2"><Sparkline values={values} /><span className="tabular-nums">{trendWords(values)}</span></span>
}

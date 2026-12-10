import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import { Button, ContentSwitcher, InlineNotification, SkeletonPlaceholder, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@carbon/react'
import { ChartTheme, DonutChart, GroupedBarChart, LineChart, ScaleTypes, SimpleBarChart } from '@carbon/charts-react'
import { num, text } from '../protocol'
import { CHART_TEXT, asOfText, capitalise, heading, longForm, partsOf, rowsOf, seriesOf, sortRows, sparkPoints, trendWords, valueAxis, type ChartRow, type Series } from '../charts'
import type { SlotProps } from './slots'
import styles from './Preview.module.scss'

// The chart slots drawn with Carbon Charts (@carbon/charts-react), following the Carbon mappings: our own title, summary and as-of line,
// a Chart | Table switch, and the empty, loading and error states in place of the plot. Series take the chart tokens in order through
// color.scale (the draft's chart-1 to chart-8 values, given by main.tsx through ChartColours; their defaults are Carbon's categorical order),
// rather than the palette Carbon Charts would pick for the number of series. Carbon Charts writes colours as SVG attributes, where a CSS
// variable does not work, so the values themselves are passed. Its legend toggles series; its tooltips open on hover.

function ChartFrame({ props, state, label, labelName, rows, series, tools, plot }: SlotProps & { label: string; labelName: string; rows: ChartRow[]; series: Series[]; tools?: ReactNode; plot: ReactNode }) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const id = useId()
  const units = text(props.units)
  const asOf = asOfText(props.asOf)
  return (
    <section className={styles.step} aria-labelledby={`${id}-title`}>
      <div className={styles.between}>
        <div className={styles.step}>
          <h2 id={`${id}-title`} className={styles.heading}>{text(props.title)}</h2>
          <p id={`${id}-summary`} className={styles.body}>{text(props.summary)}</p>
          {asOf && <p className={styles.muted}>{asOf}</p>}
        </div>
        {state === 'default' && (
          <div className={styles.row}>
            {tools}
            <ContentSwitcher size="sm" className={styles.viewSwitch} selectedIndex={view === 'chart' ? 0 : 1} onChange={({ index }) => setView(index === 0 ? 'chart' : 'table')} data-testid="chart-view">
              <Switch name="chart" text="Chart" />
              <Switch name="table" text="Table" />
            </ContentSwitcher>
          </div>
        )}
      </div>
      {state === 'loading' ? <SkeletonPlaceholder className={styles.plot} />
        : state === 'error' ? <InlineNotification kind="error" lowContrast hideCloseButton title={CHART_TEXT.errorTitle} subtitle={CHART_TEXT.errorBody} />
        : state === 'empty' || rows.length === 0 ? <p className={styles.muted}>{CHART_TEXT.empty}</p>
        : view === 'table' ? (
          <TableContainer>
            <Table aria-label={`${text(props.title)}, as a table`} data-testid="chart-table">
              <TableHead><TableRow><TableHeader>{labelName}</TableHeader>{series.map((s) => <TableHeader key={s.key} className={styles.end}>{heading(s.name, s.units ?? units)}</TableHeader>)}</TableRow></TableHead>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={text(r[label])}>
                    <TableCell>{text(r[label])}</TableCell>
                    {series.map((s) => <TableCell key={s.key} className={styles.end}>{num(r[s.key])}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )
        : <figure className={styles.plot} aria-labelledby={`${id}-title`} aria-describedby={`${id}-summary`} data-testid="chart-plot">{plot}</figure>}
    </section>
  )
}

/** The draft's chart colour values (chart-1 ...), from the message Harmonic sends. Without them Carbon Charts keeps its own palette. */
export const ChartColours = createContext<Record<string, string>>({})
const useColours = (series: Series[]) => {
  const values = useContext(ChartColours)
  const pairs = series.map((s, i) => [s.name, values[`chart-${i + 1}`]] as const).filter(([, v]) => !!v)
  return pairs.length === series.length ? { scale: Object.fromEntries(pairs) } : {}
}

const common = (units: string, labelName: string, color: ReturnType<typeof useColours>) => ({
  theme: ChartTheme.WHITE,
  color,
  height: '20rem',
  toolbar: { enabled: false },
  legend: { clickable: true },
  tooltip: { valueFormatter: (v: unknown) => `${String(v)} ${units}` },
  axes: {
    bottom: { mapsTo: 'key', scaleType: ScaleTypes.LABELS, title: labelName },
  },
})

export function TrendOverTime(p: SlotProps) {
  const { props } = p
  const series = seriesOf(props.series)
  const rows = rowsOf(props.rows, series, props.series)
  const x = text(props.x)
  const units = text(props.units)
  const labelName = capitalise(x)
  const target = typeof props.target === 'number' ? props.target : null
  const base = common(units, labelName, useColours(series))
  const axis = valueAxis(rows, series, { zero: false, target })
  const options = {
    ...base,
    curve: 'curveMonotoneX',
    points: { radius: 4 },
    axes: {
      ...base.axes,
      left: {
        mapsTo: 'value', scaleType: ScaleTypes.LINEAR, title: capitalise(units), includeZero: false, domain: axis.domain, ticks: { values: axis.ticks },
        ...(target !== null ? { thresholds: [{ value: target, label: text(props.targetLabel, `Target ${target}`) }] } : {}),
      },
    },
  }
  return <ChartFrame {...p} label={x} labelName={labelName} rows={rows} series={series} plot={<LineChart data={longForm(rows, x, series)} options={options} />} />
}

export function CompareCategories(p: SlotProps) {
  const { props } = p
  const series = seriesOf(props.series)
  const category = text(props.category)
  const units = text(props.units)
  const labelName = capitalise(category)
  const [by, setBy] = useState<'value' | 'name'>(props.sort === 'name' ? 'name' : 'value')
  const rows = sortRows(rowsOf(props.rows, series, props.series), category, series, by)
  const base = common(units, labelName, useColours(series))
  const axis = valueAxis(rows, series, { zero: true })
  const options = { ...base, axes: { ...base.axes, left: { mapsTo: 'value', scaleType: ScaleTypes.LINEAR, title: capitalise(units), includeZero: true, domain: axis.domain, ticks: { values: axis.ticks } } } }
  const data = longForm(rows, category, series)
  const tools = (
    <>
      <p className={styles.muted} data-testid="chart-sort">Sorted by {by}</p>
      <Button kind="ghost" size="sm" onClick={() => setBy(by === 'value' ? 'name' : 'value')}>Sort by {by === 'value' ? 'name' : 'value'}</Button>
    </>
  )
  return (
    <ChartFrame {...p} label={category} labelName={labelName} rows={rows} series={series} tools={tools}
      plot={series.length > 1 ? <GroupedBarChart key={by} data={data} options={options} /> : <SimpleBarChart key={by} data={data} options={options} />} />
  )
}

export function PartOfWhole(p: SlotProps) {
  const { props } = p
  const values = useContext(ChartColours)
  const series = seriesOf(props.series).slice(0, 1)
  const category = text(props.category)
  const units = text(props.units)
  const parts = partsOf(rowsOf(props.rows, series, props.series), category, series[0]?.key ?? '', text(props.status))
  const rows: ChartRow[] = parts.map((x) => ({ [category]: x.name, value: x.value, share: x.share }))
  const tableSeries: Series[] = [{ key: 'value', name: series[0]?.name ?? capitalise(units) }, { key: 'share', name: 'Share', units: '%' }]
  // Each part's colour: its status colour when the parts are statuses, else chart-1, chart-2... in order. Values, not CSS variables (see above).
  const pairs = parts.map((x, i) => [x.name, values[x.status ? `status-${x.status}` : `chart-${i + 1}`]] as const)
  const color = pairs.every(([, v]) => !!v) ? { scale: Object.fromEntries(pairs) } : {}
  const options = {
    theme: ChartTheme.WHITE,
    height: '20rem',
    toolbar: { enabled: false },
    legend: { clickable: true },
    color,
    resizable: true,
    pie: { labels: { formatter: (d: { value?: number; data?: { group?: string } }) => `${parts.find((x) => x.name === d.data?.group)?.share ?? ''}%` } },
    donut: { center: { label: capitalise(units) } },
    tooltip: { valueFormatter: (v: unknown) => `${String(v)} ${units}` },
  }
  const data = parts.map((x) => ({ group: x.name, value: x.value }))
  return <ChartFrame {...p} label={category} labelName={capitalise(category)} rows={rows} series={tableSeries} plot={<DonutChart data={data} options={options} />} />
}

/** A small line of recent values: decoration (aria-hidden), what it shows is said beside it. Carbon has no sparkline component. */
export function Sparkline({ values }: { values: number[] }) {
  const points = sparkPoints(values)
  if (!points) return null
  return (
    <svg className={styles.spark} viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/** A table cell for a trend column: the small line, then the latest value and its direction in words. */
export function TrendCell({ values }: { values: number[] }) {
  return <span className={styles.trendCell}><Sparkline values={values} /><span>{trendWords(values)}</span></span>
}

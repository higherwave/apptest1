// What both systems' chart slots share: reading the chart contract's props (series, rows, units, as-of) and putting rows in order.
// The drawing is each system's own (carbon/charts.tsx, shadcn/charts.tsx); this file decides nothing about how a chart looks.
import type { PropValue } from '@higherwave/design-rules'
import { list, num, text } from './protocol'

export type Series = { key: string; name: string; /** Units for this column of the table when they differ from the chart's (a share is %). */ units?: string }
export type ChartRow = Record<string, PropValue>

const MAX_SERIES = 8

/** The series in order (they take chart-1 to chart-8 in this order). More than eight fold into "Other", as the contract says. */
export function seriesOf(v: PropValue | undefined): Series[] {
  const all = list(v).map((s) => ({ key: text(s.key), name: text(s.name) }))
  return all.length <= MAX_SERIES ? all : [...all.slice(0, MAX_SERIES - 1), { key: '__other', name: 'Other' }]
}

/** Rows with the folded series summed into "__other", so a ninth series is still counted. */
export function rowsOf(v: PropValue | undefined, series: Series[], all: PropValue | undefined): ChartRow[] {
  const rows = list(v)
  if (!series.some((s) => s.key === '__other')) return rows
  const kept = new Set(series.map((s) => s.key))
  const folded = list(all).map((s) => text(s.key)).filter((k) => !kept.has(k))
  return rows.map((r) => ({ ...r, __other: folded.reduce((t, k) => t + num(r[k]), 0) }))
}

/** Largest first by the last series (the newest, in a then-and-now comparison), or by name. */
export function sortRows(rows: ChartRow[], category: string, series: Series[], by: 'value' | 'name'): ChartRow[] {
  const key = series[series.length - 1]?.key ?? ''
  return [...rows].sort((a, b) => (by === 'name' ? text(a[category]).localeCompare(text(b[category])) : num(b[key]) - num(a[key])))
}

/** The long form Carbon Charts reads: one record per point, named by series. */
export const longForm = (rows: ChartRow[], x: string, series: Series[]) =>
  rows.flatMap((r) => series.map((s) => ({ group: s.name, key: text(r[x]), value: num(r[s.key]) })))

/** A value axis with round steps: from zero for bars, or around the data (and the target) for a trend. Ticks are whole steps of 1, 2, 5 or 10 times a power of ten. */
export function valueAxis(rows: ChartRow[], series: Series[], opts: { zero: boolean; target?: number | null }): { domain: [number, number]; ticks: number[] } {
  const values = rows.flatMap((r) => series.map((s) => num(r[s.key])))
  if (opts.target != null) values.push(opts.target)
  if (!values.length) return { domain: [0, 1], ticks: [0, 1] }
  let lo = opts.zero ? 0 : Math.min(...values)
  let hi = Math.max(...values)
  if (hi === lo) hi = lo + 1
  const raw = (hi - lo) / 5
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag
  lo = Math.floor(lo / step) * step
  hi = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.round(t * 1e6) / 1e6)
  return { domain: [lo, hi], ticks }
}

export const heading = (name: string, units: string) => (units ? `${name} (${units})` : name)

/** Recent values (a list of numbers, or of { value }), oldest first. */
export const historyOf = (v: PropValue | undefined): number[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === 'number' ? x : x && typeof x === 'object' && !Array.isArray(x) ? num((x as Record<string, PropValue>).value, NaN) : NaN)).filter((n) => Number.isFinite(n)) : []

/** The latest value and its direction over the period, in words: "63, up 8". */
export function trendWords(values: number[]): string {
  if (!values.length) return ''
  const last = values[values.length - 1]
  const d = Math.round((last - values[0]) * 10) / 10
  return `${last}, ${d > 0 ? `up ${d}` : d < 0 ? `down ${-d}` : 'no change'}`
}

/** Points for a small line in a 100 x 24 box. */
export function sparkPoints(values: number[]): string {
  if (values.length < 2) return ''
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1
  return values.map((v, i) => `${(i / (values.length - 1)) * 100},${22 - ((v - lo) / span) * 20}`).join(' ')
}

export type Part = { name: string; value: number; share: number; status?: 'good' | 'warning' | 'bad' }
const MAX_PARTS = 5
/** The parts of a whole, largest first; past five the smallest fold into "Other". Each carries its share in whole percent. */
export function partsOf(rows: ChartRow[], category: string, key: string, statusKey: string): Part[] {
  const all = rows.map((r) => {
    const st = text(r[statusKey])
    return { name: text(r[category]), value: num(r[key]), ...(st === 'good' || st === 'warning' || st === 'bad' ? { status: st } : {}) } as Omit<Part, 'share'>
  })
  const kept = all.length <= MAX_PARTS ? all : [...[...all].sort((a, b) => b.value - a.value).slice(0, MAX_PARTS - 1), { name: 'Other', value: [...all].sort((a, b) => b.value - a.value).slice(MAX_PARTS - 1).reduce((t, p) => t + p.value, 0) }]
  const total = kept.reduce((t, p) => t + p.value, 0) || 1
  return kept.map((p) => ({ ...p, share: Math.round((p.value / total) * 100) }))
}

export const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function asOfText(v: PropValue | undefined): string {
  const d = text(v)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return ''
  return `As of ${new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`
}

export const CHART_TEXT = {
  empty: 'No data for this period.',
  errorTitle: 'Could not load this chart',
  errorBody: 'Try again in a moment; the rest of the page still works.',
}

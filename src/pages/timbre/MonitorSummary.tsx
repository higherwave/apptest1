import type { MonitorPage, MonitorTrendPoint } from '../../api/client'
import { TrendLine } from './TrendLine'
import styles from './Timbre.module.scss'

// Across all watched pages (drift monitoring, slice 3): is the design system paying off? Findings still open should fall, and pages with no errors should become more. The newest
// figure is what the table shows now (so a rule ignored since the last check is counted); the earlier ones are from the rounds of checks before.
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
const moved = (now: number, before: number, fewer: string, more: string) => (now === before ? 'No change since the round before' : `${Math.abs(now - before)} ${now < before ? fewer : more} than the round before`)

export function MonitorSummary({ pages, trend }: { pages: MonitorPage[]; trend: MonitorTrendPoint[] }) {
  const checked = pages.filter((p) => p.score !== null)
  if (!checked.length || !trend.length) return null
  const open = checked.reduce((n, p) => n + (p.errors ?? 0) + (p.warnings ?? 0), 0)
  const clean = checked.filter((p) => !p.errors).length
  const rounds = [...trend.slice(0, -1), { at: trend[trend.length - 1].at, pages: checked.length, findings: open, cleanPages: clean }]
  const before = rounds.length > 1 ? rounds[rounds.length - 2] : null
  const tile = (id: string, title: string, value: string, note: string, values: number[], max: number, words: (i: number) => string) => (
    <section className={styles.monitorTile} aria-labelledby={id} data-testid={id}>
      <h2 id={id} className={styles.itemName}>{title}</h2>
      <p className={styles.monitorFigure}>{value}</p>
      <p className={styles.itemText}>{note}</p>
      <TrendLine max={max} label={`${title} over the last ${values.length} rounds of checks`} points={values.map((v, i) => ({ value: v, note: words(i) }))} />
    </section>
  )
  return (
    <div className={styles.monitorTiles}>
      {tile('monitor-open', 'Open findings', String(open), before ? moved(open, before.findings, 'fewer', 'more') : 'Run another check later to see how this moves.',
        rounds.map((r) => r.findings), Math.max(...rounds.map((r) => r.findings)), (i) => `${day(rounds[i].at)}: ${rounds[i].findings} open across ${rounds[i].pages} pages`)}
      {tile('monitor-clean-pages', 'Pages with no errors', `${clean} of ${checked.length}`, before ? moved(clean, before.cleanPages, 'fewer', 'more') : 'Checked pages only.',
        rounds.map((r) => r.cleanPages), Math.max(...rounds.map((r) => r.pages)), (i) => `${day(rounds[i].at)}: ${rounds[i].cleanPages} of ${rounds[i].pages}`)}
    </div>
  )
}

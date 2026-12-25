import { useState } from 'react'
import { Button, InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type MonitorPage, type MonitorPageDetail, type TimbreRule } from '../../api/client'
import { useMonitorPage, useTimbreRules } from '../../api/hooks'
import { CardAccordion } from '../../components/CardAccordion'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { scoreTag } from './scoreTag'
import { TrendLine } from './TrendLine'
import styles from './Timbre.module.scss'
import table from '../../components/DataTable.module.scss'

// The detail of one watched page (drift monitoring, slice 2): what its newest check found, one folded section for each rule, errors first. A rule can be ignored for this page
// with a reason and an end date, as on a prototype. A section's content is built only when it is opened, so a page with a great many findings stays quick.
type Finding = MonitorPageDetail['findings'][number]
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
type Totals = MonitorPageDetail['history'][number]
const notes = (h: Totals) => [h.rulesChanged ? 'Rules changed' : '', h.ignored ? `${h.ignored} ignored` : ''].filter(Boolean).join(', ')

// Every check's totals, newest first: the trend's figures in words.
function History({ history }: { history: Totals[] }) {
  const first = history[0]
  const last = history[history.length - 1]
  return (
    <CardAccordion title="History" summary={`${history.length} ${history.length === 1 ? 'check' : 'checks'}${history.length > 1 ? ` · score ${first.score} at first, ${last.score} now` : ''}`} testId="monitor-history">
      <TableContainer className={`${table.table} ${table.compact} ${table.bare}`}>
      <Table aria-label="Every check, newest first" size="sm">
        <TableHead>
          <TableRow>
            <TableHeader>Checked</TableHeader>
            <TableHeader className={table.end}>Score</TableHeader>
            <TableHeader className={table.end}>Errors</TableHeader>
            <TableHeader className={table.end}>Warnings</TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          {[...history].reverse().map((h) => (
            <TableRow key={h.checkedAt}>
              <TableCell>
                {when(h.checkedAt)}
                {notes(h) && <p className={styles.itemText}>{notes(h)}</p>}
              </TableCell>
              <TableCell className={table.end}>{h.score}</TableCell>
              <TableCell className={table.end}>{h.errors}</TableCell>
              <TableCell className={table.end}>{h.warnings}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </TableContainer>
    </CardAccordion>
  )
}
const places = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`
const rank = (f: Finding) => (f.severity === 'error' ? 0 : 1)

function Group({ finding, rule }: { finding: Finding; rule: TimbreRule | undefined }) {
  const title = finding.title ?? rule?.title ?? finding.rule
  const kind = finding.severity === 'error' ? 'Error' : 'Warning'
  const rest = finding.count - finding.examples.length
  return (
    <CardAccordion title={title} summary={`${kind} · ${places(finding.count)}`} testId={`monitor-finding-${finding.rule}`}>
      <div className={styles.monitorGroup}>
        <ul className={styles.examples}>{finding.examples.map((e) => <li key={e}>{e}</li>)}</ul>
        {rest > 0 && <p className={styles.itemText}>And {rest} more.</p>}
        {rule && <p className={styles.itemText}>{rule.reason} <strong>To fix:</strong> {rule.fix}</p>}
      </div>
    </CardAccordion>
  )
}

export function MonitorDetail({ page, access, busy, titled, onCheck, onRemove }: { /** Off where the surrounding panel already names the page. */ titled: boolean; page: MonitorPage; access: string; busy: boolean; onCheck: () => void; onRemove: () => void }) {
  const detail = useMonitorPage(page.id)
  const rules = useTimbreRules()
  const canEdit = access === 'owner' || access === 'edit'
  const d = detail.data
  const findings = d ? [...d.findings].sort((a, b) => rank(a) - rank(b) || b.count - a.count) : []
  return (
    <div className={styles.monitorDetail}>
      <div className={styles.itemHead}>
        {titled && <h2 className={styles.groupTitle}>{page.name}</h2>}
        {!titled && page.score !== null && <span className={styles.itemText}>Score</span>}
        {page.score !== null && <Tag type={scoreTag(page.score)} size="sm">{page.score}</Tag>}
      </div>
      <p className={styles.itemText}>
        {page.kind === 'signed-in'
          ? `Signed in: run by CI${page.sourceRepo ? ` from ${page.sourceRepo}` : ''}`
          : page.workDesignId
            ? <Link to={page.url}>Open the design in Current work</Link>
            : <a href={page.url} target="_blank" rel="noreferrer">Open the page</a>}
        {page.workDesignId ? ' · Follows its newest final version' : ''}
        {page.kind === 'signed-in'
          ? page.reportedAt ? ` · Reported ${day(page.reportedAt)}` : ' · Never reported'
          : page.checkedAt ? ` · Checked ${day(page.checkedAt)}${page.checkedByName ? ` by ${page.checkedByName}` : ''}` : ' · Never checked'}
        {d?.dsVersion ? ` against design system version ${d.dsVersion}` : ''}
      </p>
      {canEdit && (
        <div className={styles.controlActions}>
          {page.kind === 'public' && <Button kind="tertiary" size="sm" disabled={busy} data-testid={`monitor-check-${page.name}`} onClick={onCheck}>Check</Button>}
          <Button kind="ghost" size="sm" disabled={busy} data-testid={`monitor-remove-${page.name}`} onClick={onRemove}>Remove</Button>
        </div>
      )}
      {page.stale && <InlineNotification hideCloseButton lowContrast kind="warning" title="Not reported lately" subtitle={`Nothing has come from ${page.sourceRepo ?? 'its repo'} for over a week, so this page counts as not checked.${page.score === null ? '' : ' What shows below is from the last report.'} Check that its CI job still runs and signs in.`} />}
      {page.lastError && <InlineNotification hideCloseButton lowContrast kind="warning" title="The last attempt did not get through" subtitle={`${page.lastError}${page.score === null ? '' : ' What shows below is from the earlier check.'}`} />}
      {page.change && (
        <InlineNotification
          hideCloseButton
          lowContrast
          kind={page.change === 'slipped' ? 'warning' : 'info'}
          title={page.change === 'slipped' ? 'This page has slipped' : 'The rules changed'}
          subtitle={`The score went from ${page.previousScore} to ${page.score} since the check before${page.change === 'slipped' ? ', held to the same rules.' : ', and what it is checked against changed too.'}`}
        />
      )}
      {d && d.history.length > 1 && (
        <div data-testid="monitor-trend">
          <TrendLine max={100} label={`Score over the last ${d.history.length} checks`} points={d.history.map((h) => ({ value: h.score, mark: h.rulesChanged, note: `${when(h.checkedAt)}: score ${h.score}${notes(h) ? ` (${notes(h)})` : ''}` }))} />
          <p className={styles.itemText}>Score, {day(d.history[0].checkedAt)} to {day(d.history[d.history.length - 1].checkedAt)}{d.history.some((h) => h.rulesChanged) ? '. A dashed line marks where the rules changed.' : ''}</p>
        </div>
      )}
      {detail.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(detail.error)} />}
      {!d && !detail.isError && <SkeletonRegion label="Loading what was found"><SkeletonCard lines={4} /></SkeletonRegion>}
      {d && d.score !== null && !findings.length && <p className={styles.statusText} data-testid="monitor-clean">No rule found anything on this page. That is evidence, not a promise: Harmonic checks what a browser can measure.</p>}
      {d?.truncated && <p className={styles.itemText}>This page is very large, so only the first part of it was read.</p>}
      {d && findings.map((f) => (
        <Group key={f.rule} finding={f} rule={rules.data?.rules.find((r) => r.id === f.rule)} />
      ))}
      {d && !!d.history.length && <History history={d.history} />}
    </div>
  )
}

import { useState } from 'react'
import { Button, InlineNotification, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type MonitorPage, type MonitorPageDetail, type TimbreRule } from '../../api/client'
import { useMonitorPage, useRemoveMonitorException, useSetMonitorException, useTimbreRules } from '../../api/hooks'
import { CardAccordion } from '../../components/CardAccordion'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { ExceptionDialog } from './ExceptionForm'
import { scoreTag } from './scoreTag'
import { TrendLine } from './TrendLine'
import styles from './Timbre.module.scss'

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
      <Table aria-label="Every check, newest first" size="sm">
        <TableHead>
          <TableRow>
            <TableHeader>Checked</TableHeader>
            <TableHeader className={styles.end}>Score</TableHeader>
            <TableHeader className={styles.end}>Errors</TableHeader>
            <TableHeader className={styles.end}>Warnings</TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          {[...history].reverse().map((h) => (
            <TableRow key={h.checkedAt}>
              <TableCell>
                {when(h.checkedAt)}
                {notes(h) && <p className={styles.itemText}>{notes(h)}</p>}
              </TableCell>
              <TableCell className={styles.end}>{h.score}</TableCell>
              <TableCell className={styles.end}>{h.errors}</TableCell>
              <TableCell className={styles.end}>{h.warnings}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </CardAccordion>
  )
}
const places = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`
const rank = (f: Finding) => (f.excepted ? 2 : f.severity === 'error' ? 0 : 1)

function Group({ finding, rule, canSetAside, onSetAside, onCountAgain }: { finding: Finding; rule: TimbreRule | undefined; canSetAside: boolean; onSetAside: (title: string) => void; onCountAgain: () => void }) {
  const title = finding.title ?? rule?.title ?? finding.rule
  const kind = finding.excepted ? `Ignored until ${day(finding.excepted.until)}` : finding.severity === 'error' ? 'Error' : 'Warning'
  const rest = finding.count - finding.examples.length
  return (
    <CardAccordion title={title} summary={`${kind} · ${places(finding.count)}`} testId={`monitor-finding-${finding.rule}`}>
      <div className={styles.monitorGroup}>
        {finding.excepted && <p className={styles.itemText} data-testid={`monitor-reason-${finding.rule}`}>Why it is ignored: {finding.excepted.reason}. It does not count against the score.</p>}
        <ul className={styles.examples}>{finding.examples.map((e) => <li key={e}>{e}</li>)}</ul>
        {rest > 0 && <p className={styles.itemText}>And {rest} more.</p>}
        {rule && <p className={styles.itemText}>{rule.reason} <strong>To fix:</strong> {rule.fix}</p>}
        {canSetAside && (
          <div>
            {finding.excepted ? (
              <Button kind="ghost" size="sm" data-testid={`monitor-count-again-${finding.rule}`} onClick={onCountAgain}>Count it again</Button>
            ) : (
              <Button kind="ghost" size="sm" data-testid={`monitor-set-aside-${finding.rule}`} onClick={() => onSetAside(title)}>Ignore for this page</Button>
            )}
          </div>
        )}
      </div>
    </CardAccordion>
  )
}

export function MonitorDetail({ page, access, busy, titled, onCheck, onRemove }: { /** Off where the surrounding panel already names the page. */ titled: boolean; page: MonitorPage; access: string; busy: boolean; onCheck: () => void; onRemove: () => void }) {
  const detail = useMonitorPage(page.id)
  const rules = useTimbreRules()
  const setException = useSetMonitorException()
  const countAgain = useRemoveMonitorException()
  const [aside, setAside] = useState<{ rule: string; title: string } | null>(null)
  const canEdit = access === 'owner' || access === 'edit'
  const isOwner = access === 'owner'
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
        {page.workDesignId
          ? <Link to={page.url}>Open the design in Current work</Link>
          : <a href={page.url} target="_blank" rel="noreferrer">Open the page</a>}
        {page.workDesignId ? ' · Follows its newest final version' : ''}
        {page.checkedAt ? ` · Checked ${day(page.checkedAt)}${page.checkedByName ? ` by ${page.checkedByName}` : ''}` : ' · Never checked'}
        {d?.dsVersion ? ` against design system version ${d.dsVersion}` : ''}
      </p>
      {canEdit && (
        <div className={styles.controlActions}>
          <Button kind="tertiary" size="sm" disabled={busy} data-testid={`monitor-check-${page.name}`} onClick={onCheck}>Check</Button>
          <Button kind="ghost" size="sm" disabled={busy} data-testid={`monitor-remove-${page.name}`} onClick={onRemove}>Remove</Button>
        </div>
      )}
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
      {countAgain.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(countAgain.error)} />}
      {d && d.score !== null && !findings.length && <p className={styles.statusText} data-testid="monitor-clean">No rule found anything on this page. That is evidence, not a promise: Harmonic checks what a browser can measure.</p>}
      {d?.truncated && <p className={styles.itemText}>This page is very large, so only the first part of it was read.</p>}
      {d && !d.canSetAside && d.score !== null && isOwner && <p className={styles.itemText}>Check this page again to ignore a rule for it.</p>}
      {d && findings.map((f) => (
        <Group
          key={f.rule}
          finding={f}
          rule={rules.data?.rules.find((r) => r.id === f.rule)}
          canSetAside={isOwner && d.canSetAside}
          onSetAside={(title) => setAside({ rule: f.rule, title })}
          onCountAgain={() => countAgain.mutate({ id: page.id, rule: f.rule })}
        />
      ))}
      {d && !!d.history.length && <History history={d.history} />}
      {aside && (
        <ExceptionDialog
          heading="Ignore this rule for this page"
          confirm="Ignore"
          ruleTitle={aside.title}
          against={page.name}
          pending={setException.isPending}
          error={setException.error}
          onSave={(reason, expiresOn) => setException.mutateAsync({ id: page.id, rule: aside.rule, reason, expiresOn })}
          onClose={() => { setException.reset(); setAside(null) }}
        />
      )}
    </div>
  )
}

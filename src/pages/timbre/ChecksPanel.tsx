import { useState } from 'react'
import { Button, InlineNotification, Tag } from '@carbon/react'
import { ArrowRight, Renew } from '@carbon/icons-react'
import { friendlyMessage, type TimbreCheck, type TimbreRule } from '../../api/client'
import { useCheckTimbrePrototype, useTimbreCheckImage, useTimbreCheckState, useTimbreChecks, useTimbreRules } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { ExceptionForm } from './ExceptionForm'
import { scoreTag } from './scoreTag'
import styles from './Timbre.module.scss'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// What one check found, rule by rule: the places it found them (never the page's words), why the rule exists and how to fix it.
function Findings({ check, rules, canSetAside, onSetAside }: { check: TimbreCheck; rules: TimbreRule[]; canSetAside: boolean; onSetAside: (rule: string, title: string) => void }) {
  if (!check.findings.length) return <p className={styles.statusText} data-testid="check-clean">No rule found anything on this page. That is evidence, not a promise: Harmonic checks what a browser can measure, and a person still needs to try the page.</p>
  return (
    <ul className={styles.findings} data-testid="check-findings">
      {check.findings.map((f) => {
        const rule = rules.find((r) => r.id === f.rule)
        const title = f.title ?? rule?.title ?? f.rule
        return (
          <li key={f.rule} className={`${styles.finding} ${f.excepted ? styles.excepted : ''}`} data-testid={`finding-${f.rule}`}>
            <div className={styles.itemHead}>
              <h3 className={styles.itemName}>{title}</h3>
              <Tag type={f.severity === 'error' ? 'red' : 'warm-gray'} size="sm">{f.severity === 'error' ? 'Error' : 'Warning'}</Tag>
              {f.excepted && <Tag type="blue" size="sm">Set aside until {new Date(f.excepted.until).toLocaleDateString(undefined, { dateStyle: 'medium' })}</Tag>}
              <span className={styles.itemText} data-testid={`finding-count-${f.rule}`}>{f.count} found</span>
              {canSetAside && !f.excepted && <Button kind="ghost" size="sm" data-testid={`set-aside-${f.rule}`} onClick={() => onSetAside(f.rule, title)}>Set aside</Button>}
            </div>
            {f.excepted && <p className={styles.itemText} data-testid={`excepted-reason-${f.rule}`}>Why: {f.excepted.reason}. It does not count against the score.</p>}
            <ul className={styles.examples}>{f.examples.map((e) => <li key={e}>{e}</li>)}</ul>
            {rule && <p className={styles.itemText}>{rule.reason} <strong>To fix:</strong> {rule.fix}</p>}
          </li>
        )
      })}
    </ul>
  )
}

// The picture of the page from its newest check, enlarged on the prototype's page; a placeholder until it has been checked.
export function CheckPicture({ id, enabled }: { id: string; enabled: boolean }) {
  const checks = useTimbreChecks(id, enabled)
  const latest = checks.data?.checks[0]
  const image = useTimbreCheckImage(id, latest?.hasImage ? latest.id : undefined, enabled)
  if (!checks.data) return null
  if (!latest?.hasImage) return <div className={styles.noImage} data-testid="check-no-image"><p className={styles.itemText}>A picture of the page shows here once it has been checked.</p></div>
  if (!image.data) return <SkeletonRegion label="Loading the picture of the page"><SkeletonCard lines={6} /></SkeletonRegion>
  return <img className={styles.checkImage} src={image.data} alt="The first screen of the page when it was last checked" data-testid="check-image" />
}

// The Rendered checks card: the newest check's totals (a rule set aside does not count) and the link to the drawer with everything else.
export function CheckSummary({ id, enabled, onOpen }: { id: string; enabled: boolean; onOpen: () => void }) {
  const checks = useTimbreChecks(id, enabled)
  const latest = checks.data?.checks[0]
  return (
    <>
      {!checks.data ? (
        <SkeletonCard lines={2} />
      ) : latest ? (
        <>
          <dl className={styles.checkCounts} data-testid="check-card-counts">
            <div><dt>Errors</dt><dd data-testid="check-card-errors">{latest.errors}</dd></div>
            <div><dt>Warnings</dt><dd data-testid="check-card-warnings">{latest.warnings}</dd></div>
            <div><dt>Score</dt><dd data-testid="check-card-score">{latest.score}</dd></div>
          </dl>
          <p className={styles.protoEmpty}>Checked {when(latest.checkedAt)}</p>
        </>
      ) : (
        <p className={styles.protoEmpty} data-testid="check-card-none">Not checked yet.</p>
      )}
      <div><Button kind="ghost" size="sm" renderIcon={ArrowRight} className={styles.viewDetails} data-testid="proto-checks-open" onClick={onOpen}>View details</Button></div>
    </>
  )
}

// A prototype's rendered checks, the drawer's content: running one (owners and editors), the score and the findings of the newest, and the earlier scores.
// `onSetAside`, when given, hands Set aside to the caller (the drawer closes, so its form is not a dialog inside a dialog); without it the form opens here.
export function ChecksPanel({ id, title, canRun, isOwner, enabled, onSetAside }: { id: string; title: string; canRun: boolean; isOwner: boolean; enabled: boolean; onSetAside?: (rule: string, title: string) => void }) {
  const checks = useTimbreChecks(id, enabled)
  const rules = useTimbreRules(enabled)
  const run = useCheckTimbrePrototype()
  const state = useTimbreCheckState(id)
  const [aside, setAside] = useState<{ rule: string; title: string } | null>(null)
  const list = checks.data?.checks ?? []
  const latest = list[0]
  return (
    <section aria-label="Rendered checks" className={styles.group} data-testid="proto-checks">
      {canRun && (
        <div className={styles.actions}>
          <Button kind={latest ? 'tertiary' : 'primary'} size="md" renderIcon={Renew} disabled={state?.running} data-testid="check-run" onClick={() => run.mutate(id)}>
            {state?.running ? 'Checking the page…' : latest ? 'Check again' : 'Check this page'}
          </Button>
        </div>
      )}
      <p className={styles.itemText}>Harmonic opens the page in its own browser and measures colors, sizes, names and structure against the core rules. It reads no text from the page, and it can only open public web addresses.</p>
      {state?.error && <InlineNotification hideCloseButton lowContrast kind="error" title="Not checked" subtitle={friendlyMessage(state.error)} data-testid="check-error" />}
      {checks.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(checks.error)} />}
      {!checks.data && !checks.isError && <SkeletonRegion label="Loading the checks"><SkeletonCard lines={3} /></SkeletonRegion>}
      {checks.data && !latest && <p className={styles.empty} data-testid="check-none">This page has not been checked yet.{canRun ? ' Run a check to see its score and findings.' : ''}</p>}
      {latest && (
        <>
          <div className={styles.score} data-testid="check-score">
            <Tag type={scoreTag(latest.score)} size="md">Score {latest.score}</Tag>
            <span className={styles.itemText}>{latest.errors} {latest.errors === 1 ? 'error' : 'errors'}, {latest.warnings} {latest.warnings === 1 ? 'warning' : 'warnings'}</span>
            <span className={styles.itemText}>Checked {when(latest.checkedAt)}{latest.checkedByName ? ` by ${latest.checkedByName}` : ''} against {latest.dsVersion ? `design system version ${latest.dsVersion}` : 'the core colors (nothing released yet)'}, rules {latest.rulePack}.</span>
          </div>
          {latest.truncated && <InlineNotification hideCloseButton lowContrast kind="info" title="A large page" subtitle="This page has more elements than a check reads, so the counts are a minimum." />}
          <Findings check={latest} rules={rules.data?.rules ?? []} canSetAside={isOwner} onSetAside={(rule, t) => (onSetAside ? onSetAside(rule, t) : setAside({ rule, title: t }))} />
          {list.length > 1 && (
            <div data-testid="check-history">
              <h3 className={styles.itemName}>Earlier checks</h3>
              <ul className={styles.history}>
                {list.slice(1).map((c) => <li key={c.id}>{when(c.checkedAt)}: score {c.score}, {c.errors} errors, {c.warnings} warnings</li>)}
              </ul>
            </div>
          )}
        </>
      )}
      {aside && <ExceptionForm rule={aside.rule} ruleTitle={aside.title} prototypeId={id} prototypeTitle={title} onClose={() => setAside(null)} />}
    </section>
  )
}

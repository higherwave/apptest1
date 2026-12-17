import { useState } from 'react'
import { Button, InlineLoading, InlineNotification, Tag } from '@carbon/react'
import { ArrowRight, Renew } from '@carbon/icons-react'
import { friendlyMessage, type WorkVersion } from '../../api/client'
import { useCheckWorkVersion, useTimbreRules } from '../../api/hooks'
import { scoreTag } from './scoreTag'
import { checkLine, flagLines } from './workCheckText'
import { RightPanel } from '../../components/RightPanel'
import base from './Timbre.module.scss'
import styles from './CurrentWork.module.scss'

// Current work, slice 4: what Harmonic found on one version. The personal-data scan ran when it was uploaded; the rendered check runs when the
// publish command asks for it or someone presses Check here (our browser opens the version and the rules score it). Both warn, never block.

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** The scan's warning, shown above a version: real-looking data in a space meant for sample content. */
export function DataFlagsNotice({ version }: { version: WorkVersion }) {
  const lines = flagLines(version.dataFlags)
  if (!lines.length) return null
  return (
    <InlineNotification
      hideCloseButton
      lowContrast
      kind="warning"
      title="This version may hold real data:"
      subtitle={`${lines.join('; ')}. Current work is for sample content, so replace ${(version.dataFlags ?? []).reduce((n, f) => n + f.count, 0) === 1 ? 'it' : 'them'} before you share it.`}
      data-testid={`work-flags-${version.number}`}
    />
  )
}

/** The score in the header, beside the version's other facts. */
export function CheckTag({ version }: { version: WorkVersion }) {
  if (!version.check) return <Tag type="gray" size="sm" data-testid="work-check-tag">Not checked</Tag>
  return <Tag type={scoreTag(version.check.score)} size="sm" data-testid="work-check-tag">Score {version.check.score}</Tag>
}

/** The Checks section under a version: its totals in a line, and View details for who checked it, the findings rule by rule and Run again. A
 * version's files never change and publishing checks them, so a check button shows here only when there is no check or no picture yet. */
export function VersionChecks({ version, canEdit }: { version: WorkVersion; canEdit: boolean }) {
  const check = useCheckWorkVersion()
  const rules = useTimbreRules(!!version.check?.findings.length)
  const [open, setOpen] = useState(false)
  const c = version.check
  const running = check.isPending && check.variables === version.id
  const needed = !c || !version.picture
  const run = (testId: string, text: string) => (running
    ? <InlineLoading description="Checking in the browser…" data-testid="work-checking" />
    : <Button kind="tertiary" size="sm" renderIcon={Renew} data-testid={testId} onClick={() => check.mutate(version.id)}>{text}</Button>)
  const failed = check.isError && check.variables === version.id && <InlineNotification lowContrast kind="error" title="Not checked" subtitle={friendlyMessage(check.error)} onCloseButtonClick={() => check.reset()} />
  return (
    <section className={styles.checks} aria-labelledby="work-checks" data-testid="work-checks">
      <div className={styles.checksHead}>
        <h2 id="work-checks" className={base.groupTitle}>Checks</h2>
        <div className={styles.historyTools}>
          {canEdit && needed && run('work-check', 'Check this version')}
          {c && <Button kind="ghost" size="sm" renderIcon={ArrowRight} data-testid="work-checks-open" onClick={() => setOpen(true)}>View details</Button>}
        </div>
      </div>
      <p className={base.itemText} data-testid="work-check-line">
        {checkLine(c)}
        {!c ? '. Harmonic opens the version in its browser and scores it against the rules.' : !version.picture ? '. Check it again to take its picture.' : '.'}
      </p>
      {!open && failed}
      <RightPanel open={open} wide heading="Checks" label={`Version ${version.number}`} onClose={() => setOpen(false)}>
        {open && c && (
          <div className={styles.checks}>
            <p className={base.itemText}>{checkLine(c)}. Checked {when(c.checkedAt)}{c.checkedBy ? ` by ${c.checkedBy}` : ''}.</p>
            {c.findings.length > 0 && (
              <ul className={base.findings} data-testid="work-findings">
                {c.findings.map((f) => {
                  const rule = rules.data?.rules.find((r) => r.id === f.rule)
                  const title = f.title ?? rule?.title ?? f.rule
                  return (
                    <li key={f.rule} className={base.finding} data-testid={`work-finding-${f.rule}`}>
                      <div className={base.itemHead}>
                        <h3 className={base.itemName}>{title}</h3>
                        <Tag type={f.severity === 'error' ? 'red' : 'warm-gray'} size="sm">{f.severity === 'error' ? 'Error' : 'Warning'}</Tag>
                        <span className={base.itemText}>{f.count} found</span>
                      </div>
                      {f.examples.length > 0 && <ul className={base.examples}>{f.examples.map((e) => <li key={e}>{e}</li>)}</ul>}
                      {rule && <p className={base.itemText}>{rule.reason} <strong>To fix:</strong> {rule.fix}</p>}
                    </li>
                  )
                })}
              </ul>
            )}
            {c.findings.length === 0 && <p className={base.itemText} data-testid="work-check-clean">No rule found anything. That is evidence, not a promise: a person still needs to try the page.</p>}
            {failed}
            {canEdit && <div>{run('work-check-again', 'Run again')}</div>}
          </div>
        )}
      </RightPanel>
    </section>
  )
}

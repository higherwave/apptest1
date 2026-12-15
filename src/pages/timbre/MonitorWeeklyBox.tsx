import { Button, InlineNotification, Toggle } from '@carbon/react'
import { friendlyMessage, type MonitorRef, type MonitorWeekly } from '../../api/client'
import { useSetMonitorWeekly } from '../../api/hooks'
import styles from './Timbre.module.scss'

// The weekly run (drift monitoring, slice 4): the switch, which an owner holds, and what the last run found. Each named page opens in the details.
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
const pages = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`

export function MonitorWeeklyBox({ weekly, isOwner, onChoose }: { weekly: MonitorWeekly; isOwner: boolean; onChoose: (id: string) => void }) {
  const set = useSetMonitorWeekly()
  const run = weekly.lastRun
  const group = (title: string, refs: MonitorRef[]) => refs.length > 0 && (
    <li>
      {title}: {refs.map((r) => <Button key={r.id} kind="ghost" size="sm" onClick={() => onChoose(r.id)}>{r.name}</Button>)}
    </li>
  )
  const quiet = run && !run.slipped.length && !run.rulesChanged.length && !run.improved.length && !run.unreachable.length
  return (
    <section className={styles.monitorTile} aria-labelledby="monitor-weekly-title" data-testid="monitor-weekly">
      <div className={styles.monitorWeeklyHead}>
        <h2 id="monitor-weekly-title" className={styles.itemName}>Weekly check</h2>
        {isOwner ? (
          <Toggle id="monitor-weekly-toggle" size="sm" aria-label="Check every page each week" labelA="Off" labelB="Every week" toggled={weekly.enabled} disabled={set.isPending} onToggle={(on: boolean) => set.mutate(on)} />
        ) : (
          <span className={styles.itemText}>{weekly.enabled ? 'On' : 'Off'}</span>
        )}
      </div>
      {!run && <p className={styles.itemText}>{weekly.enabled ? 'On. The first run starts within a few hours, then each weekend. Monday’s digest tells owners and editors what changed.' : 'Off. Checks run only when someone runs them.'}</p>}
      {run && (
        <>
          <p className={styles.itemText} data-testid="monitor-last-run">
            Last run {day(run.at)}: {pages(run.total)}, {run.findings} open {run.findings === 1 ? 'finding' : 'findings'}
            {run.findingsBefore !== null && run.findingsBefore !== run.findings ? ` (${run.findingsBefore} before)` : ''}.{quiet ? ' Nothing changed.' : ''}{weekly.enabled ? '' : ' The weekly run is off now.'}
          </p>
          {!quiet && (
            <ul className={styles.monitorRunList}>
              {group('Slipped', run.slipped)}
              {group('Lower after a change of rules', run.rulesChanged)}
              {group('Could not be opened', run.unreachable)}
              {group('Improved', run.improved)}
            </ul>
          )}
        </>
      )}
      {set.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(set.error)} />}
    </section>
  )
}

import { InlineNotification, Toggle } from '@carbon/react'
import { friendlyMessage } from '../../api/client'
import { useSetMonitorDarkChecks } from '../../api/hooks'
import styles from './Timbre.module.scss'

// Dark theme checks (slice D5): the switch, which an owner holds. On, each watched page is also drawn with the dark colour scheme (the OS setting and a dark class) and checked against the dark theme.
export function MonitorDarkBox({ on, isOwner }: { on: boolean; isOwner: boolean }) {
  const set = useSetMonitorDarkChecks()
  return (
    <section className={styles.monitorTile} aria-labelledby="monitor-dark-title" data-testid="monitor-dark">
      <div className={styles.monitorWeeklyHead}>
        <h2 id="monitor-dark-title" className={styles.itemName}>Dark theme checks</h2>
        {isOwner ? (
          <Toggle id="monitor-dark-toggle" size="sm" aria-label="Also check every page in the dark theme" labelA="Off" labelB="On" toggled={on} disabled={set.isPending} onToggle={(v: boolean) => set.mutate(v)} />
        ) : (
          <span className={styles.itemText}>{on ? 'On' : 'Off'}</span>
        )}
      </div>
      <p className={styles.itemText}>
        {on
          ? 'Each page you watch is also opened with the dark colour scheme: the browser asks for dark, and the page gets a dark class. It is held to the dark theme, and shows below as “(dark theme)”.'
          : 'Off. Pages are checked only as they draw by default. Turn it on if your product has a dark theme; pages that have none are then reported by what they show, so leave it off for those.'}
      </p>
      {set.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(set.error)} />}
    </section>
  )
}

import { InlineNotification, ProgressBar, Tag } from '@carbon/react'
import { StatusTag } from '../../components/StatusTag'
import { friendlyMessage } from '../../api/client'
import { useMe, useUsage, useWorkStorage } from '../../api/hooks'
import { formatBytes, LEVEL_LABEL, share } from './usageText'
import styles from './AppStatusPage.module.scss'
import { LoadingSkeleton } from '../../components/Skeletons'

// How much of each limit the app has used. Owners only: the Settings gate sends everyone else away, and the server refuses them. Today the database's
// size against the plan's limit; more rows come when the accounts behind the app are on plans worth connecting.
export function SystemUsage() {
  const usage = useUsage()
  return (
    <div className={styles.stack}>
      <p className={styles.text}>How much of each limit the app has used. The figures are read from the app’s own database; nothing here connects to another account.</p>
      {usage.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Something went wrong" subtitle={friendlyMessage(usage.error)} />}
      {usage.isPending && <LoadingSkeleton label="Loading usage" shape="cards" rows={3} />}
      {usage.data?.map((row) => (
        <section key={row.key} className={styles.card} aria-label={row.label} data-testid={`usage-${row.key}`}>
          <h2 className={styles.head}>
            {row.label}{' '}
            {row.level !== 'ok' && (
              <StatusTag size="sm" kind={row.level === 'half' ? 'warning' : 'error'}>
                {LEVEL_LABEL[row.level]}
              </StatusTag>
            )}
          </h2>
          {row.used === null ? (
            <p className={styles.text}>Could not be read right now.</p>
          ) : row.limit ? (
            <ProgressBar
              label={`${row.label} against its limit`}
              hideLabel
              size="small"
              value={Math.min(row.used, row.limit)}
              max={row.limit}
              helperText={`${formatBytes(row.used)} of ${formatBytes(row.limit)} (${share(row.used, row.limit)}%)`}
            />
          ) : (
            <p className={styles.text}>{formatBytes(row.used)} used. No limit is set.</p>
          )}
          <p className={styles.meta}>{row.note}</p>
        </section>
      ))}
      <DesignStorage />
    </div>
  )
}

// Harmonic's Current work: the workspace's one allowance for uploaded designs (the Trash is not counted). Nothing shows while Current work is off.
function DesignStorage() {
  const me = useMe()
  const storage = useWorkStorage(!!me.data?.currentWork && !!me.data.timbre)
  if (!storage.data) return null
  const { usedBytes, limitBytes } = storage.data
  const full = usedBytes >= limitBytes * 0.9
  return (
    <section className={styles.card} aria-label="Design storage" data-testid="work-storage">
      <h2 className={styles.head}>
        Design storage{' '}
        {full && <Tag size="sm" type="red">Almost full</Tag>}
      </h2>
      <ProgressBar label="Design storage against its limit" hideLabel size="small" value={Math.min(usedBytes, limitBytes)} max={limitBytes} helperText={`${formatBytes(usedBytes)} of ${formatBytes(limitBytes)} (${share(usedBytes, limitBytes)}%)`} />
      <p className={styles.meta}>Designs uploaded to Harmonic’s Current work. The Trash is not counted.{full ? ' Delete designs that are no longer needed to make room.' : ''}</p>
    </section>
  )
}

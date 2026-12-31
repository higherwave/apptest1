import { InlineNotification } from '@carbon/react'
import { Link, useSearchParams } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useMyNotifications } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { PageHero } from '../../shell/PageHero'
import { NotificationSectionTable } from './NotificationSectionTable'
import styles from './MyNotificationsPage.module.scss'
import { EmptyState } from '../../components/EmptyState'

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })

// My notifications: a person's week in one place, in sections, each item as it stands now. The bell shows the latest few and links here ("See all"); the weekly email
// summarises it and links here at the week it covered (?week=). Waiting on you (once its own Approvals page at /approvals, which now leads here) comes first.
export function MyNotificationsPage() {
  const [params] = useSearchParams()
  const week = params.get('week')
  const page = useMyNotifications(week)
  const data = page.data
  const period = data ? (data.week ? `The week up to ${day(`${data.week}T00:00:00Z`)}, each item as it stands now.` : 'The last seven days, each item as it stands now.') : ''
  return (
    <div className={styles.page}>
      <PageHero title="My notifications" description="What concerns you across Signal Flow: what waits on you, how your launches and topics moved, and what is left to do." variant="wave" />
      <div className={styles.body} data-testid="my-notifications">
        {page.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(page.error)} />}
        {!data && !page.isError && <SkeletonRegion label="Loading your notifications"><SkeletonList rows={6} /></SkeletonRegion>}
        {data && (
          <p className={styles.when} data-testid="my-period">
            {period} {data.week && <Link to="/my-notifications">See the last seven days</Link>}
          </p>
        )}
        {data && data.sections.length === 0 && <EmptyState testId="my-empty" title="Nothing this week" message="When something needs you, or one of your launches or topics moves, it appears here and in the bell." />}
        {data?.sections.map((s) => <NotificationSectionTable key={s.key} section={s} />)}
      </div>
    </div>
  )
}

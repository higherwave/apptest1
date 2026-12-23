import type { MyNotifications } from '../../api/client'
import { NotificationSectionTable } from './NotificationSectionTable'
import styles from './WhatsNew.module.scss'

// What a person needs to know on arriving at Platform Insights: the last seven days of their notifications, section by section (the same content as My notifications).
export function WhatsNew({ data }: { data: MyNotifications }) {
  return (
    <div className={styles.new} data-testid="whats-new">
      <p className={styles.when}>The last seven days, each item as it stands now.</p>
      {data.sections.length === 0 && <p className={styles.empty} data-testid="whats-new-empty">Nothing new this week. When something needs you, or one of your launches or topics moves, it appears here.</p>}
      {data.sections.map((s) => <NotificationSectionTable key={s.key} section={s} />)}
    </div>
  )
}

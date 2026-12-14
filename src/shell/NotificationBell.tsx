import { Notification } from '@carbon/icons-react'
import { Button, Tab, TabList, TabPanel, TabPanels, Tabs } from '@carbon/react'
import { useState, type MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { RightPanel } from '../components/RightPanel'
import { useApprovalsWaiting, useMarkNotificationsRead, useMe, useNotifications } from '../api/hooks'
import styles from './NotificationBell.module.scss'

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')
const ago = (iso: string, now = Date.now()) => {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
  if (minutes < 60) return minutes <= 1 ? 'just now' : `${minutes} minutes ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  const days = Math.round(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

// The bell in the app header: what has happened lately that concerns this person (a launch asking for an answer, a decision, a Pulse alert or digest). It opens
// a right-hand panel with two lists, and "See all" to My notifications, the whole week in sections: Unread, the ones to act on, and History, the ones already opened. Opening one moves it to History and goes to the page it is about, so Unread
// stays short. Each list shows the newest 30 of the last 60 days and scrolls; the count on the bell covers every unread one.
export function NotificationBell() {
  const me = useMe()
  const inbox = useNotifications()
  const mark = useMarkNotificationsRead()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  // The demo visitor's samples are not stored, so reading them is only remembered until the page is reloaded.
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const signedIn = !!me.data && me.data.via !== 'anonymous' && me.data.via !== 'open' && !!me.data.userId && !me.data.external
  const waiting = useApprovalsWaiting(signedIn)
  const waitingCount = waiting.data?.data.length ?? 0
  if (!me.data || !inbox.data) return null
  const demo = me.data.via === 'anonymous' || me.data.via === 'open' || !me.data.userId
  const items = inbox.data.items.map((i) => ({ ...i, read: i.read || seen.has(i.id) }))
  const unreadItems = items.filter((i) => !i.read)
  const history = items.filter((i) => i.read)
  // What the server counted may be more than the list holds (it keeps the newest 30).
  const unread = demo ? unreadItems.length : inbox.data.unread
  const more = Math.max(0, unread - unreadItems.length)

  const read = (ids: string[] | 'all') => {
    setSeen((s) => new Set([...s, ...(ids === 'all' ? items.map((i) => i.id) : ids)]))
    if (!demo) mark.mutate(ids === 'all' ? { all: true } : { ids })
  }
  const go = (id: string, path: string) => (event: MouseEvent) => {
    event.preventDefault()
    read([id])
    setOpen(false)
    navigate(path)
  }
  const list = (rows: typeof items, empty: string, testid: string) =>
    rows.length === 0 ? (
      <p className={styles.empty} data-testid={`${testid}-empty`}>{empty}</p>
    ) : (
      <ul className={styles.list} data-testid={testid}>
        {rows.map((i) => (
          <li key={i.id}>
            <a href={i.path} data-testid="bell-item" data-read={i.read ? 'true' : 'false'} className={cx(styles.item, !i.read && styles.unread)} onClick={go(i.id, i.path)}>
              <span className={styles.dot} aria-hidden />
              <span className={styles.body}>
                <span className={styles.itemTitle}>{i.title}</span>
                {i.detail && <span className={styles.detail}>{i.detail}</span>}
                <span className={styles.when}>{ago(i.at)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    )

  return (
    <div className={styles.wrap}>
      <Button
        kind="ghost"
        size="md"
        hasIconOnly
        renderIcon={Notification}
        iconDescription={unread ? `Notifications, ${unread} new` : 'Notifications'}
        tooltipPosition="bottom"
        className={cx(styles.button, open && styles.open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="bell"
        onClick={() => setOpen(true)}
      />
      {unread > 0 && (
        <span className={styles.count} data-testid="bell-count" aria-hidden>
          {unread > 9 ? '9+' : unread}
        </span>
      )}
      <RightPanel open={open} heading="Notifications" onClose={() => setOpen(false)}>
        {/* Drawn only while open: a closed Carbon dialog keeps its content in the page, and its tabs would be counted as the page's own. */}
        {open && (
        <div className={styles.panelBody} data-testid="bell-panel">
          {/* What waits on me across Signal Flow (the shared approvals service): a standing list, so it is a link, not a notification that can be marked read. */}
          {signedIn && (
            <div className={styles.waiting}>
              <Button kind="tertiary" size="sm" data-testid="bell-waiting" onClick={() => { setOpen(false); navigate('/my-notifications') }}>
                {waitingCount > 0 ? `Waiting on you (${waitingCount})` : 'Waiting on you'}
              </Button>
            </div>
          )}
          <Tabs>
            <TabList aria-label="Notification lists">
              <Tab data-testid="bell-tab-unread">{unread > 0 ? `Unread (${unread})` : 'Unread'}</Tab>
              <Tab data-testid="bell-tab-history">History</Tab>
            </TabList>
            <TabPanels>
              <TabPanel className={styles.tabPanel}>
                <div className={styles.actions}>
                  <Button kind="ghost" size="sm" disabled={unread === 0} data-testid="bell-read-all" onClick={() => read('all')}>
                    Mark all read
                  </Button>
                </div>
                <div className={styles.scroll}>
                  {list(unreadItems, 'You are all caught up. Launch requests, decisions and Pulse alerts that need you will appear here.', 'bell-unread')}
                  {more > 0 && <p className={styles.more} data-testid="bell-more">and {more} more unread, older than these. Mark all read to clear them.</p>}
                </div>
              </TabPanel>
              <TabPanel className={styles.tabPanel}>
                <div className={styles.scroll}>{list(history, 'Nothing here yet. A notification moves here once you open it.', 'bell-history')}</div>
              </TabPanel>
            </TabPanels>
          </Tabs>
          {/* The bell is the latest few; My notifications is the whole week, in sections. */}
          <div className={styles.seeAll}>
            <a href="/my-notifications" data-testid="bell-see-all" onClick={(e) => { e.preventDefault(); setOpen(false); navigate('/my-notifications') }}>
              See all
            </a>
          </div>
        </div>
        )}
      </RightPanel>
    </div>
  )
}

import { Notification } from '@carbon/icons-react'
import { Button, Popover, PopoverContent } from '@carbon/react'
import { useState, type MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMarkNotificationsRead, useMe, useNotifications } from '../api/hooks'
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

// The bell in the app header: what has happened lately that concerns this person (a launch asking for an answer, a decision, a Conversational Intelligence alert or digest),
// newest first, with a count of what is new. Opening one marks it read and goes to the page it is about. Hidden until there is a signed-in person or a demo visitor to show it to.
export function NotificationBell() {
  const me = useMe()
  const inbox = useNotifications()
  const mark = useMarkNotificationsRead()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  // The demo visitor's samples are not stored, so reading them is only remembered until the page is reloaded.
  const [seen, setSeen] = useState<Set<string>>(new Set())
  if (!me.data || !inbox.data) return null
  const demo = me.data.via === 'anonymous' || !me.data.userId
  const items = inbox.data.items.map((i) => ({ ...i, read: i.read || seen.has(i.id) }))
  const unread = items.filter((i) => !i.read).length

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

  return (
    <div className={styles.wrap} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <Popover open={open} align="bottom-end" dropShadow onRequestClose={() => setOpen(false)}>
        <Button
          kind="ghost"
          size="md"
          hasIconOnly
          renderIcon={Notification}
          iconDescription={unread ? `Notifications, ${unread} new` : 'Notifications'}
          tooltipPosition="bottom"
          className={cx(styles.button, open && styles.open)}
          aria-haspopup="true"
          aria-expanded={open}
          data-testid="bell"
          onClick={() => setOpen((o) => !o)}
        />
        {unread > 0 && (
          <span className={styles.count} data-testid="bell-count" aria-hidden>
            {unread > 9 ? '9+' : unread}
          </span>
        )}
        <PopoverContent className={styles.panel}>
          <div data-testid="bell-panel">
            <div className={styles.head}>
              <p className={styles.title}>Notifications</p>
              <Button kind="ghost" size="sm" disabled={unread === 0} data-testid="bell-read-all" onClick={() => read('all')}>
                Mark all read
              </Button>
            </div>
            {items.length === 0 ? (
              <p className={styles.empty} data-testid="bell-empty">Nothing yet. Launch requests, decisions and Conversational Intelligence alerts will appear here.</p>
            ) : (
              <ul className={styles.list}>
                {items.map((i) => (
                  <li key={i.id}>
                    <a href={i.path} data-testid="bell-item" data-read={i.read ? 'true' : 'false'} className={cx(styles.item, !i.read && styles.unread)} onClick={go(i.id, i.path)}>
                      <span className={styles.dot} aria-hidden />
                      <span className={styles.body}>
                        <span className={styles.itemTitle}>{!i.read && <span className={styles.srOnly}>New: </span>}{i.title}</span>
                        {i.detail && <span className={styles.detail}>{i.detail}</span>}
                        <span className={styles.when}>{ago(i.at)}</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

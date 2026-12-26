import { Logout, LogoSlack, Notification, Settings, TaskView, TrashCan } from '@carbon/icons-react'
import { Button, Popover, PopoverContent, Tag } from '@carbon/react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMySlack, useTrash } from '../api/hooks'
import { useRailMode } from '../shell/railMode'
import { ThemeSwitch } from '../theme/ThemeSwitch'
import { AiBadge } from './AiBadge'
import { Avatar } from './Avatar'
import { SlackConnectModal } from './SlackConnectModal'
import { signOut } from './authClient'
import styles from './AccountPanel.module.scss'

type Props = { name: string; email: string; role: string; avatarUrl: string | null }

// The signed-in person: their picture in the header; clicked, a panel with a larger picture, name, email, role and Sign out.
export function AccountPanel({ name, email, role, avatarUrl }: Props) {
  const [open, setOpen] = useState(false)
  const [slackOpen, setSlackOpen] = useState(false)
  const navigate = useNavigate()
  const slack = useMySlack()
  const trash = useTrash()
  // rail experiment (railMode.ts): the account sits at the foot of the left rail and holds the colour mode, which the header would otherwise show.
  const rail = useRailMode()
  return (
    <>
    <Popover open={open} align={rail ? 'right-end' : 'bottom-end'} dropShadow onRequestClose={() => setOpen(false)}>
      <Button kind="ghost" size="sm" className={styles.trigger} aria-label="Account" aria-haspopup="true" aria-expanded={open} data-testid="account-button" onClick={() => setOpen((o) => !o)}>
        <Avatar url={avatarUrl} name={name} />
      </Button>
      <PopoverContent className={styles.panel}>
        <div className={styles.who} data-testid="account-panel">
          <Avatar url={avatarUrl} name={name} size="lg" />
          <p className={styles.name}>{name}</p>
          <p className={styles.email}>{email}</p>
          <div className={styles.tags}>
            <Tag size="sm" type="gray">
              {role}
            </Tag>
            {role === 'owner' && <AiBadge />}
          </div>
        </div>
        <div className={styles.links}>
          {rail && <ThemeSwitch onLight />}
          <Button kind="ghost" size="md" className={styles.link} renderIcon={TaskView} data-testid="my-notifications-link" onClick={() => {
              setOpen(false)
              navigate('/my-notifications')
            }}>
            My notifications
          </Button>
          {role === 'viewer' && (
            <Button kind="ghost" size="md" className={styles.link} renderIcon={Notification} data-testid="account-notifications" onClick={() => {
                setOpen(false)
                navigate('/notifications')
              }}>
              Notifications
            </Button>
          )}
          {/* The rail has its own Settings button; only the old header layout (?nav=header) needs it here. */}
          {!rail && (role === 'owner' || role === 'editor') && (
            <Button kind="ghost" size="md" className={styles.link} renderIcon={Settings} data-testid="account-settings" onClick={() => {
                setOpen(false)
                navigate('/settings/categories')
              }}>
              Settings
            </Button>
          )}
          {(trash.data?.data.length ?? 0) > 0 && (
            <Button kind="ghost" size="md" className={styles.link} renderIcon={TrashCan} data-testid="my-deleted" onClick={() => {
                setOpen(false)
                navigate('/deleted')
              }}>
              My deleted items
            </Button>
          )}
          {slack.data?.configured && (
            <Button kind="ghost" size="md" className={styles.link} renderIcon={LogoSlack} data-testid="connect-slack" onClick={() => {
                setOpen(false)
                setSlackOpen(true)
              }}>
              {slack.data.connected ? 'Slack connected' : 'Connect Slack'}
            </Button>
          )}
          <Button kind="ghost" size="md" className={styles.link} renderIcon={Logout} onClick={() => {
              setOpen(false)
              void signOut()
            }}>
            Sign out
          </Button>
        </div>
      </PopoverContent>
    </Popover>
    <SlackConnectModal open={slackOpen} onClose={() => setSlackOpen(false)} />
    </>
  )
}

import { Locked, Login, Unlocked } from '@carbon/icons-react'
import { Button, InlineNotification, Modal, Popover, PopoverContent, Tag, TextInput } from '@carbon/react'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { friendlyMessage, getMe } from '../api/client'
import { useMe, useSignInOptions } from '../api/hooks'
import { setToken } from '../api/token'
import { ThemeSwitch } from '../theme/ThemeSwitch'
import { useRailMode } from '../shell/railMode'
import { AccountPanel } from './AccountPanel'
import { signInWith } from './authClient'
import styles from './AccessBar.module.scss'

// The "Editing unlocked" badge and the Lock button are hidden unless VITE_SHOW_ACCESS_CONTROLS=true, so a shared demo looks
// clean; editing itself works the same either way. A read-only visitor still sees how to unlock.
const showAccess = import.meta.env.VITE_SHOW_ACCESS_CONTROLS === 'true'

// Shows whether this tab can edit, and asks for the access token to unlock editing.
export function AccessBar() {
  const me = useMe()
  const signInOptions = useSignInOptions()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  // rail (railMode.ts): the demo badge sits at the foot of the left rail, so its panel opens to the right, and it holds the colour mode the header would otherwise show.
  const rail = useRailMode()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  const editing = me.data?.role === 'owner' || me.data?.role === 'editor'
  const signedIn = me.data?.via === 'session'
  // Before sign-in is the only way in, the token controls stay out of sight unless asked for; a read-only visitor of a
  // deployment without sign-in still needs them.
  const tokenControls = !signedIn && (showAccess || !me.data?.signInAvailable)

  const close = () => {
    setOpen(false)
    setValue('')
    setError(null)
  }

  // The token is checked against the API before it is remembered, so a typo never looks like success.
  const unlock = async () => {
    setChecking(true)
    setError(null)
    try {
      const who = await getMe(value.trim())
      if (who.role === 'viewer') throw new Error('That token was not accepted.')
      setToken(value.trim())
      await queryClient.invalidateQueries()
      close()
    } catch (err) {
      setError(err instanceof Error && err.message === 'That token was not accepted.' ? err.message : friendlyMessage(err))
    } finally {
      setChecking(false)
    }
  }

  const lock = async () => {
    setToken(null)
    await queryClient.invalidateQueries()
  }

  if (me.isPending) return null

  return (
    <div className={styles.bar}>
      {!signedIn && (
        <Popover open={menu} align={rail ? 'right-end' : 'bottom-end'} dropShadow onRequestClose={() => setMenu(false)}>
          <Button kind="ghost" size="sm" className={styles.trigger} aria-label="Demo account" aria-haspopup="true" aria-expanded={menu} data-testid="demo-button" onClick={() => setMenu((o) => !o)}>
            {/* Demo mode is a word, not a person: a pill badge with the avatar's gray, sized to its text (2026-12-11). */}
            <span className={styles.demoBadge} data-testid="demo-badge">Demo</span>
          </Button>
          <PopoverContent className={styles.panel}>
            <div className={styles.who} data-testid="demo-panel">
              <Tag size="sm" type={editing ? 'green' : 'gray'}>
                {editing ? 'Editing unlocked' : 'Read-only demo'}
              </Tag>
            </div>
            <div className={styles.links}>
              {rail && <ThemeSwitch onLight />}
              {me.data?.signInAvailable && (
                <Button kind="ghost" size="md" className={styles.link} renderIcon={Login} data-testid="demo-sign-in" onClick={() => signInWith(signInOptions.data?.data[0]?.id ?? 'google')}>
                  Sign in
                </Button>
              )}
              {tokenControls &&
                (editing ? (
                  showAccess && (
                    <Button kind="ghost" size="md" className={styles.link} renderIcon={Locked} onClick={() => { setMenu(false); void lock() }}>
                      Lock
                    </Button>
                  )
                ) : (
                  <Button kind="ghost" size="md" className={styles.link} renderIcon={Unlocked} onClick={() => { setMenu(false); setOpen(true) }}>
                    Unlock editing
                  </Button>
                ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
      {signedIn && me.data && (
        <AccountPanel
          name={me.data.displayName}
          email={me.data.email}
          role={me.data.role}
          avatarUrl={me.data.avatarUrl}
        />
      )}

      <Modal
        open={open}
        modalHeading="Unlock editing"
        primaryButtonText={checking ? 'Checking…' : 'Unlock'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={!value.trim() || checking}
        onRequestClose={close}
        onRequestSubmit={unlock}
        size="sm"
      >
        <p className={styles.help}>Enter the access token. It is kept in this browser tab only and is cleared when you lock or close the tab.</p>
        <TextInput
          id="access-token"
          type="password"
          labelText="Access token"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && value.trim() && !checking) unlock()
          }}
        />
        {error && <InlineNotification className={styles.error} kind="error" lowContrast hideCloseButton title="Not unlocked" subtitle={error} />}
      </Modal>
    </div>
  )
}

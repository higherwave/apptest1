import { InlineNotification, Toggle } from '@carbon/react'
import { friendlyMessage } from '../../api/client'
import { useSetTimbrePreview } from '../../api/hooks'
import { PageHero } from '../../shell/PageHero'
import styles from './Timbre.module.scss'

// Anyone Timbre is not for sees the page that does not exist: the server answers 404 to them too.
export function TimbreNotFound() {
  return (
    <div>
      <PageHero title="Page not found" description="There is nothing at this address." variant="wave" />
    </div>
  )
}

// While Timbre is off, an owner who opens this address (nothing in the app links here) gets the one switch that turns it on for the workspace.
export function TimbreOff() {
  const set = useSetTimbrePreview()
  return (
    <div>
      <PageHero title="Timbre" description="Your design system, in use. It is switched off for this workspace." variant="wave" />
      <section className={styles.off} aria-label="Switch Timbre on" data-testid="timbre-off">
        <p className={styles.itemText}>
          Timbre holds the core design system, lets designers and engineers make it their own within fixed limits, keeps every release as a numbered version, and keeps a gallery of prototypes. Only owners and editors can change anything.
          Turning it off again hides it from everyone, and nothing is deleted.
        </p>
        <Toggle id="app-timbre" data-testid="app-timbre" labelText="Use Timbre in this workspace" labelA="Off" labelB="On" toggled={false} disabled={set.isPending} onToggle={(on: boolean) => set.mutate(on)} />
        {set.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(set.error)} />}
      </section>
    </div>
  )
}

// The same switch for an owner while Timbre is on: turning it off hides Timbre from everyone and deletes nothing.
export function TimbreSwitch() {
  const set = useSetTimbrePreview()
  return (
    <section className={styles.off} aria-label="Timbre for this workspace">
      <Toggle id="app-timbre-off" data-testid="app-timbre" labelText="Use Timbre in this workspace" labelA="Off" labelB="On" toggled disabled={set.isPending} onToggle={(on: boolean) => set.mutate(on)} />
      {set.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(set.error)} />}
    </section>
  )
}

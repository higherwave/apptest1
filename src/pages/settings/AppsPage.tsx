import { Button, InlineNotification, Toggle } from '@carbon/react'
import { useNavigate } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useMe, usePulseDemo, usePulsePreview, useSetPulseDemo, useSetPulsePreview, useSetTimbrePreview, useSetup, useTimbrePreview } from '../../api/hooks'
import { T } from '../../../shared/terms.mjs'
import { ConnectionsSection } from './ConnectionsSection'
import { PulseSettings } from './PulseSettings'
import { WatchRulesCard } from './WatchRulesCard'
import styles from './NotificationsPage.module.scss'

// Settings, Apps: which apps of the suite this workspace uses, and the owner setup flow so it can be shown any time. An owner switches Pulse on or off for the whole workspace; while it is off nobody sees it,
// and while it is on owners and editors use it and anyone else sees it only when they were given view access (below).
export function AppsPage() {
  const pulse = usePulsePreview()
  const set = useSetPulsePreview()
  const demo = usePulseDemo()
  const setDemo = useSetPulseDemo()
  const setup = useSetup()
  const me = useMe()
  const isOwner = me.data?.role === 'owner' && me.data.via !== 'anonymous'
  const timbre = useTimbrePreview(isOwner)
  const setTimbre = useSetTimbrePreview()
  const navigate = useNavigate()
  return (
    <div className={styles.page}>
      <section className={styles.card} aria-label="Conversational Intelligence" data-testid="app-pulse-card">
        <h2 className={styles.head}>Conversational Intelligence</h2>
        <p className={styles.text}>
          What customers are telling you. Conversational Intelligence reads the Slack channels and Salesforce notes you choose, together with call notes you add, finds the patterns and ranks them, so research starts from what customers actually raise. Turning it on
          adds Conversational Intelligence to the Signal Flow menu for owners and editors, and for anyone you give view access to under Who can view Conversational Intelligence, below. Turning it off hides it from everyone, and nothing is deleted.
        </p>
        <Toggle
          id="app-pulse"
          data-testid="app-pulse"
          labelText="Use Conversational Intelligence in this workspace"
          labelA="Off"
          labelB="On"
          toggled={!!pulse.data?.enabled}
          disabled={!pulse.data || set.isPending}
          onToggle={(on: boolean) => set.mutate(on)}
        />
        {(pulse.isError || set.isError) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(set.error ?? pulse.error)} />}
        <p className={styles.text}>
          The read-only demo is what people see when they look at Signal Flow without signing in. Show Conversational Intelligence there and they can look through the topics, quotes and numbers, but cannot change anything or start a project. Turn this on only when what
          Conversational Intelligence holds is fine for anyone to see.
        </p>
        <Toggle
          id="app-pulse-demo"
          data-testid="app-pulse-demo"
          labelText="Show Conversational Intelligence in the read-only demo"
          labelA="Off"
          labelB="On"
          toggled={!!demo.data?.enabled}
          disabled={!demo.data || !pulse.data?.enabled || setDemo.isPending}
          onToggle={(on: boolean) => setDemo.mutate(on)}
        />
        {(demo.isError || setDemo.isError) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(setDemo.error ?? demo.error)} />}
      </section>
      {pulse.data?.enabled && <PulseSettings />}
      {pulse.data?.enabled && <WatchRulesCard />}
      {isOwner && (
        <section className={styles.card} aria-label="Harmonic" data-testid="app-timbre-card">
          <h2 className={styles.head}>Harmonic</h2>
          <p className={styles.text}>
            Your design system, in use. Harmonic holds the core design system, lets designers and engineers make it their own within fixed limits, keeps every release as a numbered version, and keeps a gallery of prototypes. Turning it on adds Harmonic
            to the menu for owners and editors. Turning it off hides it from everyone, and nothing is deleted.
          </p>
          <Toggle
            id="app-timbre"
            data-testid="app-timbre"
            labelText="Use Harmonic in this workspace"
            labelA="Off"
            labelB="On"
            toggled={!!timbre.data?.enabled}
            disabled={!timbre.data || setTimbre.isPending}
            onToggle={(on: boolean) => setTimbre.mutate(on)}
          />
          {(timbre.isError || setTimbre.isError) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(setTimbre.error ?? timbre.error)} />}
        </section>
      )}
      <ConnectionsSection />
      <section className={styles.card} aria-label="Workspace setup" data-testid="apps-setup-card">
        <h2 className={styles.head}>Workspace setup</h2>
        <p className={styles.text}>
          The guided setup for a new workspace owner: teams and people, {T.approvals}, experience categories, connections, and data and AI. It does not open by itself: owners see a Set up your workspace button in Settings until it is complete. Open it here to walk through it
          {setup.data ? (setup.data.complete ? ' (this workspace is already set up, so every step reads as done).' : ` (${setup.data.done} of ${setup.data.total} done in this workspace).`) : '.'}
        </p>
        <Button kind="tertiary" size="md" data-testid="apps-setup-open" onClick={() => navigate('/setup')}>
          Open workspace setup
        </Button>
      </section>
    </div>
  )
}

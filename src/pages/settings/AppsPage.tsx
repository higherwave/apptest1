import { Button, InlineNotification, Toggle } from '@carbon/react'
import { useNavigate } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useMe, usePulseDemo, usePulsePreview, useSetPulseDemo, useSetPulsePreview, useSetTimbreDemo, useSetTimbrePreview, useSetup, useTimbreDemo, useTimbrePreview } from '../../api/hooks'
import { T } from '../../../shared/terms.mjs'
import { HandoffSetting } from '../timbre/WorkHandoff'
import { SourcesSection } from '../timbre/SourcesPage'
import { ConnectionsSection } from './ConnectionsSection'
import { PulseSettings } from './PulseSettings'
import { SettingsTabs } from './SettingsTabs'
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
  const timbreDemo = useTimbreDemo(isOwner)
  const setTimbreDemo = useSetTimbreDemo()
  const navigate = useNavigate()
  const pulseTab = (
    <div className={styles.stack}>
        <section className={styles.card} aria-label="Pulse" data-testid="app-pulse-card">
          <h2 className={styles.head}>Pulse</h2>
          <p className={styles.text}>
            What customers are telling you. Pulse reads the Slack channels and Salesforce notes you choose, together with call notes you add, finds the patterns and ranks them, so research starts from what customers actually raise. Turning it on
            adds Pulse to the app menu (the dots at the top left) for owners and editors, and for anyone you give view access to under Who can view Pulse, below. Turning it off hides it from everyone, and nothing is deleted.
          </p>
          <Toggle
            id="app-pulse"
            data-testid="app-pulse"
            labelText="Use Pulse in this workspace"
            labelA="Off"
            labelB="On"
            toggled={!!pulse.data?.enabled}
            disabled={!pulse.data || set.isPending}
            onToggle={(on: boolean) => set.mutate(on)}
          />
          {(pulse.isError || set.isError) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(set.error ?? pulse.error)} />}
          <p className={styles.text}>
            The read-only demo is what people see when they look at Signal Flow without signing in. Show Pulse there and they can look through the topics, quotes and numbers, but cannot change anything or start a project. Turn this on only when what
            Pulse holds is fine for anyone to see.
          </p>
          <Toggle
            id="app-pulse-demo"
            data-testid="app-pulse-demo"
            labelText="Show Pulse in the read-only demo"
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
    </div>
  )
  const harmonicTab = (
    <div className={styles.stack}>
        {isOwner && (
          <section className={styles.card} aria-label="Harmonic" data-testid="app-timbre-card">
            <h2 className={styles.head}>Harmonic</h2>
            <p className={styles.text}>
              Your design system, in use. Harmonic holds the core design system, lets designers and engineers make it their own within fixed limits, keeps every release as a numbered version, and keeps a gallery of prototypes. Turning it on adds Harmonic
              to the app menu (the dots at the top left) for owners and editors. Turning it off hides it from everyone, and nothing is deleted.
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
            <p className={styles.text}>
              Show Harmonic in the read-only demo and people who look at Signal Flow without signing in can browse the design system, patterns, prototypes and checks, but cannot change anything. Turn this on only when what Harmonic holds is fine for anyone to see.
            </p>
            <Toggle
              id="app-timbre-demo"
              data-testid="app-timbre-demo"
              labelText="Show Harmonic in the read-only demo"
              labelA="Off"
              labelB="On"
              toggled={!!timbreDemo.data?.enabled}
              disabled={!timbreDemo.data || !timbre.data?.enabled || setTimbreDemo.isPending}
              onToggle={(on: boolean) => setTimbreDemo.mutate(on)}
            />
            {(timbreDemo.isError || setTimbreDemo.isError) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(setTimbreDemo.error ?? timbreDemo.error)} />}
            {!!timbre.data?.enabled && !!me.data?.currentWork && <HandoffSetting />}
          </section>
        )}
        {isOwner && !!timbre.data?.enabled && (
          <section className={styles.card} aria-label="Design system source" data-testid="app-timbre-source">
            <h2 className={styles.head}>Design system source</h2>
            <SourcesSection />
          </section>
        )}
    </div>
  )
  const generalTab = (
    <div className={styles.stack}>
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
  return (
    <div className={styles.page}>
      <SettingsTabs
        tabs={[
          { key: 'general', label: 'General', testId: 'tab-apps-general', content: generalTab },
          { key: 'pulse', label: 'Pulse', testId: 'tab-apps-pulse', content: pulseTab },
          { key: 'timbre', label: 'Harmonic', testId: 'tab-apps-timbre', content: harmonicTab },
        ]}
      />
    </div>
  )
}

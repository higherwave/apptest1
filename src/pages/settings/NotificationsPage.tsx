import { useMemo } from 'react'
import { Button, Checkbox, ComboBox, InlineNotification } from '@carbon/react'
import { Link } from 'react-router-dom'
import { useNotificationPreferences, useSaveNotificationPreferences, useSendReminderNow, useSendTestAlert, useSendSampleDigest } from '../../api/hooks'
import { PageHero } from '../../shell/PageHero'
import styles from './NotificationsPage.module.scss'

const MESSAGE = {
  sent: { kind: 'success', title: 'Reminder sent', subtitle: 'Check your inbox.' },
  nothing_left: { kind: 'info', title: 'Nothing to remind you about', subtitle: 'No project has a step left to do, so there is nothing to send.' },
  not_configured: { kind: 'warning', title: 'Email is not set up here', subtitle: 'This deployment has no email sender configured yet.' },
  failed: { kind: 'error', title: 'The reminder could not be sent', subtitle: 'The email service refused it. Try again in a minute.' },
} as const

const ALERT_MESSAGE = {
  sent: { kind: 'success', title: 'Test alert sent', subtitle: 'Check your inbox.' },
  no_topics: { kind: 'info', title: 'No topics to show yet', subtitle: 'Pulse has no ranked topic, so there is nothing to base a sample on.' },
  not_configured: { kind: 'warning', title: 'Email is not set up here', subtitle: 'This deployment has no email sender configured yet.' },
  held: { kind: 'info', title: 'Held back', subtitle: 'A temporary recipient limit is on, and it does not include your address.' },
  failed: { kind: 'error', title: 'The test alert could not be sent', subtitle: 'The email service refused it. Try again in a minute.' },
} as const

const DIGEST_MESSAGE = { ...ALERT_MESSAGE, no_topics: { kind: 'info', title: 'Nothing to show yet', subtitle: 'Nothing in the last seven days would go in your digest.' }, sent: { kind: 'success', title: 'Sample digest sent', subtitle: 'Check your inbox.' }, failed: { kind: 'error', title: 'The sample digest could not be sent', subtitle: 'The email service refused it. Try again in a minute.' } } as const

// Your own reminder settings: the daily email that lists your projects with a step still to do, each with a link to the next step.
// Owners and editors get it; the page is the same for both.
export function NotificationsPage({ standalone = false }: { /** Opened from the account menu (not inside Settings): it has a title of its own, and shows only what this person can receive. */ standalone?: boolean } = {}) {
  const prefs = useNotificationPreferences()
  const save = useSaveNotificationPreferences()
  const test = useSendReminderNow()
  const testAlert = useSendTestAlert()
  const sampleDigest = useSendSampleDigest()
  const zones = useMemo(() => (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []), [])
  const p = prefs.data
  return (
    <>
    {standalone && <PageHero title="Notifications" description="Which emails Signal Flow sends you. The bell in the header lists them either way." variant="wave" />}
    <div className={styles.page}>
      {p && (
        <>
          {p.receives && (
          <section className={styles.card} aria-label="Daily reminder" data-testid="reminder-card">
            <h2 className={styles.head}>Daily reminder</h2>
            <p className={styles.text}>
              Once a day, between 6am and 6pm your time, we email {p.email} when a project of a team you edit in has a step still to do, with a link straight to that step (grouped by team if you edit in more than one). Once a project has said the same thing three days in a row, it stops
              until something changes. Resonance is not included yet.
            </p>
            <Checkbox id="reminder-on" data-testid="reminder-on" labelText="Email me this reminder" checked={p.digestEnabled} onChange={(_, { checked }) => save.mutate({ digestEnabled: checked })} />
            <ComboBox
              id="reminder-zone"
              data-testid="reminder-zone"
              titleText="Your time zone"
              helperText={p.timeZone ? undefined : 'Not known yet. Choose one so the reminder arrives at 6am for you.'}
              items={zones}
              itemToString={(z: string | null) => z ?? ''}
              selectedItem={p.timeZone}
              onChange={({ selectedItem }: { selectedItem?: string | null }) => selectedItem && save.mutate({ timeZone: selectedItem })}
              shouldFilterItem={({ item, inputValue }: { item: string; inputValue: string | null }) => !inputValue || item.toLowerCase().includes(inputValue.toLowerCase().replace(/ /g, '_'))}
            />
          </section>
          )}
          <section className={styles.card} aria-label="Launch results" data-testid="launch-results-card">
            <h2 className={styles.head}>Launch results</h2>
            <p className={styles.text}>
              When what customers say about a launch moves (improving, no change, worse), we email {p.email} if you own the launch, cover one of its steps or started it from a Pulse topic. Each email has the verdict and the reason, with a link to the launch. The bell lists it whether or not you get the email.
            </p>
            <Checkbox id="launch-results-on" data-testid="launch-results-on" labelText="Email me when what customers say about a launch changes" checked={p.launchResultsEnabled} onChange={(_, { checked }) => save.mutate({ launchResultsEnabled: checked })} />
          </section>
          {p.receivesAlerts && (
            <section className={styles.card} aria-label="Pulse alerts" data-testid="alerts-card">
              <h2 className={styles.head}>Pulse alerts</h2>
              <p className={styles.text}>
                We email {p.email} when a topic moves into Top Priorities, starts rising fast, has a large amount of ARR behind it, or ranks high with no research yet. Each alert has the topic title and a few counts, with a link to the topic. Nothing is sent while a topic stays where it is.
              </p>
              <Checkbox id="alerts-on" data-testid="alerts-on" labelText="Email me these alerts" checked={p.alertsEnabled} onChange={(_, { checked }) => save.mutate({ alertsEnabled: checked })} />
              <div>
                <Button kind="tertiary" size="md" data-testid="alert-now" disabled={testAlert.isPending} onClick={() => testAlert.mutate()}>
                  {testAlert.isPending ? 'Sending…' : 'Send me a test alert'}
                </Button>
              </div>
              {testAlert.data && <InlineNotification hideCloseButton lowContrast data-testid="alert-result" data-outcome={testAlert.data.outcome} {...ALERT_MESSAGE[testAlert.data.outcome]} />}
              {testAlert.data?.error && <p className={styles.detail}>What the email service said: {testAlert.data.error}</p>}
              {testAlert.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Something went wrong" subtitle="The request did not go through." />}
            </section>
          )}
          {p.receivesAlerts && (
            <section className={styles.card} aria-label="Weekly digest" data-testid="weekly-card">
              <h2 className={styles.head}>Weekly digest</h2>
              <p className={styles.text}>
                Every Monday between 6am and 6pm your time, we email {p.email} a short summary of your week, with a link to <Link to="/my-notifications">My notifications</Link> for the detail. Today it has Customer topics: the Top Priorities with how far each moved, new topics, topics that left the top, and how many signals were added. Your launches and the other sections join it soon; the sample already shows them. A week where nothing moved sends nothing.
              </p>
              <Checkbox id="weekly-on" data-testid="weekly-on" labelText="Email me the weekly digest" checked={p.weeklyDigestEnabled} onChange={(_, { checked }) => save.mutate({ weeklyDigestEnabled: checked })} />
              <div>
                <Button kind="tertiary" size="md" data-testid="digest-now" disabled={sampleDigest.isPending} onClick={() => sampleDigest.mutate()}>
                  {sampleDigest.isPending ? 'Sending…' : 'Send me a sample digest'}
                </Button>
              </div>
              {sampleDigest.data && <InlineNotification hideCloseButton lowContrast data-testid="digest-result" data-outcome={sampleDigest.data.outcome} {...DIGEST_MESSAGE[sampleDigest.data.outcome]} />}
              {sampleDigest.data?.error && <p className={styles.detail}>What the email service said: {sampleDigest.data.error}</p>}
              {sampleDigest.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Something went wrong" subtitle="The request did not go through." />}
            </section>
          )}
          {p.receives && (
          <section className={styles.card} aria-label="Try it" data-testid="reminder-test-card">
            <h2 className={styles.head}>Try it now</h2>
            <p className={styles.text}>Sends you the reminder right away, whatever the time and whether or not the daily reminder is on. Handy for checking the email or showing it in a demo.</p>
            <div>
              <Button kind="tertiary" size="md" data-testid="reminder-now" disabled={test.isPending || !p.receives} onClick={() => test.mutate()}>
                {test.isPending ? 'Sending…' : 'Send me a reminder now'}
              </Button>
            </div>
            {test.data && <InlineNotification hideCloseButton lowContrast data-testid="reminder-result" data-outcome={test.data.outcome} {...MESSAGE[test.data.outcome]} />}
            {test.data?.error && (
              <p className={styles.detail} data-testid="reminder-error">
                What the email service said: {test.data.error}
              </p>
            )}
            {test.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Something went wrong" subtitle="The request did not go through." />}
          </section>
          )}
          {!p.mailConfigured && <InlineNotification hideCloseButton lowContrast kind="warning" title="Email is not set up on this deployment" subtitle="Reminders will not be sent until the mail settings are added." />}
        </>
      )}
    </div>
    </>
  )
}

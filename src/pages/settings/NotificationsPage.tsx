import { useMemo } from 'react'
import { Button, Checkbox, ComboBox, InlineNotification } from '@carbon/react'
import { Link } from 'react-router-dom'
import { useNotificationPreferences, useSaveNotificationPreferences, useSendSampleDigest } from '../../api/hooks'
import { PageHero } from '../../shell/PageHero'
import styles from './NotificationsPage.module.scss'

const DIGEST_MESSAGE = {
  sent: { kind: 'success', title: 'Sample digest sent', subtitle: 'Check your inbox.' },
  no_topics: { kind: 'info', title: 'Nothing to show yet', subtitle: 'Nothing in the last seven days would go in your digest.' },
  not_configured: { kind: 'warning', title: 'Email is not set up here', subtitle: 'This deployment has no email sender configured yet.' },
  held: { kind: 'info', title: 'Held back', subtitle: 'A temporary recipient limit is on, and it does not include your address.' },
  failed: { kind: 'error', title: 'The sample digest could not be sent', subtitle: 'The email service refused it. Try again in a minute.' },
} as const

// Your own email settings, in two lines: the weekly digest (one Monday email summarising My notifications; Pulse alerts and the daily reminder of open work
// are sections of it now) and requests that need you (always on). Everyone signed in gets both; the bell lists every message either way.
export function NotificationsPage({ standalone = false }: { /** Opened from the account menu (not inside Settings): it has a title of its own. */ standalone?: boolean } = {}) {
  const prefs = useNotificationPreferences()
  const save = useSaveNotificationPreferences()
  const sampleDigest = useSendSampleDigest()
  const zones = useMemo(() => (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []), [])
  const p = prefs.data
  return (
    <>
      {standalone && <PageHero title="Notifications" description="Which emails Signal Flow sends you. The bell in the header lists them either way." variant="wave" />}
      <div className={styles.page}>
        {p && (
          <>
            <section className={styles.card} aria-label="Weekly digest" data-testid="weekly-card">
              <h2 className={styles.head}>Weekly digest</h2>
              <p className={styles.text}>
                Every Monday between 6am and 6pm your time, we email {p.email} one short summary of your week, with a link to <Link to="/my-notifications">My notifications</Link> for the detail: anything still waiting on you, your launches, what customers say since a launch, what is due, releases you approve, customer topics and their alerts if you have Pulse, your open work, and the design system. Each message also reaches the bell as it happens. A week with nothing new in it sends nothing.
              </p>
              <Checkbox id="weekly-on" data-testid="weekly-on" labelText="Email me the weekly digest" checked={p.weeklyDigestEnabled} onChange={(_, { checked }) => save.mutate({ weeklyDigestEnabled: checked })} />
              <ComboBox
                id="reminder-zone"
                data-testid="reminder-zone"
                titleText="Your time zone"
                helperText={p.timeZone ? undefined : 'Not known yet. Choose one so the digest arrives on Monday morning for you.'}
                items={zones}
                itemToString={(z: string | null) => z ?? ''}
                selectedItem={p.timeZone}
                onChange={({ selectedItem }: { selectedItem?: string | null }) => selectedItem && save.mutate({ timeZone: selectedItem })}
                shouldFilterItem={({ item, inputValue }: { item: string; inputValue: string | null }) => !inputValue || item.toLowerCase().includes(inputValue.toLowerCase().replace(/ /g, '_'))}
              />
              <div>
                <Button kind="tertiary" size="md" data-testid="digest-now" disabled={sampleDigest.isPending} onClick={() => sampleDigest.mutate()}>
                  {sampleDigest.isPending ? 'Sending…' : 'Send me a sample digest'}
                </Button>
              </div>
              {sampleDigest.data && <InlineNotification hideCloseButton lowContrast data-testid="digest-result" data-outcome={sampleDigest.data.outcome} {...DIGEST_MESSAGE[sampleDigest.data.outcome]} />}
              {sampleDigest.data?.error && <p className={styles.detail}>What the email service said: {sampleDigest.data.error}</p>}
              {sampleDigest.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Something went wrong" subtitle="The request did not go through." />}
            </section>
            <section className={styles.card} aria-label="Requests that need you" data-testid="requests-card">
              <h2 className={styles.head}>Requests that need you</h2>
              <p className={styles.text}>
                When someone is waiting on you, we email {p.email} at once, and Slack too if you linked it: an answer asked for or asked again, a final decision ready for you, a request that has waited, cover for someone who is away, changes requested on your design system version, and the final launch decision. These are always on, since a release waits until you answer, and any still open are listed again in your Monday email.
              </p>
            </section>
            {!p.mailConfigured && <InlineNotification hideCloseButton lowContrast kind="warning" title="Email is not set up on this deployment" subtitle="Emails will not be sent until the mail settings are added." />}
          </>
        )}
      </div>
    </>
  )
}

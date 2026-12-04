import { Button, Checkbox, InlineNotification, Modal, Tag } from '@carbon/react'
import { useState } from 'react'
import { friendlyMessage, type LaunchSuccess } from '../../api/client'
import { useLaunchSuccess, useSetWatchRollout } from '../../api/hooks'
import { money } from '../pulse/money'
import { dayText } from './launchText'
import styles from './WatchSection.module.scss'

type Watch = NonNullable<LaunchSuccess['watch']>
type Check = Watch['history'][number]

export const VERDICTS: Record<Check['verdict'], { label: string; tag: 'green' | 'red' | 'gray' | 'outline' }> = {
  improving: { label: 'Improving', tag: 'green' },
  no_change: { label: 'No change', tag: 'gray' },
  worse: { label: 'Worse', tag: 'red' },
  too_early: { label: 'Too early to tell', tag: 'outline' },
  not_enough_signal: { label: 'Not enough signal', tag: 'outline' },
}
const CONFIDENCE = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' } as const
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// After a launch that came from Conversational Intelligence topics: what the accounts that raised the problem now say, judged by fixed rules (no model), read weekly and at
// 30, 60 and 90 days. It sets the status of the launch's feedback and ticket measures itself, marked automatic; a person's own reading holds until the verdict changes.
export function WatchSection({ watch, launchId, canEdit = false }: { watch: Watch; launchId: string; canEdit?: boolean }) {
  const latest = watch.latest
  const v = latest ? VERDICTS[latest.verdict] : null
  const b = watch.baseline
  return (
    <section className={styles.section} aria-labelledby="watch-heading" data-testid="watch-section">
      <p className={styles.group}>What customers are saying</p>
      <h2 id="watch-heading" className={styles.heading}>Is it working for the people who asked?</h2>
      <p className={styles.meta}>
        Watching {watch.topics.map((t) => t.title).join(', ')} since the final go on {dayText(watch.startedOn)}. It is read automatically every week and at 30, 60 and 90 days from what customers say in Conversational Intelligence.
      </p>
      <p className={styles.meta} data-testid="watch-scope" data-scope={watch.scope}>
        {watch.scope === 'words'
          ? `Only signals about what this release changes are counted: those that use at least two of its words (${watch.words.join(', ')}), so the rest of a broad topic does not blur the reading.`
          : 'The whole topic is counted: too few signals matched this release’s own words to read them apart.'}
      </p>
      {latest && v ? (
        <div className={styles.verdict} data-testid="watch-verdict" data-verdict={latest.verdict}>
          <div className={styles.head}>
            <Tag size="md" type={v.tag}>{v.label}</Tag>
            <span className={styles.meta}>{CONFIDENCE[latest.confidence]} · read {dayText(latest.checkedOn)}</span>
          </div>
          <p className={styles.reason}>{latest.reason}</p>
        </div>
      ) : (
        <p className={styles.empty} data-testid="watch-pending">The first reading is made within the hour.</p>
      )}
      <dl className={styles.facts}>
        <div>
          <dt className={styles.meta}>Before launch</dt>
          <dd className={styles.value}>{plural(b.cohort, 'signal', 'signals')} from {plural(b.cohortAccounts, 'account', 'accounts')} in {b.days} days</dd>
        </div>
        <div>
          <dt className={styles.meta}>Accounts watched</dt>
          <dd className={styles.value}>{watch.cohortAccounts}</dd>
        </div>
        {latest && (
          <div>
            <dt className={styles.meta}>Since the go</dt>
            <dd className={styles.value}>{latest.counts.cohort} heard, about {latest.counts.expected} expected, in {plural(latest.counts.days, 'day', 'days')}</dd>
          </div>
        )}
      </dl>
      <p className={styles.meta}>
        Silence is not counted as success: “improving” needs enough signal before launch for the quiet to mean something.{' '}
        {watch.reached ? `Only the ${watch.reached.length} of ${watch.cohort.length} accounts that have the release are counted.` : 'It assumes the release reached all of these accounts.'}
      </p>
      {canEdit && <RolloutControl watch={watch} launchId={launchId} />}
      {watch.arr && <RevenueBehind arr={watch.arr} />}
      {watch.others.length > 0 && (
        <p className={styles.meta} data-testid="watch-others">
          Another launch is watching the same {watch.others.length === 1 ? 'topic' : 'topics'}: {watch.others.map((o) => `${o.launchName} (from ${dayText(o.startedOn)})`).join(', ')}. What customers say is shared between them, so each reading may reflect both.
        </p>
      )}
      {watch.history.length > 1 && (
        <ol className={styles.history} aria-label="Earlier readings" data-testid="watch-history">
          {[...watch.history].reverse().map((c) => (
            <li key={c.checkedOn} className={styles.row}>
              <span className={styles.meta}>{dayText(c.checkedOn)}</span>
              <Tag size="sm" type={VERDICTS[c.verdict].tag}>{VERDICTS[c.verdict].label}</Tag>
              <span className={styles.meta}>{c.counts.cohort} heard, about {c.counts.expected} expected</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

// The top of the Product Brief: the latest reading in one line, so someone reading the brief after launch sees whether it worked without opening another tab. Shows nothing until there is a reading.
export function BriefVerdict({ launchId }: { launchId: string }) {
  const q = useLaunchSuccess(launchId)
  const latest = q.data?.watch?.latest
  if (!q.data?.watch || !latest) return null
  const v = VERDICTS[latest.verdict]
  return (
    <div className={styles.verdict} data-testid="brief-verdict" data-verdict={latest.verdict}>
      <div className={styles.head}>
        <Tag size="md" type={v.tag}>{v.label}</Tag>
        <span className={styles.meta}>What customers say after launch · {CONFIDENCE[latest.confidence]} · read {dayText(latest.checkedOn)}</span>
      </div>
      <p className={styles.reason}>{latest.reason}</p>
      <p className={styles.meta}>The full reading, with the counts and the history, is on the How will we know it worked? tab.</p>
    </div>
  )
}

// Who has the release. By default every account that raised the problem is counted; when only some have it (a staged rollout, a pilot group), naming them keeps the quiet of the
// others from counting as success. The verdict is read again as soon as it is saved, judged on those accounts and what they said before launch.
function RolloutControl({ watch, launchId }: { watch: Watch; launchId: string }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const save = useSetWatchRollout(launchId)
  const start = () => {
    setPicked(watch.reached ?? watch.cohort.map((a) => a.id))
    save.reset()
    setOpen(true)
  }
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)))
  return (
    <>
      <div>
        <Button kind="tertiary" size="md" data-testid="rollout-open" onClick={start}>
          {watch.reached ? 'Change who has the release' : 'Only some accounts have it?'}
        </Button>
      </div>
      <Modal
        open={open}
        modalHeading="Who has the release?"
        primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={picked.length === 0 || save.isPending}
        onRequestClose={() => setOpen(false)}
        onRequestSubmit={() => save.mutate(picked.length === watch.cohort.length ? null : picked, { onSuccess: () => setOpen(false) })}
        size="sm"
      >
        <p className={styles.meta}>Tick the accounts that have it. Only they are counted, against what they said before launch, so accounts it has not reached cannot make it look like it worked.</p>
        <fieldset className={styles.accounts} data-testid="rollout-accounts">
          <legend className={styles.meta}>Accounts that raised the problem before launch</legend>
          {watch.cohort.map((a) => (
            <Checkbox key={a.id} id={`rollout-${a.id}`} labelText={a.name} checked={picked.includes(a.id)} onChange={(_, { checked }) => toggle(a.id, checked)} />
          ))}
        </fieldset>
        {save.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(save.error)} />}
      </Modal>
    </>
  )
}

// The ARR behind the accounts, for people who may see Conversational Intelligence's ARR. It says what the verdict is worth and never changes it. Quiet is only counted when the account would
// normally have raised the problem by now; accounts the release has not reached are kept apart so their revenue is never counted as won.
function RevenueBehind({ arr }: { arr: NonNullable<Watch['arr']> }) {
  const rows = [
    { key: 'quiet', label: 'Gone quiet', note: 'said nothing since the go, when they would normally have by now', g: arr.quiet },
    { key: 'still', label: 'Still raising it', note: 'have said it again since the go', g: arr.still },
    { key: 'unclear', label: 'Too soon to say', note: 'said nothing, but too little was expected from them to mean anything', g: arr.unclear },
    { key: 'not_reached', label: 'Not reached yet', note: 'do not have the release, so their quiet is not counted', g: arr.notReached },
  ].filter((r) => r.g.accounts > 0)
  if (rows.length === 0) return null
  return (
    <div className={styles.revenue} data-testid="watch-arr">
      <p className={styles.group}>The revenue behind it</p>
      <dl className={styles.facts}>
        {rows.map((r) => (
          <div key={r.key} data-testid={`watch-arr-${r.key}`}>
            <dt className={styles.meta}>{r.label}</dt>
            <dd className={styles.value}>{money(r.g.arr)} from {plural(r.g.accounts, 'account', 'accounts')}</dd>
            <dd className={styles.meta}>{r.note}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.meta}>
        ARR is copied from Salesforce and only shown to people who may see it in Conversational Intelligence. It shows what the reading is worth and never changes it.
        {arr.withoutArr > 0 ? ` ${plural(arr.withoutArr, 'account has', 'accounts have')} no match in Salesforce, so no ARR is counted for ${arr.withoutArr === 1 ? 'it' : 'them'}.` : ''}
      </p>
    </div>
  )
}

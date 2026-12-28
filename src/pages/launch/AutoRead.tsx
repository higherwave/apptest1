import { Button, Checkbox, InlineNotification, Toggle } from '@carbon/react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { friendlyMessage, type LaunchAutoRead, type LaunchMeasure } from '../../api/client'
import { useConfirmReadings, useSetAutoRead } from '../../api/hooks'
import panel from '../../components/PanelParts.module.scss'
import { RightPanel } from '../../components/RightPanel'
import { readingText } from '../../../shared/measure.mjs'
import { STATUS_TEXT } from './ImportReadings'
import { dayText } from './launchText'
import styles from './AutoRead.module.scss'
import readings from './ImportReadings.module.scss'

type Waiting = LaunchAutoRead['waiting'][number]

// What a scheduled read left for a person: a suggested status starts ticked, a changed value does not.
function ConfirmPanel({ launchId, waiting, measures, onClose }: { launchId: string; waiting: Waiting[]; measures: LaunchMeasure[]; onClose: () => void }) {
  const confirm = useConfirmReadings(launchId)
  const [ticked, setTicked] = useState(() => waiting.filter((w) => w.kind === 'status').map((w) => w.key))
  const unit = (id: string) => measures.find((m) => m.id === id)?.unit ?? null
  const title = (w: Waiting) =>
    w.kind === 'status' ? `${w.code}: change status to ${STATUS_TEXT[w.status!]}` : `${w.code}: replace the ${dayText(w.on)} value, ${readingText(w.previous!, unit(w.measureId))} with ${readingText(w.value, unit(w.measureId))}`
  const why = (w: Waiting) =>
    w.kind === 'status' ? `${readingText(w.value, unit(w.measureId))} on day ${w.day}.${w.status === 'on_target' ? ' It can become Worked from day 90.' : ''}` : 'Snowflake now has a different value for a day already saved.'
  const run = async () => {
    try {
      await confirm.mutateAsync({ seen: waiting.map((w) => w.key), accept: ticked })
      onClose()
    } catch {
      /* shown below */
    }
  }
  return (
    <RightPanel open heading="Waiting for you" label="Readings from Snowflake" wide onClose={onClose}>
      <div className={panel.body} data-testid="confirm-readings">
        <div className={`${panel.scroll} ${readings.body}`}>
          {waiting.map((w, i) => (
            <div key={w.key} className={styles.item}>
              <Checkbox id={`confirm-${i}`} labelText={title(w)} checked={ticked.includes(w.key)} onChange={(_, { checked }) => setTicked(checked ? [...ticked, w.key] : ticked.filter((k) => k !== w.key))} />
              <p className={styles.why}>{why(w)}</p>
            </div>
          ))}
          <p className={readings.small}>Anything left unticked stays as it is and is not asked again unless the value changes.</p>
          {confirm.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={friendlyMessage(confirm.error)} />}
        </div>
        <div className={panel.actions}>
          <Button kind="ghost" size="md" onClick={onClose}>Later</Button>
          <Button kind="primary" size="md" data-testid="confirm-save" disabled={confirm.isPending} onClick={() => void run()}>{confirm.isPending ? 'Saving…' : 'Confirm'}</Button>
        </div>
      </div>
    </RightPanel>
  )
}

// Scheduled reading for one launch: the switch, what is waiting, and what went wrong.
export function AutoReadSection({ launchId, auto, measures }: { launchId: string; auto: LaunchAutoRead; measures: LaunchMeasure[] }) {
  const set = useSetAutoRead(launchId)
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const count = auto.waiting.length
  const state = !auto.on
    ? `Every Monday, and on day 30, 60 and 90. Stops at day 180.`
    : auto.lastReadOn
      ? `${auto.nextOn ? `Next read ${dayText(auto.nextOn)}` : `Finished: day 180 was ${dayText(auto.endsOn)}`} · last read ${dayText(auto.lastReadOn)}, ${auto.lastNew} new ${auto.lastNew === 1 ? 'reading' : 'readings'}`
      : auto.nextOn
        ? 'First read within a few hours.'
        : `Finished: day 180 was ${dayText(auto.endsOn)}.`
  return (
    <>
      <div className={styles.card} data-testid="auto-read">
        <div>
          <p id="auto-read-title" className={styles.title}>Read from Snowflake automatically</p>
          <p className={styles.why} data-testid="auto-read-state">{state}</p>
          {auto.on && <p className={styles.why}>New readings are saved for you. A status, or a change to a saved value, waits for you.</p>}
        </div>
        <Toggle id="auto-read" size="sm" aria-labelledby="auto-read-title" labelA="Off" labelB="On" toggled={auto.on} disabled={set.isPending} onToggle={(on) => set.mutate(on)} />
      </div>
      {set.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not changed" subtitle={friendlyMessage(set.error)} />}
      {count > 0 && (
        <div className={styles.waiting}>
          <InlineNotification kind="info" lowContrast hideCloseButton title={`${count} ${count === 1 ? 'thing' : 'things'} to confirm`} subtitle="From a scheduled read." data-testid="auto-waiting" />
          <Button kind="primary" size="md" data-testid="auto-review" onClick={() => setConfirming(true)}>Review</Button>
        </div>
      )}
      {auto.problem && (
        <div className={styles.waiting}>
          <InlineNotification kind="warning" lowContrast hideCloseButton title="Snowflake could not be read" subtitle={`${auto.problem.message} Failing since ${dayText(auto.problem.since)}. Saved readings are unchanged.`} data-testid="auto-problem" />
          <Button kind="tertiary" size="md" onClick={() => navigate('/settings/apps')}>Open Settings</Button>
        </div>
      )}
      {auto.missing.length > 0 && <InlineNotification kind="warning" lowContrast hideCloseButton title={`${auto.missing.join(', ')} ${auto.missing.length === 1 ? 'is' : 'are'} not in the view`} subtitle="The other measures were read. Change the name in Snowflake below, or ask your data team to add it." />}
      {confirming && count > 0 && <ConfirmPanel launchId={launchId} waiting={auto.waiting} measures={measures} onClose={() => setConfirming(false)} />}
    </>
  )
}

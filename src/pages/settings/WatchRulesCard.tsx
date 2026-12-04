import { Button, InlineNotification, TextInput } from '@carbon/react'
import { useState } from 'react'
import { friendlyMessage } from '../../api/client'
import { useSaveWatchRules, useWatchRules } from '../../api/hooks'
import styles from './NotificationsPage.module.scss'

const FIELDS = [
  { key: 'MIN_DAYS', label: 'Days before a verdict', help: 'A launch younger than this reads "too early to tell".' },
  { key: 'MIN_BASELINE_SIGNALS', label: 'Signals needed before launch', help: 'From the accounts that raised the problem. Fewer reads "not enough signal".' },
  { key: 'MIN_BASELINE_ACCOUNTS', label: 'Accounts needed before launch', help: 'How many different accounts those signals must come from.' },
  { key: 'IMPROVING_RATIO', label: 'Improving at or below', help: 'Pace after launch divided by pace before. 0.6 means 40% quieter.' },
  { key: 'WORSE_RATIO', label: 'Worse at or above', help: 'The same ratio. 1.4 means 40% louder.' },
] as const

// Settings, Apps (owners): the numbers the closed loop uses to judge a launch from what customers say. Defaults are safe; the limits keep a verdict from being easy to get by accident
// (the floors on signal volume cannot be set to nothing). Changing them affects the next reading of every watch, not the readings already kept.
export function WatchRulesCard() {
  const rules = useWatchRules()
  const save = useSaveWatchRules()
  const [draft, setDraft] = useState<Record<string, string>>({})
  const r = rules.data
  if (!r) return null
  const shown = (k: string) => draft[k] ?? String(r.values[k])
  const dirty = FIELDS.some((f) => draft[f.key] !== undefined && Number(draft[f.key]) !== r.values[f.key])
  const bad = (k: (typeof FIELDS)[number]['key']) => {
    const lim = r.limits[k]
    const v = Number(draft[k])
    return draft[k] !== undefined && (draft[k].trim() === '' || !Number.isFinite(v) || v < lim.min || v > lim.max || (lim.integer && !Number.isInteger(v)))
  }
  const anyBad = FIELDS.some((f) => bad(f.key))
  const send = () => {
    const body: Record<string, number> = {}
    for (const f of FIELDS) if (draft[f.key] !== undefined && Number(draft[f.key]) !== r.values[f.key]) body[f.key] = Number(draft[f.key])
    save.mutate(body, { onSuccess: () => setDraft({}) })
  }
  return (
    <section className={styles.card} aria-label="Launch watch rules" data-testid="watch-rules-card">
      <h2 className={styles.head}>How a launch is judged</h2>
      <p className={styles.text}>
        After a launch that came from Conversational Intelligence, the accounts that raised the problem are watched. These numbers decide what counts as improving or worse. They apply to the next reading of every watch; readings already kept stay as they were. The defaults suit most workspaces.
      </p>
      {FIELDS.map((f) => {
        const lim = r.limits[f.key]
        const invalid = bad(f.key)
        return (
          <TextInput
            key={f.key}
            id={`watch-rule-${f.key}`}
            data-testid={`watch-rule-${f.key}`}
            labelText={f.label}
            helperText={`${f.help} From ${lim.min} to ${lim.max}; the default is ${r.defaults[f.key]}.`}
            inputMode="decimal"
            value={shown(f.key)}
            invalid={invalid}
            invalidText={`Enter ${lim.integer ? 'a whole number' : 'a number'} from ${lim.min} to ${lim.max}.`}
            onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
          />
        )
      })}
      <div className={styles.row}>
        <Button kind="primary" size="md" data-testid="watch-rules-save" disabled={!dirty || anyBad || save.isPending} onClick={send}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button kind="tertiary" size="md" data-testid="watch-rules-reset" disabled={r.changed.length === 0 || save.isPending} onClick={() => save.mutate({ reset: true }, { onSuccess: () => setDraft({}) })}>
          Back to the defaults
        </Button>
      </div>
      {save.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(save.error)} />}
    </section>
  )
}

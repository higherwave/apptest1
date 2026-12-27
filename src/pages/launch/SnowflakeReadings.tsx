import { Button, InlineNotification, Loading, Tag, TextInput } from '@carbon/react'
import { useEffect, useState } from 'react'
import { friendlyMessage, type LaunchMeasure, type LaunchSnowflake } from '../../api/client'
import { useImportSnowflake, useSaveSourceName, useSnowflakePreview } from '../../api/hooks'
import { RightPanel } from '../../components/RightPanel'
import panel from '../../components/PanelParts.module.scss'
import { ReadingsPlan } from './ImportReadings'
import { dayText } from './launchText'
import styles from './ImportReadings.module.scss'

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : one + 's'}`

// The name one measure has in the Snowflake view, and whether the view has it. It starts as the measure's code.
export function SnowflakeName({ launchId, m, index, found }: { launchId: string; m: LaunchMeasure; index: number; found: LaunchSnowflake['names'][number] | null }) {
  const save = useSaveSourceName(launchId)
  const current = m.sourceName ?? m.code
  const [name, setName] = useState(current)
  useEffect(() => setName(current), [current])
  const changed = name.trim() !== current
  return (
    <div className={styles.sourceName}>
      <TextInput id={`snowflake-name-${index}`} data-testid={`snowflake-name-${index}`} size="sm" labelText="Name in Snowflake" value={name} onChange={(e) => setName(e.target.value)} />
      {changed ? (
        <Button kind="tertiary" size="sm" data-testid={`snowflake-name-save-${index}`} disabled={save.isPending} onClick={() => save.mutate({ measureId: m.id, name: name.trim() || null })}>Save name</Button>
      ) : (
        found && <Tag size="sm" type={found.found ? 'green' : 'warm-gray'} data-testid={`snowflake-found-${index}`}>{found.found ? `Found${found.latest ? ` · latest ${dayText(found.latest)}` : ''}` : 'Not in the view'}</Tag>
      )}
      {save.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={friendlyMessage(save.error)} />}
    </div>
  )
}

// Readings from Snowflake: read since the go, see what each would do, then save. Nothing is saved before that.
export function SnowflakeReadings({ launchId, measures, open, onClose }: { launchId: string; measures: LaunchMeasure[]; open: boolean; onClose: () => void }) {
  const preview = useSnowflakePreview(launchId, open)
  const save = useImportSnowflake(launchId)
  const [keep, setKeep] = useState<string[]>([])
  const close = () => {
    setKeep([])
    save.reset()
    onClose()
  }
  const plan = preview.isFetching ? undefined : preview.data
  const saving = plan ? plan.rows.filter((r) => r.outcome === 'new' || r.outcome === 'replaces').length : 0
  const same = plan ? plan.rows.filter((r) => r.outcome === 'same').length : 0
  const skipped = plan ? plan.rows.length - saving - same : 0
  const again = async () => {
    save.reset()
    setKeep([])
    await preview.refetch()
  }
  const run = async () => {
    if (!plan) return
    try {
      await save.mutateAsync({ stamp: plan.stamp, keep })
      close()
    } catch {
      /* shown below */
    }
  }
  return (
    <RightPanel open={open} heading="Check before saving" label="Readings from Snowflake" wide onClose={close}>
      <div className={panel.body} data-testid="snowflake-readings">
        <div className={`${panel.scroll} ${styles.body}`}>
          {preview.isFetching && <Loading small withOverlay={false} description="Reading Snowflake" />}
          {!preview.isFetching && preview.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Snowflake could not be read" subtitle={friendlyMessage(preview.error)} data-testid="snowflake-read-problem" />}
          {plan && (
            <>
              <p className={styles.summary} data-testid="snowflake-summary">
                {plan.rows.length === 0 ? 'Snowflake has no readings for these measures since the go.' : `${plural(saving, 'reading')} will be saved.${same ? ` ${same} already here.` : ''}${skipped ? ` ${plural(skipped, 'row')} will be skipped.` : ''}`}
              </p>
              <p className={styles.small}>{plan.view} · since the go on {dayText(plan.since)}</p>
              <ReadingsPlan plan={plan} measures={measures} keep={keep} onKeep={setKeep} labelOf={(m) => m.sourceName ?? m.code} />
              <p className={styles.small}>Saved readings are labelled “From Snowflake”.</p>
              {save.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={friendlyMessage(save.error)} />}
            </>
          )}
        </div>
        <div className={panel.actions}>
          <Button kind="ghost" size="md" onClick={close}>Cancel</Button>
          {(preview.isError || save.isError) && <Button kind="tertiary" size="md" onClick={() => void again()}>Read again</Button>}
          <Button kind="primary" size="md" data-testid="snowflake-save" disabled={!saving || save.isPending} onClick={() => void run()}>
            {save.isPending ? 'Saving…' : `Save ${plural(saving, 'reading')}`}
          </Button>
        </div>
      </div>
    </RightPanel>
  )
}

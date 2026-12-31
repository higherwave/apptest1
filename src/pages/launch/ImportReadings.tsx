import { Button, Checkbox, FileUploaderDropContainer, InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { useState } from 'react'
import { friendlyMessage, type LaunchMeasure, type ReadingsPreview } from '../../api/client'
import { useImportReadings, usePreviewReadings } from '../../api/hooks'
import { RightPanel } from '../../components/RightPanel'
import table from '../../components/DataTable.module.scss'
import panel from '../../components/PanelParts.module.scss'
import { templateCsv } from '../../../shared/measure-import.mjs'
import { MEASURE_KINDS, readingText } from '../../../shared/measure.mjs'
import { dayText } from './launchText'
import styles from './ImportReadings.module.scss'

export const STATUS_TEXT = { worked: 'Worked', needs_attention: 'Needs attention', on_target: 'On target', too_early: 'Too early to tell' } as const
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : one + 's'}`

export function downloadTemplate(measures: LaunchMeasure[]) {
  const url = URL.createObjectURL(new Blob([templateCsv(measures)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'readings-template.csv'
  a.click()
  URL.revokeObjectURL(url)
}

type Plan = Pick<ReadingsPreview, 'rows' | 'suggestions'>

// What a source's rows would do, and the statuses they suggest (all ticked until a person unticks one). `labelOf` is the name a measure goes by in that source.
export function ReadingsPlan({ plan, measures, keep, onKeep, labelOf }: { plan: Plan; measures: LaunchMeasure[]; keep: string[]; onKeep: (next: string[]) => void; labelOf?: (m: LaunchMeasure) => string }) {
  const byId = new Map(measures.map((m) => [m.id, m]))
  const label = (id: string | null, code: string) => {
    const m = id ? byId.get(id) : undefined
    return m && labelOf ? labelOf(m) : code
  }
  const nameOf = (id: string | null) => {
    const m = id ? byId.get(id) : undefined
    return m ? [MEASURE_KINDS.find((k) => k.key === m.metricKind)?.label, m.detail].filter(Boolean).join(': ') : ''
  }
  return (
    <>
    {plan.rows.length > 0 && (
      <TableContainer className={table.table}>
        <Table size="lg" aria-label="What the file will do">
          <TableHead>
            <TableRow>
              <TableHeader>Measure</TableHeader>
              <TableHeader>Date</TableHeader>
              <TableHeader>Value</TableHeader>
              <TableHeader>What happens</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {plan.rows.map((r, i) => (
              <TableRow key={i} data-outcome={r.outcome}>
                <TableCell>
                  {label(r.measureId, r.code) || '–'}
                  {nameOf(r.measureId) && <span className={styles.name}>{nameOf(r.measureId)}</span>}
                </TableCell>
                <TableCell>{/^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.reason !== 'Date not readable' ? dayText(r.date) : r.date || '–'}</TableCell>
                <TableCell>{readingText(r.value, byId.get(r.measureId ?? '')?.unit ?? null) || '–'}</TableCell>
                <TableCell>
                  <Tag size="sm" type={r.outcome === 'new' ? 'green' : r.outcome === 'replaces' ? 'warm-gray' : r.outcome === 'same' ? 'gray' : 'red'}>{r.outcome === 'new' ? 'New' : r.outcome === 'replaces' ? `Replaces ${r.previous || 'a reading'}` : r.outcome === 'same' ? 'Already here' : r.reason}</Tag>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    )}
    {plan.suggestions.length > 0 && (
      <fieldset className={styles.suggestions}>
        <legend className={styles.legend}>Suggested status, from the latest reading</legend>
        {plan.suggestions.map((s) => (
          <Checkbox key={s.measureId} id={`suggest-${s.measureId}`} labelText={`${label(s.measureId, s.code)}: ${STATUS_TEXT[s.status]} (${readingText(s.value, byId.get(s.measureId)?.unit ?? null)} on day ${s.day})`} checked={!keep.includes(s.measureId)} onChange={(_, { checked }) => onKeep(checked ? keep.filter((k) => k !== s.measureId) : [...keep, s.measureId])} />
        ))}
        <p className={styles.small}>Untick a suggestion to keep the status as it is. You can change any status later.</p>
      </fieldset>
    )}
    </>
  )
}

// Readings from a file (measure, date, value): choose it, see what each row would do and the statuses it suggests, then save. Nothing is saved before that.
export function ImportReadings({ launchId, measures, open, onClose }: { launchId: string; measures: LaunchMeasure[]; open: boolean; onClose: () => void }) {
  const preview = usePreviewReadings(launchId)
  const save = useImportReadings(launchId)
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null)
  const [plan, setPlan] = useState<ReadingsPreview | null>(null)
  const [keep, setKeep] = useState<string[]>([])
  const [problem, setProblem] = useState<string | null>(null)

  const reset = () => {
    setFile(null)
    setPlan(null)
    setKeep([])
    setProblem(null)
    preview.reset()
    save.reset()
  }
  const close = () => {
    reset()
    onClose()
  }
  const choose = async (f: File | undefined) => {
    if (!f) return
    reset()
    if (f.size > 200_000) return setProblem('The file is too large. Keep it to 1,000 rows.')
    const csv = await f.text()
    setFile({ name: f.name, csv })
    try {
      setPlan(await preview.mutateAsync(csv))
    } catch (err) {
      setProblem(friendlyMessage(err))
    }
  }
  const run = async () => {
    if (!file) return
    try {
      await save.mutateAsync({ csv: file.csv, keep })
      close()
    } catch {
      /* shown below */
    }
  }
  const saving = plan ? plan.rows.filter((r) => r.outcome !== 'skipped').length : 0
  const skipped = plan ? plan.rows.length - saving : 0
  return (
    <RightPanel open={open} heading={plan ? 'Check before saving' : 'Import readings'} label="Readings from a file" wide={!!plan} onClose={close}>
      <div className={panel.body} data-testid="import-readings">
        <div className={`${panel.scroll} ${styles.body}`}>
          {!plan && (
            <>
              <p className={styles.text}>Upload a CSV with one row for each reading. It needs three columns: measure, date and value. Dates are written like 2027-01-12.</p>
              <pre className={styles.sample}>{`measure,date,value\n${measures[0]?.code ?? 'M-1001'},2027-01-12,48`}</pre>
              <div>
                <Button kind="tertiary" size="md" onClick={() => downloadTemplate(measures)}>Download template</Button>
              </div>
              <p className={styles.small}>The template lists this launch’s measures and what each one means. Extra columns are ignored.</p>
              <div className={styles.drop} data-testid="import-file">
                <FileUploaderDropContainer accept={['.csv']} labelText={preview.isPending ? 'Reading…' : 'Drop a CSV here, or click to choose one'} disabled={preview.isPending} onAddFiles={(_, { addedFiles }) => void choose(addedFiles[0])} />
              </div>
              <p className={styles.small}>Up to 1,000 rows. Nothing is saved until you have checked the preview.</p>
            </>
          )}
          {problem && <InlineNotification kind="error" lowContrast hideCloseButton title="That file cannot be used" subtitle={problem} data-testid="import-problem" />}
          {plan && (
            <>
              <p className={styles.summary} data-testid="import-summary">{plural(saving, 'reading')} will be saved. {skipped ? `${plural(skipped, 'row')} will be skipped.` : ''}</p>
              <p className={styles.small}>{file?.name}</p>
              <ReadingsPlan plan={plan} measures={measures} keep={keep} onKeep={setKeep} />
              {save.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={friendlyMessage(save.error)} />}
            </>
          )}
        </div>
        <div className={panel.actions}>
          <Button kind="ghost" size="md" onClick={plan ? reset : close}>{plan ? 'Back' : 'Cancel'}</Button>
          {plan && (
            <Button kind="primary" size="md" data-testid="import-save" disabled={!saving || save.isPending} onClick={() => void run()}>
              {save.isPending ? 'Saving…' : `Save ${plural(saving, 'reading')}`}
            </Button>
          )}
        </div>
      </div>
    </RightPanel>
  )
}

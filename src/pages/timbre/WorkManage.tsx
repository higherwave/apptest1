import { useState } from 'react'
import { Button, DatePicker, DatePickerInput, Dropdown, InlineNotification, Modal, Search, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@carbon/react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { friendlyMessage, type WorkDesign, type WorkLogFilter } from '../../api/client'
import { T } from '../../../shared/terms.mjs'
import { useDeleteWorkDesign, useMe, useWorkLog } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { TimbreNotFound } from './TimbreNotFound'
import { LogsHeader } from './DesignSystemHeader'
import base from './Timbre.module.scss'
import table from '../../components/DataTable.module.scss'
import styles from './CurrentWork.module.scss'
import { EmptyNote } from '../../components/EmptyState'

// Current work, slice 8 (David, 2026-12-16): what an owner manages. Deleting a
// whole design (it goes to the Trash for 90 days, and nothing final, in review, in the gallery or used by a requirement can be deleted), and the log.

/** Owners only. Moves the design to the Trash; refused, with the reason, while any of its versions is protected. */
export function DeleteDesign({ design, open, onClose }: { design: WorkDesign; open: boolean; onClose: () => void }) {
  const del = useDeleteWorkDesign()
  const navigate = useNavigate()
  const close = () => { del.reset(); onClose() }
  return (
    <Modal
      open={open}
      size="sm"
      danger alert
      modalHeading={`Delete ${design.name}?`}
      modalLabel="Current work"
      primaryButtonText={del.isPending ? 'Deleting…' : 'Delete'}
      secondaryButtonText="Keep it"
      primaryButtonDisabled={del.isPending}
      onRequestSubmit={async () => {
        try {
          await del.mutateAsync(design.id)
          onClose()
          navigate('/timbre')
        } catch {
          /* shown below */
        }
      }}
      onRequestClose={close}
      onSecondarySubmit={close}
    >
      <p className={styles.muted}>All {design.versions.length === 1 ? 'one version' : `${design.versions.length} versions`} move to the Trash. You can restore the design there for 90 days; after that its files are removed for good.</p>
      {del.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not deleted" subtitle={friendlyMessage(del.error)} data-testid="work-delete-error" />}
    </Modal>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// The kinds of action the log can be narrowed to (the server's list, in current-work-manage.ts).
const ACTIONS: { id: NonNullable<WorkLogFilter['action']> | ''; label: string }[] = [
  { id: '', label: 'Any action' }, { id: 'uploads', label: 'Uploads and changes' }, { id: 'checks', label: 'Checks' }, { id: 'final', label: 'Final flags' }, { id: 'approvals', label: T.Approvals },
  { id: 'links', label: 'Links and publish tokens' }, { id: 'handoff', label: 'Downloads and handoff' }, { id: 'gallery', label: 'Gallery and monitoring' }, { id: 'deletions', label: 'Deletions and restores' }, { id: 'settings', label: 'Settings' },
]
// The address holds days (2026-12-17); the server is asked for the reader's own start and end of those days.
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dayOf = (key: string | null, end = false) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key ?? '')
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), ...(end ? [23, 59, 59, 999] as const : [0, 0, 0, 0] as const)) : undefined
}

export function WorkLogPage() {
  const me = useMe()
  const owner = me.data?.timbre === 'owner' && !!me.data.currentWork
  const [params, setParams] = useSearchParams()
  const fromDay = dayOf(params.get('from'))
  const toDay = dayOf(params.get('to'), true)
  const person = params.get('person') ?? ''
  const action = ACTIONS.find((a) => a.id === params.get('action')) ?? ACTIONS[0]
  const q = params.get('q') ?? ''
  const [cleared, setCleared] = useState(0)
  const log = useWorkLog({ from: fromDay?.toISOString(), to: toDay?.toISOString(), person: person || undefined, action: action.id || undefined, q: q.trim() || undefined }, owner)
  const set = (next: Record<string, string>) =>
    setParams((current) => {
      const p = new URLSearchParams(current)
      for (const [k, v] of Object.entries(next)) if (v) p.set(k, v); else p.delete(k)
      return p
    }, { replace: true })
  if (!me.data) return null
  if (!owner) return <TimbreNotFound />
  const people = [{ id: '', name: 'Anyone' }, ...(log.data?.people ?? [])]
  const filtered = ['from', 'to', 'person', 'action', 'q'].some((k) => params.get(k))
  const count = log.data?.entries.length ?? 0
  return (
    <div className={base.page}>
      <LogsHeader />
      <p className={base.intro}>{`What was done in Current work: uploads, links, final flags, ${T.approvals}, gallery changes, downloads, deletions and restores, and changes to the storage allowance. Kept for 12 months.`}</p>
      <div className={styles.logFilters}>
        <Search size="md" labelText="Search by design name" placeholder="Search by design name" value={q} onChange={(e) => set({ q: e.target.value })} data-testid="work-log-q" />
        <Dropdown id="work-log-person" titleText="Person" hideLabel label="Anyone" size="md" items={people} itemToString={(o) => o?.name ?? ''} selectedItem={people.find((p) => p.id === person) ?? people[0]} onChange={({ selectedItem }) => set({ person: selectedItem?.id ?? '' })} />
        <Dropdown id="work-log-action" titleText="Action" hideLabel label="Any action" size="md" items={ACTIONS} itemToString={(o) => o?.label ?? ''} selectedItem={action} onChange={({ selectedItem }) => set({ action: selectedItem?.id ?? '' })} />
        {/* Keyed on the number of clears, so "Clear filters" empties the boxes too. Never on the dates: a new picker between the two clicks would lose the second. */}
        <DatePicker key={cleared} datePickerType="range" value={[fromDay, toDay].filter((d): d is Date => !!d)} onChange={([start, end]: Date[]) => set({ from: start ? dayKey(start) : '', to: end ? dayKey(end) : '' })}>
          <DatePickerInput id="work-log-from" size="md" labelText="From date" hideLabel placeholder="From date" />
          <DatePickerInput id="work-log-to" size="md" labelText="To date" hideLabel placeholder="To date" />
        </DatePicker>
      </div>
      {log.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(log.error)} />}
      {!log.data && !log.isError && <SkeletonRegion label="Loading the log"><SkeletonList cards={0} rows={6} /></SkeletonRegion>}
      {log.data && (
        <div className={styles.logCount}>
          <p className={base.itemText} role="status" data-testid="work-log-count">
            {log.data.more ? `The newest ${count} that match. Narrow the filters to see older ones.` : `${count} ${count === 1 ? 'entry' : 'entries'}`}
          </p>
          {filtered && <Button kind="ghost" size="sm" data-testid="work-log-clear" onClick={() => { setCleared((n) => n + 1); setParams({}, { replace: true }) }}>Clear filters</Button>}
        </div>
      )}
      {log.data && count === 0 && <EmptyNote live>{filtered ? 'Nothing matches.' : 'Nothing has been recorded yet.'}</EmptyNote>}
      {log.data && count > 0 && (
        <TableContainer className={`${table.table} ${table.compact}`}>
          <Table size="md" aria-label="Current work log" data-testid="work-log-table">
            <TableHead>
              <TableRow><TableHeader>When</TableHeader><TableHeader>Who</TableHeader><TableHeader>What</TableHeader></TableRow>
            </TableHead>
            <TableBody>
              {log.data.entries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{when(e.at)}</TableCell>
                  <TableCell>{e.by ?? 'The system'}</TableCell>
                  <TableCell>{e.what}{e.subject && <> {e.designId ? <Link to={`/timbre/work/${e.designId}`}>{e.subject}</Link> : e.subject}</>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </div>
  )
}

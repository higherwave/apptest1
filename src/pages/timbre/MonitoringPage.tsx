import { useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Dropdown, InlineLoading, InlineNotification, Modal, Search, Select, SelectItem, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag, TextInput } from '@carbon/react'
import { friendlyMessage, type MonitorPage } from '../../api/client'
import { useAddMonitorPage, useCheckMonitorPage, useMe, useMonitorPages, useRemoveMonitorPage, useTimbrePrototypes } from '../../api/hooks'
import { RightPanel } from '../../components/RightPanel'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { LogsHeader } from './DesignSystemHeader'
import { MonitorDetail } from './MonitorDetail'
import { MonitorSummary } from './MonitorSummary'
import { MonitorWeeklyBox } from './MonitorWeeklyBox'
import { MonitorDarkBox } from './MonitorDarkBox'
import { scoreTag } from './scoreTag'
import { TimbreNotFound } from './TimbreNotFound'
import table from '../../components/DataTable.module.scss'
import styles from './Timbre.module.scss'
import { EmptyNote, EmptyState } from '../../components/EmptyState'
import { FilterBar } from '../../shell/FilterBar'

// Monitoring (drift monitoring, slice 1): one row per watched page, showing its newest check, worst first. Checks are run by hand. A page that could not be opened says so and keeps
// its earlier result, so it is never read as clean.
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const TABLET = 1024

// Beside the table on a wide window; in the right panel on a narrower one (a tablet), where there is no room for two columns.
const WIDE = '(min-width: 80rem)'
const subscribeWide = (cb: () => void) => {
  const q = window.matchMedia(WIDE)
  q.addEventListener('change', cb)
  return () => q.removeEventListener('change', cb)
}
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false)

type Option = { key: string; label: string }
const SHOW: (Option & { keep: (p: MonitorPage) => boolean })[] = [
  { key: 'all', label: 'All pages', keep: () => true },
  { key: 'errors', label: 'With errors', keep: (p) => !!p.errors },
  { key: 'warnings', label: 'With warnings', keep: (p) => !!p.warnings },
  { key: 'slipped', label: 'Slipped', keep: (p) => p.change === 'slipped' },
  { key: 'clean', label: 'Nothing found', keep: (p) => p.score !== null && !p.errors && !p.warnings },
  { key: 'unchecked', label: 'Not checked', keep: (p) => p.score === null || !!p.lastError || p.stale },
]
const daysAgo = (iso: string) => (Date.now() - new Date(iso).getTime()) / 86_400_000
const CHECKED: (Option & { keep: (p: MonitorPage) => boolean })[] = [
  { key: 'any', label: 'Any time', keep: () => true },
  { key: 'week', label: 'In the last 7 days', keep: (p) => !!p.checkedAt && daysAgo(p.checkedAt) <= 7 },
  { key: 'month', label: 'In the last 30 days', keep: (p) => !!p.checkedAt && daysAgo(p.checkedAt) <= 30 },
  { key: 'older', label: 'Not in the last 30 days', keep: (p) => !p.checkedAt || daysAgo(p.checkedAt) > 30 },
]

function AddDialog({ onClose }: { onClose: () => void }) {
  const add = useAddMonitorPage()
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [width, setWidth] = useState<1280 | 1024>(1280)
  return (
    <Modal
      open
      size="sm"
      modalLabel="Production pages"
      modalHeading="Add a page"
      primaryButtonText={add.isPending ? 'Adding…' : 'Add page'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={add.isPending || !name.trim() || !url.trim()}
      onRequestSubmit={async () => {
        try {
          await add.mutateAsync({ name: name.trim(), url: url.trim(), width })
          onClose()
        } catch {
          /* shown below */
        }
      }}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
    >
      <TextInput id="monitor-name" labelText="Name" placeholder="Account detail" value={name} onChange={(e) => setName(e.target.value)} data-testid="monitor-name" />
      <div className={styles.connectField}>
        <TextInput id="monitor-url" labelText="Address" helperText="A public page: one that opens without signing in. Pages behind a sign-in are reported by your own CI." placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="monitor-url" />
      </div>
      <div className={styles.connectField}>
        <Select id="monitor-width" labelText="Screen width" value={String(width)} onChange={(e) => setWidth(Number(e.target.value) as 1280 | 1024)} data-testid="monitor-width">
          <SelectItem value="1280" text="Desktop (1280)" />
          <SelectItem value="1024" text="Tablet (1024)" />
        </Select>
      </div>
      {add.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not added" subtitle={friendlyMessage(add.error)} />}
    </Modal>
  )
}

export function MonitoringPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const pages = useMonitorPages(!!access)
  const prototypes = useTimbrePrototypes({}, !!access)
  const add = useAddMonitorPage()
  const check = useCheckMonitorPage()
  const remove = useRemoveMonitorPage()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<MonitorPage | null>(null)
  const [running, setRunning] = useState<{ done: number; total: number; name: string; id: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [show, setShow] = useState(SHOW[0])
  const [checked, setChecked] = useState(CHECKED[0])
  const [params, setParams] = useSearchParams()
  const wide = useWide()
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const canEdit = access === 'owner' || access === 'edit'
  const list = pages.data?.pages ?? []
  // Entries that point at a Current work version are watched through their design (its newest final), so only addresses are offered here.
  const missing = (prototypes.data?.prototypes ?? []).filter((p): p is typeof p & { url: string } => !!p.url && !list.some((m) => m.url === p.url))

  // One page at a time: the browser behind a check takes a page in turn anyway. A page that cannot be opened does not stop the rest.
  const run = async (which: MonitorPage[]) => {
    setProblem(null)
    let failed = 0
    let last = ''
    for (const [i, p] of which.entries()) {
      setRunning({ done: i, total: which.length, name: p.name, id: p.id })
      try {
        await check.mutateAsync(p.id)
      } catch (err) {
        failed++
        last = `${p.name}: ${friendlyMessage(err)}`
      }
    }
    setRunning(null)
    if (failed) setProblem(failed === 1 ? last : `${failed} pages were not checked. ${last}`)
  }
  const addPrototypes = async () => {
    setProblem(null)
    for (const p of missing) {
      try {
        await add.mutateAsync({ name: p.title, url: p.url, width: 1280 })
      } catch (err) {
        setProblem(`${p.title}: ${friendlyMessage(err)}`)
      }
    }
  }
  const busy = !!running || add.isPending
  const words = search.trim().toLowerCase()
  const shown = list.filter((p) => show.keep(p) && checked.keep(p) && (!words || `${p.name} ${p.url}`.toLowerCase().includes(words)))
  // The chosen page is in the address, so a link leads to it. Beside the table the first row shows until one is chosen; the right panel opens only when asked.
  const chosen = params.get('page')
  const selected = shown.find((p) => p.id === chosen) ?? (wide ? (shown[0] ?? null) : (list.find((p) => p.id === chosen) ?? null))
  const choose = (id: string | null) =>
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (id) next.set('page', id)
      else next.delete('page')
      return next
    }, { replace: true })
  const detail = selected && (
    <MonitorDetail key={selected.id} page={selected} access={access} busy={busy} titled={wide} onCheck={() => run([selected])} onRemove={() => { if (!wide) choose(null); setRemoving(selected) }} />
  )
  return (
    <div className={styles.page}>
      <LogsHeader />
      {canEdit && (
        <div className={styles.filterBar}>
          <div aria-live="polite">{running && <InlineLoading description={`Checking ${running.done + 1} of ${running.total}: ${running.name}`} data-testid="monitor-progress" />}</div>
          <div className={styles.controlActions}>
            {missing.length > 0 && <Button kind="ghost" size="md" disabled={busy} data-testid="monitor-add-prototypes" onClick={addPrototypes}>{missing.length === 1 ? 'Add 1 prototype' : `Add ${missing.length} prototypes`}</Button>}
            <Button kind="tertiary" size="md" data-testid="monitor-add" onClick={() => setAdding(true)}>Add page</Button>
            <Button size="md" disabled={busy || !list.some((p) => p.kind === 'public')} data-testid="monitor-run" onClick={() => run(list.filter((p) => p.kind === 'public'))}>Run check</Button>
          </div>
        </div>
      )}
      {problem && <InlineNotification lowContrast kind="error" title="Not checked" subtitle={problem} onCloseButtonClick={() => setProblem(null)} />}
      {pages.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(pages.error)} />}
      {!pages.data && !pages.isError && <SkeletonRegion label="Loading the pages"><SkeletonCard lines={4} /></SkeletonRegion>}
      {pages.data && !list.length && (
        <EmptyState testId="monitor-none" title="No page is watched yet" message={canEdit ? 'Add a page by its address, then run a check.' : 'An owner or editor adds them.'} />
      )}
      {list.length > 0 && (
        <>
          {pages.data && <MonitorWeeklyBox weekly={pages.data.weekly} isOwner={access === 'owner'} onChoose={choose} />}
          {pages.data && <MonitorDarkBox on={pages.data.darkChecks} isOwner={access === 'owner'} />}
          <MonitorSummary pages={list} trend={pages.data?.trend ?? []} />
          <FilterBar>
            <Search size="md" labelText="Search the pages" placeholder="Search by name or address" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="monitor-search" />
            <Dropdown id="monitor-show" titleText="Show" hideLabel label="All pages" size="md" items={SHOW} itemToString={(o) => o?.label ?? ''} selectedItem={show} onChange={({ selectedItem }) => setShow(selectedItem ?? SHOW[0])} />
            <Dropdown id="monitor-checked" titleText="Checked" hideLabel label="Any time" size="md" items={CHECKED} itemToString={(o) => o?.label ?? ''} selectedItem={checked} onChange={({ selectedItem }) => setChecked(selectedItem ?? CHECKED[0])} />
          </FilterBar>
          <p className={styles.itemText} role="status" data-testid="monitor-count">{shown.length === list.length ? `${list.length} ${list.length === 1 ? 'page' : 'pages'}, worst first` : `${shown.length} of ${list.length} pages`}</p>
          <div className={styles.monitorSplit} data-wide={wide}>
            <TableContainer className={`${table.table} ${table.compact} ${styles.monitorTable}`}>
              <Table aria-label="Watched pages, worst first" size="md">
                <TableHead>
                  <TableRow>
                    <TableHeader>Page</TableHeader>
                    <TableHeader className={table.end}>Score</TableHeader>
                    <TableHeader className={table.end}>Errors</TableHeader>
                    <TableHeader className={table.end}>Warnings</TableHeader>
                    <TableHeader>Last checked</TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shown.map((p) => (
                    <TableRow key={p.id} data-testid={`monitor-row-${p.name}`} isSelected={p.id === selected?.id}>
                      <TableCell>
                        <div className={styles.itemHead}>
                          <Button kind="ghost" size="sm" className={styles.monitorName} aria-pressed={p.id === selected?.id} data-testid={`monitor-open-${p.name}`} onClick={() => choose(p.id)}>{p.name}</Button>
                          {p.width === TABLET && <Tag type="gray" size="sm">Tablet</Tag>}
                          {p.kind === 'signed-in' && <Tag type="gray" size="sm">Run by CI</Tag>}
                          {(p.lastError || p.stale) && <Tag type="red" size="sm">{p.kind === 'signed-in' ? 'Not reported' : 'Not checked'}</Tag>}
                          {p.change === 'slipped' && <Tag type="red" size="sm" data-testid={`monitor-slipped-${p.name}`}>Slipped</Tag>}
                          {p.change === 'rules' && <Tag type="gray" size="sm">Rules changed</Tag>}
                        </div>
                      </TableCell>
                      <TableCell className={table.end}>{p.score === null ? '—' : <Tag type={scoreTag(p.score)} size="sm">{p.score}</Tag>}</TableCell>
                      <TableCell className={table.end}>{p.errors ?? '—'}</TableCell>
                      <TableCell className={table.end}>{p.warnings ?? '—'}</TableCell>
                      <TableCell>{p.kind === 'signed-in' ? (p.reportedAt ? `Reported ${when(p.reportedAt)}` : 'Never reported') : p.checkedAt ? when(p.checkedAt) : 'Never'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {!shown.length && <EmptyNote live testId="monitor-no-match">No page matches.</EmptyNote>}
            </TableContainer>
            {wide && detail && <aside className={styles.monitorAside} aria-label={selected.name} data-testid="monitor-detail">{detail}</aside>}
          </div>
          {!wide && selected && (
            <RightPanel open heading={selected.name} label="Watched page" onClose={() => choose(null)}>
              <div data-testid="monitor-detail">{detail}</div>
            </RightPanel>
          )}
        </>
      )}
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {removing && (
        <Modal
          open
          danger alert
          size="sm"
          modalLabel="Production pages"
          modalHeading={`Stop watching ${removing.name}?`}
          primaryButtonText="Remove"
          secondaryButtonText="Cancel"
          primaryButtonDisabled={remove.isPending}
          onRequestSubmit={async () => {
            try {
              await remove.mutateAsync(removing.id)
              setRemoving(null)
            } catch {
              /* shown below */
            }
          }}
          onRequestClose={() => setRemoving(null)}
          onSecondarySubmit={() => setRemoving(null)}
        >
          <p className={styles.connectText}>Its results and history are removed. The page itself is not touched.</p>
          {remove.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not removed" subtitle={friendlyMessage(remove.error)} />}
        </Modal>
      )}
    </div>
  )
}

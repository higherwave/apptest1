import { useState } from 'react'
import { Button, InlineLoading, InlineNotification, Modal, Select, SelectItem, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag, TextInput } from '@carbon/react'
import { friendlyMessage, type MonitorPage } from '../../api/client'
import { useAddMonitorPage, useCheckMonitorPage, useMe, useMonitorPages, useRemoveMonitorPage, useTimbrePrototypes } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { MonitoringHeader } from './DesignSystemHeader'
import { scoreTag } from './scoreTag'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './Timbre.module.scss'

// Monitoring (drift monitoring, slice 1): one row per watched page, showing its newest check, worst first. Checks are run by hand. A page that could not be opened says so and keeps
// its earlier result, so it is never read as clean.
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const TABLET = 1024

function AddDialog({ onClose }: { onClose: () => void }) {
  const add = useAddMonitorPage()
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [width, setWidth] = useState<1280 | 1024>(1280)
  return (
    <Modal
      open
      size="sm"
      modalLabel="Monitoring"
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
        <TextInput id="monitor-url" labelText="Address" helperText="A public page: one that opens without signing in." placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="monitor-url" />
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
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const canEdit = access === 'owner' || access === 'edit'
  const list = pages.data?.pages ?? []
  const missing = (prototypes.data?.prototypes ?? []).filter((p) => !list.some((m) => m.url === p.url))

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
  return (
    <div className={styles.page}>
      <MonitoringHeader />
      {canEdit && (
        <div className={styles.filterBar}>
          <div aria-live="polite">{running && <InlineLoading description={`Checking ${running.done + 1} of ${running.total}: ${running.name}`} data-testid="monitor-progress" />}</div>
          <div className={styles.controlActions}>
            {missing.length > 0 && <Button kind="ghost" size="md" disabled={busy} data-testid="monitor-add-prototypes" onClick={addPrototypes}>{missing.length === 1 ? 'Add 1 prototype' : `Add ${missing.length} prototypes`}</Button>}
            <Button kind="tertiary" size="md" data-testid="monitor-add" onClick={() => setAdding(true)}>Add page</Button>
            <Button size="md" disabled={busy || !list.length} data-testid="monitor-run" onClick={() => run(list)}>Run check</Button>
          </div>
        </div>
      )}
      {problem && <InlineNotification lowContrast kind="error" title="Not checked" subtitle={problem} onCloseButtonClick={() => setProblem(null)} />}
      {pages.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(pages.error)} />}
      {!pages.data && !pages.isError && <SkeletonRegion label="Loading the pages"><SkeletonCard lines={4} /></SkeletonRegion>}
      {pages.data && !list.length && (
        <p className={styles.empty} data-testid="monitor-none">{canEdit ? 'No page is watched yet. Add a page by its address, then run a check.' : 'No page is watched yet. An owner or editor adds them.'}</p>
      )}
      {list.length > 0 && (
        <TableContainer>
          <Table aria-label="Watched pages, worst first" size="md">
            <TableHead>
              <TableRow>
                <TableHeader>Page</TableHeader>
                <TableHeader className={styles.end}>Score</TableHeader>
                <TableHeader className={styles.end}>Errors</TableHeader>
                <TableHeader className={styles.end}>Warnings</TableHeader>
                <TableHeader>Last checked</TableHeader>
                {canEdit && <TableHeader aria-label="Actions" />}
              </TableRow>
            </TableHead>
            <TableBody>
              {list.map((p) => (
                <TableRow key={p.id} data-testid={`monitor-row-${p.name}`}>
                  <TableCell>
                    <div className={styles.itemHead}>
                      <a href={p.url} target="_blank" rel="noreferrer">{p.name}</a>
                      {p.width === TABLET && <Tag type="gray" size="sm">Tablet</Tag>}
                      {p.lastError && <Tag type="red" size="sm">Not checked</Tag>}
                    </div>
                    {p.lastError && <p className={styles.itemText}>{p.lastError}</p>}
                  </TableCell>
                  <TableCell className={styles.end}>{p.score === null ? '—' : <Tag type={scoreTag(p.score)} size="sm">{p.score}</Tag>}</TableCell>
                  <TableCell className={styles.end}>{p.errors ?? '—'}</TableCell>
                  <TableCell className={styles.end}>{p.warnings ?? '—'}</TableCell>
                  <TableCell>{p.checkedAt ? when(p.checkedAt) : 'Never'}</TableCell>
                  {canEdit && (
                    <TableCell className={styles.end}>
                      <Button kind="ghost" size="sm" disabled={busy} data-testid={`monitor-check-${p.name}`} onClick={() => run([p])}>Check</Button>
                      <Button kind="ghost" size="sm" disabled={busy} data-testid={`monitor-remove-${p.name}`} onClick={() => setRemoving(p)}>Remove</Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {removing && (
        <Modal
          open
          danger
          size="sm"
          modalLabel="Monitoring"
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

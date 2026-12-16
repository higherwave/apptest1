import { useState } from 'react'
import { Button, InlineNotification, Modal, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@carbon/react'
import { ChevronLeft } from '@carbon/icons-react'
import { Link, useNavigate } from 'react-router-dom'
import { friendlyMessage, type WorkDesign } from '../../api/client'
import { T } from '../../../shared/terms.mjs'
import { useDeleteWorkDesign, useMe, useWorkLog, useWorkStorage } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { TimbreNotFound } from './TimbreNotFound'
import base from './Timbre.module.scss'
import styles from './CurrentWork.module.scss'

// Current work, slice 8 (David, 2026-12-16): what an owner manages. The workspace's design storage (one allowance; the Trash is not counted), deleting a
// whole design (it goes to the Trash for 90 days, and nothing final, in review, in the gallery or used by a requirement can be deleted), and the log.

const mb = (bytes: number) => (bytes / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: bytes < 10 * 1024 * 1024 ? 1 : 0 })

export function StorageLine() {
  const storage = useWorkStorage()
  if (!storage.data) return null
  const { usedBytes, limitBytes } = storage.data
  const full = usedBytes >= limitBytes * 0.9
  return (
    <p className={full ? styles.storageFull : styles.muted} data-testid="work-storage">
      Design storage: {mb(usedBytes)} of {mb(limitBytes)} MB used{full ? '. Almost full: an owner can delete designs that are no longer needed.' : '.'}
    </p>
  )
}

/** Owners only. Moves the design to the Trash; refused, with the reason, while any of its versions is protected. */
export function DeleteDesign({ design }: { design: WorkDesign }) {
  const del = useDeleteWorkDesign()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button kind="danger--ghost" size="md" data-testid="work-delete" onClick={() => { del.reset(); setOpen(true) }}>Delete design</Button>
      <Modal
        open={open}
        size="sm"
        danger
        modalHeading={`Delete ${design.name}?`}
        modalLabel="Current work"
        primaryButtonText={del.isPending ? 'Deleting…' : 'Delete'}
        secondaryButtonText="Keep it"
        primaryButtonDisabled={del.isPending}
        onRequestSubmit={async () => {
          try {
            await del.mutateAsync(design.id)
            setOpen(false)
            navigate('/timbre/work')
          } catch {
            /* shown below */
          }
        }}
        onRequestClose={() => setOpen(false)}
        onSecondarySubmit={() => setOpen(false)}
      >
        <p className={styles.muted}>All {design.versions.length === 1 ? 'one version' : `${design.versions.length} versions`} move to the Trash. You can restore the design there for 90 days; after that its files are removed for good.</p>
        {del.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not deleted" subtitle={friendlyMessage(del.error)} data-testid="work-delete-error" />}
      </Modal>
    </>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function WorkLogPage() {
  const me = useMe()
  const owner = me.data?.timbre === 'owner' && !!me.data.currentWork
  const log = useWorkLog(owner)
  if (!me.data) return null
  if (!owner) return <TimbreNotFound />
  return (
    <div className={base.page}>
      <div><Link to="/timbre/work" className={base.protoBack} data-testid="work-log-back"><ChevronLeft size={20} aria-hidden />Current work</Link></div>
      <h1 className={base.protoTitle}>Current work log</h1>
      <p className={base.intro}>{`What was done in Current work: uploads, links, final flags, ${T.approvals}, gallery changes, downloads, deletions and restores, and changes to the storage allowance. The newest 200, kept for 12 months.`}</p>
      {log.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(log.error)} />}
      {!log.data && !log.isError && <SkeletonRegion label="Loading the log"><SkeletonList cards={0} rows={6} /></SkeletonRegion>}
      {log.data && log.data.entries.length === 0 && <p className={base.empty}>Nothing has been recorded yet.</p>}
      {log.data && log.data.entries.length > 0 && (
        <TableContainer>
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

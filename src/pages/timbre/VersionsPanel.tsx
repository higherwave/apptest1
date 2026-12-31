import table from '../../components/DataTable.module.scss'
import { useState } from 'react'
import { Button, InlineNotification, Modal, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { download, friendlyMessage, type TimbreVersion } from '../../api/client'
import { useRestoreTimbreVersion, useTimbreCompare, useTimbreVersions } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import styles from './Timbre.module.scss'
import { T } from '../../../shared/terms.mjs'
import { EmptyState } from '../../components/EmptyState'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// What a version changed from the one before it, as the values in force (a removed change shows as going back to the core).
function Changes({ version }: { version: TimbreVersion }) {
  const diff = useTimbreCompare(version.parentNumber ?? 0, version.number)
  if (diff.isError) return <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(diff.error)} />
  if (!diff.data) return <p className={styles.statusText}>Loading…</p>
  if (!diff.data.changes.length) return <p className={styles.statusText}>No values changed.</p>
  return (
    <ul className={styles.changes} data-testid="timbre-version-changes">
      {diff.data.changes.map((c) => <li key={c.id}><span>{c.name}:</span><span>{c.from}</span><span aria-hidden>to</span><span>{c.to}</span></li>)}
    </ul>
  )
}

// A team's released versions, newest first. Each is a snapshot that is never changed, with who approved each stage. Restoring one asks for approval, like a
// release, and on the last approval makes a new version that matches it.
export function VersionsPanel({ latest, isOwner, waiting }: { latest: number | null; isOwner: boolean; waiting: boolean }) {
  const versions = useTimbreVersions()
  const restore = useRestoreTimbreVersion()
  const [viewing, setViewing] = useState<TimbreVersion | null>(null)
  const [restoring, setRestoring] = useState<TimbreVersion | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  if (versions.isError) return <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(versions.error)} />
  if (!versions.data) return <SkeletonRegion label="Loading versions"><SkeletonList rows={4} /></SkeletonRegion>
  const list = versions.data.versions
  if (!list.length) return <EmptyState testId="timbre-no-versions" title="Nothing is released yet" message="When the draft is approved, it appears here as version 1." />
  return (
    <div className={styles.page}>
      {downloadError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not downloaded" subtitle={downloadError} />}
      <TableContainer className={table.table} title="Versions" description="Every release is kept exactly as it was. Restoring an older one adds a new version; nothing is rewritten. Download tokens gives the file a product builds its theme from.">
        <Table size="lg" data-testid="timbre-versions">
          <TableHead>
            <TableRow>
              <TableHeader>Version</TableHeader>
              <TableHeader>Released</TableHeader>
              <TableHeader>By</TableHeader>
              <TableHeader>Note</TableHeader>
              <TableHeader>Values changed</TableHeader>
              <TableHeader>Approved by</TableHeader>
              <TableHeader>Actions</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {list.map((v) => (
              <TableRow key={v.number} data-testid={`timbre-version-${v.number}`}>
                <TableCell>
                  Version {v.number} {v.number === latest && <Tag type="green" size="sm">Latest</Tag>} {v.restoredFrom && <Tag type="outline" size="sm">Restored from {v.restoredFrom}</Tag>}
                </TableCell>
                <TableCell>{when(v.publishedAt)}</TableCell>
                <TableCell>{v.publishedBy ?? 'Someone who has left'}</TableCell>
                <TableCell>{v.note ?? ''}</TableCell>
                <TableCell>{v.changes}</TableCell>
                <TableCell data-testid={`timbre-approved-${v.number}`}>{v.approvals.length ? v.approvals.map((a) => `${a.by} (${a.stage})`).join(', ') : `Released before ${T.approvals}`}</TableCell>
                <TableCell>
                  <div className={styles.controlActions}>
                    <Button size="sm" kind="tertiary" data-testid={`timbre-changes-${v.number}`} onClick={() => setViewing(v)}>What changed</Button>
                    <Button size="sm" kind="ghost" data-testid={`timbre-download-${v.number}`} onClick={() => { setDownloadError(null); download(`/timbre/versions/${v.number}/tokens`).catch((e: unknown) => setDownloadError(friendlyMessage(e))) }}>Download tokens</Button>
                    {isOwner && v.number !== latest && <Button size="sm" kind="ghost" disabled={waiting} data-testid={`timbre-restore-${v.number}`} onClick={() => { restore.reset(); setRestoring(v) }}>Restore</Button>}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Modal open={!!viewing} passiveModal size="md" modalHeading={viewing ? `Version ${viewing.number}: what changed` : ''} modalLabel="Versions" onRequestClose={() => setViewing(null)}>
        {viewing && <Changes version={viewing} />}
      </Modal>
      <Modal
        open={!!restoring}
        size="sm"
        modalHeading={restoring ? `Restore version ${restoring.number}?` : ''}
        modalLabel="Versions"
        primaryButtonText={restore.isPending ? 'Asking…' : 'Ask for approval'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={restore.isPending}
        onRequestSubmit={async () => {
          if (!restoring) return
          try {
            await restore.mutateAsync(restoring.number)
            setRestoring(null)
          } catch {
            /* shown below */
          }
        }}
        onRequestClose={() => setRestoring(null)}
        onSecondarySubmit={() => setRestoring(null)}
      >
        <p className={styles.statusText}>Design, Engineering and Accessibility are asked, as for a release. When every stage approves, a new version is added with the same values as version {restoring?.number}, and the draft is set to match. Versions already released stay as they are. No page in use changes.</p>
        {restore.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not asked" subtitle={friendlyMessage(restore.error)} />}
      </Modal>
    </div>
  )
}

import { useState } from 'react'
import { Button, InlineNotification, Modal, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { friendlyMessage, type TimbreVersion } from '../../api/client'
import { useRestoreTimbreVersion, useTimbreCompare, useTimbreVersions } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import styles from './Timbre.module.scss'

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

// A team's released versions, newest first. Each is a snapshot that is never changed; restoring one makes a new version that matches it.
export function VersionsPanel({ latest, isOwner }: { latest: number | null; isOwner: boolean }) {
  const versions = useTimbreVersions()
  const restore = useRestoreTimbreVersion()
  const [viewing, setViewing] = useState<TimbreVersion | null>(null)
  const [restoring, setRestoring] = useState<TimbreVersion | null>(null)
  if (versions.isError) return <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(versions.error)} />
  if (!versions.data) return <SkeletonRegion label="Loading versions"><SkeletonList rows={4} /></SkeletonRegion>
  const list = versions.data.versions
  if (!list.length) return <p className={styles.empty} data-testid="timbre-no-versions">Nothing is released yet. When an owner releases the draft, it appears here as version 1.</p>
  return (
    <div className={styles.page}>
      <TableContainer title="Versions" description="Every release is kept exactly as it was. Restoring an older one adds a new version; nothing is rewritten.">
        <Table size="lg" data-testid="timbre-versions">
          <TableHead>
            <TableRow>
              <TableHeader>Version</TableHeader>
              <TableHeader>Released</TableHeader>
              <TableHeader>By</TableHeader>
              <TableHeader>Note</TableHeader>
              <TableHeader>Values changed</TableHeader>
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
                <TableCell>
                  <div className={styles.controlActions}>
                    <Button size="sm" kind="tertiary" data-testid={`timbre-changes-${v.number}`} onClick={() => setViewing(v)}>What changed</Button>
                    {isOwner && v.number !== latest && <Button size="sm" kind="ghost" data-testid={`timbre-restore-${v.number}`} onClick={() => setRestoring(v)}>Restore</Button>}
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
        primaryButtonText={restore.isPending ? 'Restoring…' : 'Restore'}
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
        <p className={styles.statusText}>This adds a new version with the same values as version {restoring?.number}, and sets the draft to match. Versions already released stay as they are. No page in use changes.</p>
        {restore.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not restored" subtitle={friendlyMessage(restore.error)} />}
      </Modal>
    </div>
  )
}

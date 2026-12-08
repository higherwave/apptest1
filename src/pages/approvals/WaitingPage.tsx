import { InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useApprovalsWaiting } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { PageHero } from '../../shell/PageHero'
import styles from './WaitingPage.module.scss'
import { T } from '../../../shared/terms.mjs'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// What waits on me, across every kind of item the shared approvals service carries (a launch step, a design system version): one row per stage I approve or
// back up that needs my answer now, oldest first. Each row leads to where it is answered. Linked from the bell ("Waiting on you").
export function WaitingPage() {
  const waiting = useApprovalsWaiting()
  const rows = waiting.data?.data ?? []
  return (
    <div className={styles.page}>
      <PageHero title={T.Approvals} description="Everything waiting for your answer, across Signal Flow. Open one to answer it where it lives." />
      <div className={styles.body}>
        {waiting.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(waiting.error)} />}
        {!waiting.data && !waiting.isError && <SkeletonRegion label="Loading what is waiting"><SkeletonList rows={4} /></SkeletonRegion>}
        {waiting.data && rows.length === 0 && <p className={styles.empty} data-testid="waiting-empty">Nothing is waiting on you. When someone asks for your answer, it appears here and in the bell.</p>}
        {rows.length > 0 && (
          <TableContainer title="Waiting on you" description={`${rows.length} ${rows.length === 1 ? 'answer is' : 'answers are'} needed, oldest first.`}>
            <Table size="lg" data-testid="waiting-list">
              <TableHead>
                <TableRow>
                  <TableHeader>Item</TableHeader>
                  <TableHeader>Kind</TableHeader>
                  <TableHeader>Stage</TableHeader>
                  <TableHeader>You are</TableHeader>
                  <TableHeader>Asked</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={`${r.requestId}:${r.stageKey}`} data-testid="waiting-row">
                    <TableCell>{r.path ? <Link to={r.path}>{r.title}</Link> : r.title}</TableCell>
                    <TableCell>{r.subjectLabel}</TableCell>
                    <TableCell>
                      {r.stageName} {r.reopened && <Tag type="outline" size="sm">Asked again</Tag>}
                    </TableCell>
                    <TableCell>{r.role === 'approver' ? T.Approver : T.Backup}{r.covering && ', covering while away'}</TableCell>
                    <TableCell>{when(r.askedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </div>
    </div>
  )
}

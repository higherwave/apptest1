import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { Link } from 'react-router-dom'
import type { MyNotifications } from '../../api/client'
import table from '../../components/DataTable.module.scss'
import styles from './MyNotificationsPage.module.scss'

export type NotificationSection = MyNotifications['sections'][number]
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Now')
const TAG: Record<string, 'green' | 'red' | 'blue' | 'gray' | 'purple'> = { 'Signed off': 'green', Worked: 'green', 'Not signed off': 'red', 'Needs attention': 'red', Waiting: 'purple', Watching: 'blue', 'In review': 'gray' }

// One section of a person's notifications as a table: used by the My notifications page and by Platform Insights (What's new).
export function NotificationSectionTable({ section: s }: { section: NotificationSection }) {
  // Waiting on you keeps the test ids of the page it replaced.
  const waiting = s.key === 'waiting'
  return (
    <section className={styles.section} id={`section-${s.key}`} data-testid={`my-section-${s.key}`}>
      <TableContainer className={table.table} title={s.title} description={s.summary}>
        <Table size="lg" data-testid={waiting ? 'waiting-list' : `my-list-${s.key}`}>
          <TableHead>
            <TableRow>
              <TableHeader>Item</TableHeader>
              <TableHeader>Details</TableHeader>
              <TableHeader>Now</TableHeader>
              <TableHeader>{waiting ? 'Asked' : 'When'}</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {s.items.map((i) => (
              <TableRow key={i.id} data-testid={waiting ? 'waiting-row' : 'my-row'}>
                <TableCell><span className={table.clamp} title={i.title}><Link to={i.path}>{i.title}</Link></span></TableCell>
                <TableCell><span className={table.clamp} title={i.detail ?? undefined}>{i.detail ?? ''}</span></TableCell>
                <TableCell>{i.state ? <Tag type={TAG[i.state] ?? 'gray'} size="sm">{i.state}</Tag> : ''}</TableCell>
                <TableCell>{when(i.at)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </section>
  )
}

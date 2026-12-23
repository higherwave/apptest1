import { InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { Link, useSearchParams } from 'react-router-dom'
import { friendlyMessage, type MyNotifications } from '../../api/client'
import { useMyNotifications } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { PageHero } from '../../shell/PageHero'
import table from '../../components/DataTable.module.scss'
import styles from './MyNotificationsPage.module.scss'

type Section = MyNotifications['sections'][number]
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Now')
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
const TAG: Record<string, 'green' | 'red' | 'blue' | 'gray' | 'purple'> = { 'Signed off': 'green', Worked: 'green', 'Not signed off': 'red', 'Needs attention': 'red', Waiting: 'purple', Watching: 'blue', 'In review': 'gray' }

// My notifications: a person's week in one place, in sections, each item as it stands now. The bell shows the latest few and links here ("See all"); the weekly email
// summarises it and links here at the week it covered (?week=). Waiting on you (once its own Approvals page at /approvals, which now leads here) comes first.
export function MyNotificationsPage() {
  const [params] = useSearchParams()
  const week = params.get('week')
  const page = useMyNotifications(week)
  const data = page.data
  const period = data ? (data.week ? `The week up to ${day(`${data.week}T00:00:00Z`)}, each item as it stands now.` : 'The last seven days, each item as it stands now.') : ''
  return (
    <div className={styles.page}>
      <PageHero title="My notifications" description="What concerns you across Signal Flow: what waits on you, how your launches and topics moved, and what is left to do." variant="wave" />
      <div className={styles.body} data-testid="my-notifications">
        {page.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(page.error)} />}
        {!data && !page.isError && <SkeletonRegion label="Loading your notifications"><SkeletonList rows={6} /></SkeletonRegion>}
        {data && (
          <p className={styles.when} data-testid="my-period">
            {period} {data.week && <Link to="/my-notifications">See the last seven days</Link>}
          </p>
        )}
        {data && data.sections.length === 0 && <p className={styles.empty} data-testid="my-empty">Nothing this week. When something needs you, or one of your launches or topics moves, it appears here and in the bell.</p>}
        {data?.sections.map((s) => <SectionTable key={s.key} section={s} />)}
      </div>
    </div>
  )
}

function SectionTable({ section: s }: { section: Section }) {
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

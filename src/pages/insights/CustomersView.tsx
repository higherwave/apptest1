import { ChevronDown, ChevronUp } from '@carbon/icons-react'
import { startOpen } from '../../shell/startOpen'
import { Button, InlineNotification, Tag } from '@carbon/react'
import { useState } from 'react'
import type { Customers } from '../../api/client'
import { CategoryBadge } from '../themes/CategoryBadge'
import { groupByArea } from './areaGroups'
import { GroupBy, type Grouping } from './GroupBy'
import groupStyles from './GroupBy.module.scss'
import { PageHero } from '../../shell/PageHero'
import { STATUS } from './labels'
import styles from './CustomersView.module.scss'
import { EmptyState } from '../../components/EmptyState'
import { LoadingSkeleton } from '../../components/Skeletons'

export type CustomersViewProps = {
  state: 'loading' | 'error' | 'empty' | 'ready'
  customers?: Customers
  errorText?: string
  onOpenTheme: (id: string) => void
  onOpenTranscripts: (projectId: string) => void
  /** How what each group struggles with is divided: one list, or under each experience category. */
  groupBy?: Grouping
  onGroupBy?: (g: Grouping) => void
}

type Group = Customers['groups'][number]
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

function Body({ group, onOpenTheme, onOpenTranscripts, groupBy }: { group: Group; onOpenTheme: CustomersViewProps['onOpenTheme']; onOpenTranscripts: CustomersViewProps['onOpenTranscripts']; groupBy: Grouping }) {
  const themeRow = (t: Group['themes'][number]) => (
    <div key={t.id} className={styles.theme}>
      <Button kind="ghost" size="sm" className={styles.themeLink} onClick={() => onOpenTheme(t.id)}>
        {t.title}
      </Button>
      <div className={styles.tags}>
        <CategoryBadge category={t.category} />
        {t.opportunity && <Tag size="sm" type="purple">Opportunity</Tag>}
        <Tag size="sm" type={STATUS[t.status].tag}>{STATUS[t.status].label}</Tag>
        <span className={styles.count}>{t.participantCount} of {group.participantCount}</span>
      </div>
    </div>
  )
  return (
    <div id={`customer-body-${group.key}`} className={styles.body}>
      <p className={styles.roles}>
        {group.roles.join(' · ')} — in {group.projects.map((p) => p.name).join(', ')}
      </p>
      <div className={styles.split}>
        <div className={styles.cell}>
          <h4 className={styles.colHead}>What they struggle with</h4>
          <p className={styles.muted}>Most-raised first, and what became of each</p>
          {groupBy === 'area'
            ? groupByArea(group.themes).map((g) => (
                <section key={g.key} aria-label={`${g.name} themes`} data-testid={`persona-area-${g.name}`}>
                  <h5 className={groupStyles.areaLabel}>{g.name}</h5>
                  {g.items.map(themeRow)}
                </section>
              ))
            : group.themes.map(themeRow)}
        </div>
        <div className={styles.cell}>
          <h4 className={styles.colHead}>In their words</h4>
          <p className={styles.muted}>Taken from the transcripts, about problems first</p>
          {group.quotes.map((q) => (
            <blockquote key={q.id} className={styles.quote}>
              <p className={styles.quoteText}>“{q.text}”</p>
              <p className={styles.quoteMeta}>
                {q.speaker} · {q.session} · on “{q.themeTitle}”
                <Button kind="ghost" size="sm" className={styles.open} onClick={() => onOpenTranscripts(q.projectId)}>
                  Open transcript
                </Button>
              </p>
            </blockquote>
          ))}
        </div>
      </div>
    </div>
  )
}

// Presentational: who the customers are, grouped by role, each with what they struggle with and what they said.
export function CustomersView({ state, customers, errorText, onOpenTheme, onOpenTranscripts, groupBy = 'none', onGroupBy }: CustomersViewProps) {
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const groups = customers?.groups ?? []
  const toggle = (key: string) => setOpened((o) => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n })
  // The groups start closed, unless there is only one.
  const [started, setStarted] = useState(false)
  if (!started && groups.length > 0) {
    setStarted(true)
    setOpened(startOpen(groups.map((g) => g.key)))
  }
  return (
    <div className={styles.page}>
      <PageHero title="Personas" description="Who our customers are, in the words of the people we have talked to." glow="left" variant="wave" />
      {errorText && <InlineNotification kind="error" lowContrast hideCloseButton title="Something went wrong" subtitle={errorText} />}
      {state === 'loading' && <LoadingSkeleton label="Loading personas" shape="list" />}
      {state === 'empty' && <EmptyState title="No personas yet" message="Analyze a project’s transcripts and the people in it appear here, grouped by their role." />}
      {state === 'ready' && customers && (
        <>
          <div className={styles.listTools}>
            <p className={styles.muted}>
              {plural(groups.length, 'group')} · {plural(customers.totalParticipants, 'participant')}
            </p>
            <div className={styles.toolsMiddle}>{onGroupBy && <GroupBy value={groupBy} onChange={onGroupBy} />}</div>
            <div className={styles.toolsEnd}>
              <Button kind="ghost" size="sm" onClick={() => setOpened(opened.size === groups.length ? new Set() : new Set(groups.map((g) => g.key)))}>
                {opened.size === groups.length ? 'Collapse all' : 'Expand all'}
              </Button>
            </div>
          </div>
          <ul className={styles.list} aria-label="Personas">
            {groups.map((g) => {
              const open = opened.has(g.key)
              return (
                <li key={g.key} className={styles.item} data-testid={`customer-${g.key}`} data-open={open}>
                  <h3 className={styles.itemHead}>
                    <Button kind="ghost" size="md" className={styles.headButton} renderIcon={open ? ChevronUp : ChevronDown} aria-expanded={open} aria-controls={`customer-body-${g.key}`} onClick={() => toggle(g.key)}>
                      <span className={styles.headText}>
                        <span className={styles.name}>{g.name}</span>
                        <span className={styles.status}>
                          {g.opportunities > 0 && <Tag size="sm" type="purple">{plural(g.opportunities, 'opportunity', 'opportunities')}</Tag>}
                          <span className={styles.meta}>
                            {plural(g.participantCount, 'participant')} · {plural(g.projectCount, 'project')}
                          </span>
                        </span>
                      </span>
                    </Button>
                  </h3>
                  {open && <Body group={g} onOpenTheme={onOpenTheme} onOpenTranscripts={onOpenTranscripts} groupBy={groupBy} />}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}

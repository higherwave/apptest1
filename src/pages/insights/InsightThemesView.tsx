import { ChevronDown, ChevronUp } from '@carbon/icons-react'
import { Button, Dropdown, InlineNotification, ProgressBar, Search, Tab, TabList, TabPanel, TabPanels, Table, Tabs, TableBody, TableCell, TableContainer, TableExpandHeader, TableExpandRow, TableExpandedRow, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { Fragment, useState, type ReactNode } from 'react'
import { PeekLink } from '../../peek/PeekLink'
import type { InsightsThemes, PulseTopic } from '../../api/client'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { AssignAreaPanel } from '../areas/AssignAreaPanel'
import { CategoryBadge } from '../themes/CategoryBadge'
import { GroupBy } from './GroupBy'
import { ResumePanel } from '../../resume/ResumePanel'
import { Sparkline } from './Sparkline'
import { InsightsHeader } from './InsightsHeader'
import { RecommendationStrip } from './RecommendationStrip'
import { PriorityNote, RecentMerges, type Curation } from './ThemeCuration'
import { RecommendationBlock, WhereFromBlock } from './ThemeBlocks'
import { ORIGIN_LABEL, STATUS, teamConversations } from './labels'
import { readingText } from '../project/topicCard'
import table from '../../components/DataTable.module.scss'
import styles from './InsightThemesView.module.scss'
import { EmptyNote, EmptyState } from '../../components/EmptyState'
import { FilterBar } from '../../shell/FilterBar'

// The expand column, then Themes, Type, Source, Status, Trend and Participants.
const HEAD_COUNT = 7

export type InsightThemesViewProps = {
  state: 'loading' | 'error' | 'empty' | 'ready'
  overview?: InsightsThemes
  /** The theme whose row is open, if any. */
  openId: string | null
  errorText?: string
  onToggle: (id: string) => void
  /** Owners and editors can clear the "New, review" flag on a theme the model started. */
  canReview?: boolean
  reviewing?: boolean
  onReviewed?: (id: string) => void
  /** Rename, merge, duplicate suggestions and the rank rationale. */
  curation?: Curation
  /** How the table is divided: one list, or a section for each experience category. */
  groupBy?: 'none' | 'area'
  onGroupBy?: (g: 'none' | 'area') => void
  /** Pulse topics, only for an owner who has Pulse on: the Heard strip at the top, and "Also heard in Pulse" on a theme the topic is already covered by. */
  pulseTopics?: PulseTopic[]
  /** Two tabs under the page's top panel: what is new for this person (first), then the themes. Without it the page is the themes alone. */
  tabs?: { active: 'new' | 'themes'; onChange: (t: 'new' | 'themes') => void; newLabel: string; newContent: ReactNode }
}

type Row = InsightsThemes['themes'][number]
type Filter = 'all' | 'recurring' | 'opportunities' | 'needs_attention' | 'worked'

const TREND = { new: 'New', growing: 'Growing', steady: 'Steady', fading: 'Fading' } as const
const FILTERS: { key: Filter; label: string; count: (o: InsightsThemes) => number; keep: (t: Row) => boolean }[] = [
  { key: 'all', label: 'All themes', count: (o) => o.themes.length, keep: () => true },
  { key: 'recurring', label: 'Recurring pain points', count: (o) => o.summary.recurring, keep: (t) => t.projectCount >= 2 && t.category !== 'delight' },
  { key: 'opportunities', label: 'Opportunities', count: (o) => o.summary.opportunities, keep: (t) => t.opportunity },
  { key: 'needs_attention', label: 'Needs attention', count: (o) => o.summary.needsAttention, keep: (t) => t.status === 'needs_attention' },
  { key: 'worked', label: 'Worked', count: (o) => o.summary.worked, keep: (t) => t.status === 'worked' },
]

// One line on how a theme was filed: by the model (with how sure it was) or by hand, and across how many projects. The full list is under "How themes were matched".
function matchLine(t: Row): string | null {
  if (!t.matches.length) return null
  const sure = t.matches.filter((m) => m.method === 'auto' && m.confidence !== null).map((m) => Math.round((m.confidence as number) * 100))
  const hand = t.matches.some((m) => m.method === 'manual')
  const ai = t.matches.some((m) => m.method === 'auto')
  const parts = [
    ai ? `Matched by AI${sure.length ? ` · ${Math.min(...sure) === Math.max(...sure) ? `${sure[0]}%` : `${Math.min(...sure)}–${Math.max(...sure)}%`} sure` : ''}` : null,
    hand ? (ai ? 'some set by hand' : 'Set by hand') : null,
    `in ${plural(t.projectCount, 'project')}`,
  ].filter(Boolean)
  return parts.join(' · ')
}

// What the one-line summary leaves out, as a hover note: the project theme filed here and the model's reason, once for each different match.
function matchDetail(t: Row): string {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const m of t.matches) {
    const line = `${m.themeTitle}${m.method === 'manual' ? ' (set by hand)' : m.confidence !== null ? ` (${Math.round(m.confidence * 100)}%)` : ''}${m.reason ? `: ${m.reason}` : ''}`
    if (!seen.has(line)) {
      seen.add(line)
      lines.push(line)
    }
  }
  return lines.join('\n')
}

const ORDERS: { key: 'reach' | 'priority'; label: string }[] = [
  { key: 'reach', label: 'Reach' },
  { key: 'priority', label: 'Suggested priority' },
]

const NO_CURATION: Curation = { canEdit: false, busy: false, onRationale: () => {} }
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

// Presentational: what the team should do (recommendations), then every theme seen across projects as a row that opens to say where it
// comes from, what it means and what to do about it. Scanning the rows is the point; the evidence lives in each project.
export function InsightThemesView({ state, overview, openId, errorText, onToggle, canReview, reviewing, onReviewed, curation, groupBy = 'none', onGroupBy, pulseTopics, tabs }: InsightThemesViewProps) {
  const [filter, setFilter] = useState<Filter>('all')
  // A recommendation picked on the strip narrows the table to the themes it covers.
  const [recId, setRecId] = useState<string | null>(null)
  const rec = overview?.recommendations.find((r) => r.id === recId) ?? null
  const byCount = overview ? overview.themes.filter(FILTERS.find((f) => f.key === filter)!.keep) : []
  const byRec = rec ? byCount.filter((t) => rec.themes.some((x) => x.id === t.id)) : byCount
  // Search looks only at the theme's own words: its title, its summary and its other names (not quotes, project names or requirements).
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const narrowed = needle ? byRec.filter((t) => [t.title, t.summary ?? '', ...t.aliases].some((text) => text.toLowerCase().includes(needle))) : byRec
  // Reach is the server's order; Suggested priority follows the rank (delights, which are not ranked, last).
  const [order, setOrder] = useState<'reach' | 'priority'>('reach')
  const filterItems = overview ? FILTERS.map((f) => ({ key: f.key, label: f.label, count: f.count(overview) })) : []
  const shown = order === 'priority' ? [...narrowed].sort((a, b) => (a.priority?.rank ?? 1e9) - (b.priority?.rank ?? 1e9)) : narrowed
  // Grouped by experience category: sections in the order their strongest theme appears in the current order, the themes with no area last.
  const [assigning, setAssigning] = useState<Row | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const sections = (() => {
    const by = new Map<string, { key: string; name: string; rows: Row[] }>()
    for (const t of shown) {
      const key = t.area?.id ?? 'unassigned'
      const sec = by.get(key) ?? { key, name: t.area?.name ?? 'Unassigned', rows: [] }
      sec.rows.push(t)
      by.set(key, sec)
    }
    return [...by.values()].sort((a, b) => Number(a.key === 'unassigned') - Number(b.key === 'unassigned'))
  })()
  // Anywhere on the row opens it (the chevron is the keyboard and screen-reader control); a click on a link or button inside does its own thing.
  const rowClick = (id: string) => ({ onClick: (e: { target: EventTarget }) => { if (!(e.target as HTMLElement).closest('button, a, input')) onToggle(id) } })
  const renderRow = (t: Row, overview: InsightsThemes) => {
                const open = t.id === openId
                return (
                  <Fragment key={t.id}>
                  <TableExpandRow
                    aria-label={`${open ? 'Close' : 'Open'} ${t.title}`}
                    className={styles.item}
                    data-testid={`platform-theme-${t.id}`}
                    data-open={open}
                    isExpanded={open}
                    onExpand={() => onToggle(t.id)}
                    {...rowClick(t.id)}
                  >
                    <TableCell className={table.name}>
                      <span className={styles.rowHead}>
                        <span className={`${styles.rowTitle} ${table.clamp}`} title={t.title}>{t.title}</span>
                        {open && matchLine(t) && <span className={styles.matchLine} title={matchDetail(t)}>{matchLine(t)}</span>}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className={styles.chips}>
                        <CategoryBadge category={t.category} quiet />
                        {t.needsReview && <Tag size="sm" type="gray">New · review</Tag>}
                        {order === 'priority' && t.priority && <Tag size="sm" type="gray">#{t.priority.rank}</Tag>}
                        {t.opportunity && <Tag size="sm" type="gray">Opportunity</Tag>}
                      </span>
                    </TableCell>
                    <TableCell className={styles.hideTablet}>
                      <Tag size="sm" type="gray" data-testid={`origin-${t.id}`}>{ORIGIN_LABEL[t.origin]}</Tag>
                    </TableCell>
                    <TableCell>
                      <Tag size="sm" type="gray">{STATUS[t.status].label}</Tag>
                    </TableCell>
                    <TableCell className={styles.hideTablet}>{t.trend && <Sparkline values={t.trendSeries} trend={t.trend} label={`Trend: ${TREND[t.trend]}`} note={`${TREND[t.trend]}: share of each project’s participants, oldest project first: ${t.trendSeries.map((s) => `${Math.round(s * 100)}%`).join(', ')}`} />}</TableCell>
                    <TableCell>
                      <span className={styles.rowCount}>
                        <span className={styles.count} title={`${t.participantCount} of ${overview.totalParticipants} participants in ${plural(t.projectCount, 'project')}`}>
                          {t.participantCount} of {overview.totalParticipants} <span className={styles.muted}>· {plural(t.projectCount, 'project')}</span>
                        </span>
                        <ProgressBar label={`${t.title}: participants`} hideLabel size="small" value={t.participantCount} max={Math.max(overview.totalParticipants, 1)} />
                      </span>
                    </TableCell>
                  </TableExpandRow>
                    {open && (
                      <TableExpandedRow key={`${t.id}-open`} colSpan={HEAD_COUNT}>
                      <div id={`theme-body-${t.id}`} className={styles.detail}>
                        <RecommendationBlock theme={t} overview={overview} />
                        <WhereFromBlock theme={t} overview={overview} />
                        {t.needsReview && (
                          <section aria-label="Needs review" data-testid={`review-${t.id}`}>
                            <h3 className={styles.label}>Needs review</h3>
                            <p className={styles.text}>The AI started this theme because no existing one fit. Check that it is not a duplicate and that the title says the problem plainly.</p>
                            {canReview && onReviewed && (
                              <Button kind="tertiary" size="sm" disabled={reviewing} onClick={() => onReviewed(t.id)}>
                                Mark as reviewed
                              </Button>
                            )}
                          </section>
                        )}
                        {t.area && (
                          <section aria-label="Experience category" data-testid={`area-${t.id}`}>
                            <h3 className={styles.label}>Experience category</h3>
                            <p className={styles.text}>
                              {t.areaFiledByHand ? <>Filed under <strong>{t.area.name}</strong> by a person.</> : <>Filed under <strong>{t.area.name}</strong>.</>}
                            </p>
                            {t.areaFiledByHand && curation?.canEdit && curation.onClearArea && (
                              <Button kind="tertiary" size="sm" disabled={curation.busy} data-testid={`area-undo-${t.id}`} onClick={() => curation.onClearArea!(t.id)}>
                                Undo: take it out of {t.area.name}
                              </Button>
                            )}
                          </section>
                        )}
                        {!t.area && curation?.canEdit && curation.onAssignArea && (
                          <section aria-label="Experience category" data-testid={`assign-area-${t.id}`}>
                            <h3 className={styles.label}>Experience category</h3>
                            <p className={styles.text}>No experience category yet. Adding it to one files this theme, and the project themes behind it, under that category.</p>
                            <Button kind="tertiary" size="sm" disabled={curation.busy} data-testid={`open-assign-${t.id}`} onClick={() => setAssigning(t)}>
                              Add to Experience Category
                            </Button>
                          </section>
                        )}
                        <PriorityNote theme={t} curation={curation ?? NO_CURATION} />
                        <section aria-label="Theme summary">
                          <h3 className={styles.label}>Theme summary</h3>
                          <p className={styles.text}>{t.summary ?? 'No summary yet.'}</p>
                        </section>
                        {(() => {
                          const heard = (pulseTopics ?? []).filter((p) => p.researched.some((r) => r.id === t.id))
                          return heard.length ? (
                            <section aria-label="Also heard in Pulse" data-testid={`heard-${t.id}`}>
                              <h3 className={styles.label}>Also heard in Pulse</h3>
                              <p className={styles.text}>
                                {heard.map((p, i) => (
                                  <span key={p.id}>
                                    {i > 0 && ', '}
                                    <PeekLink target={{ kind: 'topic', id: p.id }}>{p.title}</PeekLink> ({p.signals} {p.signals === 1 ? 'signal' : 'signals'}
                                    {p.addressed ? <span data-testid={`heard-reading-${p.id}`}>, {readingText(p.addressed).toLowerCase()}</span> : null})
                                  </span>
                                ))}
                              </p>
                            </section>
                          ) : null
                        })()}
                      </div>
                      </TableExpandedRow>
                    )}
                  </Fragment>
                )
  }
  // The recommendations, the toolbar and the themes table: the Themes tab (or the whole page when there are no tabs).
  const themesBlock = state === 'ready' && overview ? (
    <>
          <RecommendationStrip recs={overview.recommendations} selectedId={recId} onSelect={setRecId} />

          <div className={styles.group}>
            <h2 id="themes-heading" className={tabs ? styles.hidden : styles.sectionHeading}>Themes across projects</h2>

            <FilterBar>
              <div className={styles.search}>
                <Search size="md" labelText="Search themes" placeholder="Search themes" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="theme-search" />
              </div>
              <div className={styles.pick} data-tour="theme-filters" data-testid="theme-filter">
                <Dropdown
                  id="theme-filter"
                  titleText="Show"
                  hideLabel
                  label="Show"
                  size="md"
                  items={filterItems}
                  itemToString={(i) => (i ? `${i.label} (${i.count})` : '')}
                  selectedItem={filterItems.find((f) => f.key === filter)}
                  renderSelectedItem={(i) => `Show: ${i.label} (${i.count})`}
                  onChange={({ selectedItem }) => selectedItem && setFilter(selectedItem.key as Filter)}
                />
              </div>
              <div className={styles.pick} data-testid="theme-order">
                <Dropdown
                  id="theme-order"
                  titleText="Order by"
                  hideLabel
                  label="Order by"
                  size="md"
                  items={ORDERS}
                  itemToString={(i) => i?.label ?? ''}
                  selectedItem={ORDERS.find((o) => o.key === order)}
                  renderSelectedItem={(i) => `Order by: ${i.label}`}
                  onChange={({ selectedItem }) => selectedItem && setOrder(selectedItem.key)}
                />
              </div>
              <div className={styles.pick}>{onGroupBy && <GroupBy compact value={groupBy} onChange={onGroupBy} />}</div>
            </FilterBar>
          </div>

          {rec && (
            <p className={styles.picked} role="status">
              <span>
                Showing {plural(shown.length, 'theme')} for: <strong>{rec.title}</strong>
              </span>
              <Button kind="ghost" size="sm" onClick={() => setRecId(null)}>
                Clear
              </Button>
            </p>
          )}

          {shown.length === 0 && <EmptyNote live>No theme matches {needle ? `“${query.trim()}”` : 'that'}. Search looks at a theme’s title, summary and other names.</EmptyNote>}
          <TableContainer className={`${table.table} ${table.tall}`}>
            <Table size="lg" aria-labelledby="themes-heading" className={styles.grid}>
              <TableHead>
                <TableRow>
                  <TableExpandHeader aria-label="Expand a row" className={styles.expandCol} />
                  <TableHeader>Themes</TableHeader>
                  <TableHeader className={styles.typeCol}>Type</TableHeader>
                  <TableHeader className={`${styles.sourceCol} ${styles.hideTablet}`}>Source</TableHeader>
                  <TableHeader className={styles.statusCol}>Status</TableHeader>
                  <TableHeader className={`${styles.trendCol} ${styles.hideTablet}`}>Trend</TableHeader>
                  <TableHeader className={styles.participantsCol}>Participants</TableHeader>
                </TableRow>
              </TableHead>
              {groupBy === 'area' ? (
                sections.map((sec) => {
                  const collapsedNow = collapsed.has(sec.key)
                  return (
                    <TableBody key={sec.key} aria-label={`${sec.name} themes`} data-testid={`area-group-${sec.name}`}>
                      <TableRow className={styles.areaRow}>
                        <TableCell colSpan={HEAD_COUNT}>
                          <Button kind="ghost" size="md" className={styles.areaHead} renderIcon={collapsedNow ? ChevronDown : ChevronUp} aria-expanded={!collapsedNow} data-testid={`area-head-${sec.name}`} onClick={() => setCollapsed((c) => { const n = new Set(c); if (n.has(sec.key)) n.delete(sec.key); else n.add(sec.key); return n })}>
                            <span className={styles.areaName}>{sec.name}</span>
                            <span className={styles.muted}>{plural(sec.rows.length, 'theme')}</span>
                          </Button>
                        </TableCell>
                      </TableRow>
                      {!collapsedNow && sec.rows.map((t) => renderRow(t, overview))}
                    </TableBody>
                  )
                })
              ) : (
                <TableBody>{shown.map((t) => renderRow(t, overview))}</TableBody>
              )}
            </Table>
          </TableContainer>
          <RecentMerges curation={curation ?? NO_CURATION} />
    </>
  ) : null

  return (
    <div className={styles.page}>
      <InsightsHeader title="Platform Insights" description="What the team has learned across research projects" />
      <ResumePanel />
      {errorText && <InlineNotification kind="error" lowContrast hideCloseButton title="Something went wrong" subtitle={errorText} />}
      {state === 'loading' && (
        <SkeletonRegion label="Loading insights">
          <SkeletonList cards={3} toolbar rows={6} />
        </SkeletonRegion>
      )}
      {state === 'empty' && <EmptyState title="No themes yet" message="Analyze a project’s transcripts and its themes appear here." />}
      {state === 'ready' && overview && tabs ? (
        <Tabs selectedIndex={tabs.active === 'new' ? 0 : 1} onChange={({ selectedIndex }) => tabs.onChange(selectedIndex === 0 ? 'new' : 'themes')}>
          <TabList aria-label="Platform Insights views">
            <Tab data-testid="tab-new">{tabs.newLabel}</Tab>
            <Tab data-testid="tab-themes">Themes across projects</Tab>
          </TabList>
          <TabPanels>
            <TabPanel className={styles.panel} data-testid="panel-new">{tabs.newContent}</TabPanel>
            <TabPanel className={styles.panel} data-testid="panel-themes">{themesBlock}</TabPanel>
          </TabPanels>
        </Tabs>
      ) : (
        themesBlock
      )}
      <AssignAreaPanel
        open={!!assigning}
        themeTitle={assigning?.title ?? ''}
        onClose={() => setAssigning(null)}
        onChoose={(areaId) => {
          if (assigning) curation?.onAssignArea?.(assigning.id, areaId)
          setAssigning(null)
        }}
      />
    </div>
  )
}

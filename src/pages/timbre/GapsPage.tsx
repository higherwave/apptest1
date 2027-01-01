import { useState } from 'react'
import { Dropdown, InlineNotification, Search, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type TimbreGap } from '../../api/client'
import { useMe, useTimbreGaps } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { StatusTag } from '../../components/StatusTag'
import { LogsHeader } from './DesignSystemHeader'
import { TimbreNotFound } from './TimbreNotFound'
import table from '../../components/DataTable.module.scss'
import styles from './Timbre.module.scss'
import { EmptyNote, EmptyState } from '../../components/EmptyState'
import { FilterBar } from '../../shell/FilterBar'

// Gaps (slice C, 2026-12-18): what is out of compliance now, from the newest check of everything that is checked. It is the answer to "what is out of compliance?";
// "what to use" is the design system and the patterns, kept apart. Filters are read in the browser: a workspace's gaps are a short list.
const WHERE = { prototype: 'Gallery prototype', page: 'Watched page', design: 'Current work design', repo: 'Repo' } as const
type Option = { key: string; label: string }
const ANY = { key: 'any', label: 'Any' }
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

export function GapsPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const gaps = useTimbreGaps(!!access)
  const [flag, setFlag] = useState<Option>(ANY)
  const [group, setGroup] = useState<Option>(ANY)
  const [where, setWhere] = useState<Option>(ANY)
  const [rule, setRule] = useState<Option>(ANY)
  const [search, setSearch] = useState('')
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const data = gaps.data
  const all = data?.gaps ?? []
  const rules: Option[] = [ANY, ...[...new Map(all.map((g) => [g.rule, g.title])).entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([key, label]) => ({ key, label }))]
  const words = search.trim().toLowerCase()
  const shown = all.filter((g) => (flag.key === 'any' || g.flag === flag.key) && (group.key === 'any' || g.group === group.key) && (where.key === 'any' || g.where === where.key) && (rule.key === 'any' || g.rule === rule.key) && (!words || `${g.itemName} ${g.title}`.toLowerCase().includes(words)))
  const blocks = all.filter((g) => g.flag === 'block').length
  const looked = data ? Object.values(data.checked).reduce((a, b) => a + b, 0) : 0
  return (
    <div className={styles.page}>
      <LogsHeader />
      <p className={styles.intro}>What is out of compliance right now, from the newest check of each gallery prototype, watched page, Current work design and connected repo. A gap leaves this list when the next check no longer finds it. What to use instead is in the design system and the patterns.</p>
      {gaps.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(gaps.error)} />}
      {!data && !gaps.isError && <SkeletonRegion label="Loading the gaps"><SkeletonCard lines={4} /></SkeletonRegion>}
      {data && (
        <>
          {all.length === 0 && looked === 0 ? (
            <EmptyState testId="gaps-count" title="Nothing has been checked yet" message="Gaps appear here once a prototype, watched page, design or connected repo has been checked." />
          ) : (
          <p className={styles.itemText} role="status" data-testid="gaps-count">
            {all.length === 0
              ? `No gaps. ${looked} checked ${looked === 1 ? 'item has' : 'items have'} none.`
              : `${shown.length === all.length ? all.length : `${shown.length} of ${all.length}`} ${all.length === 1 ? 'gap' : 'gaps'}, ${blocks} ${blocks === 1 ? 'is a Block' : 'are Blocks'}. Blocks first.`}
          </p>
          )}
          {all.length > 0 && (
            <FilterBar>
              <Search size="md" labelText="Search the gaps" placeholder="Search by item or rule" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="gaps-search" />
              <Dropdown id="gaps-flag" titleText="Flag" label="Flag" size="md" items={[ANY, { key: 'block', label: 'Block' }, { key: 'warn', label: 'Warn' }]} itemToString={(o) => (o ? (o.key === 'any' ? 'Any flag' : o.label) : '')} selectedItem={flag} onChange={({ selectedItem }) => setFlag(selectedItem ?? ANY)} />
              <Dropdown id="gaps-group" titleText="Category" label="Category" size="md" items={[ANY, ...data.groups.map((g) => ({ key: g.id, label: g.title }))]} itemToString={(o) => (o ? (o.key === 'any' ? 'Any category' : o.label) : '')} selectedItem={group} onChange={({ selectedItem }) => setGroup(selectedItem ?? ANY)} />
              <Dropdown id="gaps-where" titleText="Found in" label="Found in" size="md" items={[ANY, ...Object.entries(WHERE).map(([key, label]) => ({ key, label }))]} itemToString={(o) => (o ? (o.key === 'any' ? 'Anywhere' : o.label) : '')} selectedItem={where} onChange={({ selectedItem }) => setWhere(selectedItem ?? ANY)} />
              <Dropdown id="gaps-rule" titleText="Rule" label="Rule" size="md" items={rules} itemToString={(o) => (o ? (o.key === 'any' ? 'Any rule' : o.label) : '')} selectedItem={rule} onChange={({ selectedItem }) => setRule(selectedItem ?? ANY)} />
            </FilterBar>
          )}
          {shown.length > 0 && (
            <TableContainer className={`${table.table} ${table.compact}`}>
              <Table aria-label="Gaps, Blocks first" size="md" data-testid="gaps-table">
                <TableHead>
                  <TableRow>
                    <TableHeader>Flag</TableHeader>
                    <TableHeader>Rule</TableHeader>
                    <TableHeader>Found in</TableHeader>
                    <TableHeader className={table.end}>Places</TableHeader>
                    <TableHeader>Last checked</TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shown.map((g: TimbreGap) => (
                    <TableRow key={g.key} data-testid={`gap-${g.where}-${g.rule}`} data-flag={g.flag}>
                      <TableCell><StatusTag kind={g.flag === 'block' ? 'error' : 'warning'} size="sm">{g.flag === 'block' ? 'Block' : 'Warn'}</StatusTag></TableCell>
                      <TableCell>
                        <div>{g.title}</div>
                        {g.examples.length > 0 && <div className={styles.itemText}>{g.examples.join(' · ')}</div>}
                      </TableCell>
                      <TableCell>
                        <Link to={g.href}>{g.itemName}</Link>
                        <div className={styles.itemText}>{WHERE[g.where]}</div>
                      </TableCell>
                      <TableCell className={table.end}>{g.count}</TableCell>
                      <TableCell>{when(g.checkedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {all.length > 0 && shown.length === 0 && <EmptyNote live testId="gaps-no-match">No gap matches.</EmptyNote>}
        </>
      )}
    </div>
  )
}

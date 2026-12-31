import { Button, Dropdown, InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@carbon/react'
import type { AuditEntry, AuditGroup } from '../../api/client'
import { AUDIT_RANGES, describe, GROUP_LABEL, type AuditRange } from './auditText'
import table from '../../components/DataTable.module.scss'
import styles from './AuditLogView.module.scss'
import { LoadingSkeleton } from '../../components/Skeletons'

const FILTERS: { key: AuditGroup | 'all'; label: string }[] = [{ key: 'all', label: 'All changes' }, ...(Object.keys(GROUP_LABEL) as AuditGroup[]).map((key) => ({ key, label: GROUP_LABEL[key] }))]

export type AuditLogViewProps = {
  state: 'loading' | 'error' | 'ready'
  entries: AuditEntry[]
  group: AuditGroup | 'all'
  /** The workspace's teams, to narrow the log to one (shown when there is more than one). */
  teams: { id: string; name: string }[]
  team: string
  onTeam: (id: string) => void
  /** The date filter: when the changes were made. */
  range: AuditRange
  onRange: (r: AuditRange) => void
  errorText?: string
  hasMore: boolean
  loadingMore: boolean
  onGroup: (g: AuditGroup | 'all') => void
  onMore: () => void
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// Presentational: what changed in the workspace and who changed it, newest first, one kind of change at a time. Owners only.
export function AuditLogView(p: AuditLogViewProps) {
  return (
    <div className={styles.page}>
      <p className={styles.intro}>What changed in this workspace, and who changed it: people and roles, experience categories, projects, journeys and Jira hand-offs.</p>

      <div>
        <div className={styles.filter}>
          {p.teams.length > 1 && (
            <Dropdown
              id="audit-team"
              titleText="Team"
              label="All teams"
              size="md"
              items={[{ id: 'all', name: 'All teams' }, ...p.teams]}
              itemToString={(t) => t?.name ?? ''}
              selectedItem={p.team === 'all' ? { id: 'all', name: 'All teams' } : (p.teams.find((t) => t.id === p.team) ?? null)}
              onChange={({ selectedItem }) => selectedItem && p.onTeam(selectedItem.id)}
            />
          )}
          <Dropdown
            id="audit-group"
            titleText="Show"
            label="All changes"
            size="md"
            items={FILTERS}
            itemToString={(f) => f?.label ?? ''}
            selectedItem={FILTERS.find((f) => f.key === p.group)}
            onChange={({ selectedItem }) => selectedItem && p.onGroup(selectedItem.key)}
          />
          <Dropdown
            id="audit-range"
            titleText="When"
            label="All time"
            size="md"
            items={AUDIT_RANGES}
            itemToString={(r) => r?.label ?? ''}
            selectedItem={AUDIT_RANGES.find((r) => r.key === p.range)}
            onChange={({ selectedItem }) => selectedItem && p.onRange(selectedItem.key)}
          />
        </div>
      </div>

      {p.errorText && <InlineNotification kind="error" lowContrast hideCloseButton title="Something went wrong" subtitle={p.errorText} />}
      {p.state === 'loading' && <LoadingSkeleton label="Loading the audit log" shape="table" rows={8} />}
      {p.state === 'ready' && p.entries.length === 0 && <p className={styles.intro}>{p.range === 'all' ? 'Nothing has changed yet.' : 'Nothing changed in that time.'}</p>}
      {p.state === 'ready' && p.entries.length > 0 && (
        <TableContainer className={`${table.table} ${table.compact}`}>
          <Table size="md" aria-label="Audit log">
            <TableHead>
              <TableRow>
                {['When', 'Who', 'Change', 'Details'].map((h) => (
                  <TableHeader key={h}>{h}</TableHeader>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {p.entries.map((e) => {
                const d = describe(e)
                return (
                  <TableRow key={e.id} data-testid="audit-row">
                    <TableCell className={table.muted}>{when(e.createdAt)}</TableCell>
                    <TableCell>{e.actor?.name ?? 'The system'}</TableCell>
                    <TableCell>
                      {d.what}
                      {e.team && p.teams.length > 1 && <span className={styles.muted}> · {e.team.name}</span>}
                    </TableCell>
                    <TableCell className={table.muted}>{d.detail}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {p.hasMore && (
        <div>
          <Button kind="tertiary" size="md" disabled={p.loadingMore} onClick={p.onMore}>
            {p.loadingMore ? 'Loading…' : 'Show more'}
          </Button>
        </div>
      )}
    </div>
  )
}

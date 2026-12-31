import { Button, InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import type { CreateTeamInput, Member, SaveTeamInput, Team } from '../../api/client'
import { RightPanel } from '../../components/RightPanel'
import { initials } from '../people/peopleLogic'
import { TeamPanel } from './TeamPanel'
import table from '../../components/DataTable.module.scss'
import styles from './TeamsView.module.scss'
import { T } from '../../../shared/terms.mjs'
import { LoadingSkeleton } from '../../components/Skeletons'

export type TeamsViewProps = {
  state: 'loading' | 'error' | 'ready'
  teams: Team[]
  members: Member[]
  /** The people of teams other than the default come from sign-in groups. */
  groupsManage: boolean
  errorText?: string
  notice?: string
  busy: boolean
  /** The panel open: a team by id, or a new one. */
  panel: { type: 'new' } | { type: 'team'; id: string } | null
  panelError?: string
  onNew: () => void
  onOpen: (id: string) => void
  onClosePanel: () => void
  onCreate: (input: CreateTeamInput) => void
  onSave: (id: string, change: SaveTeamInput) => void
  onDelete: (id: string) => void
}

const MAX_AVATARS = 4

// Presentational: the teams of the workspace, who is in each, where its launches are announced, its projects and whether its approvals are covered. Everything is
// edited in a right-hand panel, as a draft that Save commits.
export function TeamsView(p: TeamsViewProps) {
  const openId = p.panel?.type === 'team' ? p.panel.id : undefined
  const team = openId ? p.teams.find((t) => t.id === openId) : undefined
  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.intro}>A team owns projects, and a person has a role in each team they belong to. Owners of the workspace see every team’s projects; everyone else sees only their own teams’. Anyone invited to the workspace starts in the default team.</p>
        </div>
        <Button kind="primary" size="md" onClick={p.onNew} data-testid="new-team">New team</Button>
      </div>
      {p.errorText && <InlineNotification kind="error" lowContrast hideCloseButton title="Something went wrong" subtitle={p.errorText} />}
      {p.notice && <InlineNotification kind="success" lowContrast hideCloseButton title="Saved" subtitle={p.notice} data-testid="teams-notice" />}
      {p.state === 'loading' && <LoadingSkeleton label="Loading teams" shape="table" />}
      {p.state === 'ready' && (
        <TableContainer className={table.table}>
          <Table size="lg" aria-label="Teams" data-testid="teams-table">
            <TableHead>
              <TableRow>
                <TableHeader>Team</TableHeader>
                <TableHeader>Members</TableHeader>
                <TableHeader>Slack channel</TableHeader>
                <TableHeader className={table.end}>Projects</TableHeader>
                <TableHeader>{T.Approvals}</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {p.teams.map((t) => (
                <TableRow key={t.id} className={styles.row} data-testid={`team-${t.name}`} data-selected={openId === t.id ? true : undefined}>
                  <TableCell>
                    <div className={styles.inline}>
                      <Button kind="ghost" size="sm" className={styles.nameButton} data-testid={`open-team-${t.name}`} onClick={() => p.onOpen(t.id)}>{t.name}</Button>
                      {t.isDefault && <Tag size="sm" type="gray" className={styles.tag}>Default</Tag>}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className={styles.inline}>
                      <span className={styles.stack} aria-hidden="true">
                        {t.members.slice(0, MAX_AVATARS).map((m) => <span key={m.memberId} className={styles.stacked}>{initials(m.displayName || m.email)}</span>)}
                      </span>
                      <span className={styles.sub}>{t.members.length} {t.members.length === 1 ? 'person' : 'people'}</span>
                    </div>
                  </TableCell>
                  <TableCell>{t.slackChannel ? `#${t.slackChannel}` : <span className={styles.muted}>Not posting</span>}</TableCell>
                  <TableCell className={table.end}>{t.projects.length}</TableCell>
                  <TableCell data-testid={`team-approvals-${t.name}`}>
                    {t.gaps === 0 ? <span className={styles.covered}>Covered</span> : <span className={styles.gapText}>{t.gaps} {t.gaps === 1 ? 'gap' : 'gaps'}</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <RightPanel open={p.panel?.type === 'new'} heading="New team" label="Teams" onClose={p.onClosePanel}>
        {p.panel?.type === 'new' && (
          <TeamPanel teams={p.teams} members={p.members} membersLocked={false} busy={p.busy} error={p.panelError} onCancel={p.onClosePanel} onSave={() => undefined} onDelete={() => undefined} onCreate={p.onCreate} />
        )}
      </RightPanel>
      <RightPanel open={!!team} heading={team?.name ?? 'Team'} label="Teams" onClose={p.onClosePanel}>
        {team && (
          <TeamPanel
            key={team.id}
            team={team}
            teams={p.teams}
            members={p.members}
            membersLocked={p.groupsManage && !team.isDefault}
            busy={p.busy}
            error={p.panelError}
            onCancel={p.onClosePanel}
            onSave={(change) => p.onSave(team.id, change)}
            onCreate={() => undefined}
            onDelete={() => p.onDelete(team.id)}
          />
        )}
      </RightPanel>
    </div>
  )
}

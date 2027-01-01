import { Help } from '@carbon/icons-react'
import { Button, Dropdown, InlineNotification, Modal, OverflowMenu, OverflowMenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tile } from '@carbon/react'
import { useState } from 'react'
import type { Project } from '../../api/client'
import { PageHero } from '../../shell/PageHero'
import { StatusTag } from '../../shell/StatusTag'
import { ProjectCard } from './ProjectCard'
import { goTo, STAT_STEPS, stepHref, type ProjectStep } from './ProjectStats'
import table from '../../components/DataTable.module.scss'
import styles from './ProjectsView.module.scss'
import { EmptyState } from '../../components/EmptyState'
import { LoadingSkeleton } from '../../components/Skeletons'

export type ProjectsViewProps = {
  state: 'loading' | 'error' | 'empty' | 'ready'
  projects: Project[]
  errorText?: string
  /** The demo is read-only for visitors without the token, so creating a project is unavailable. */
  readOnly: boolean
  onOpen: (project: Project) => void
  /** Opens one step of a project, from a count on its card or row. */
  onGo: (project: Project, step: ProjectStep) => void
  onNew: () => void
  /** Present only when the person can edit. */
  onRemove?: (project: Project) => void
  /** The project awaiting a delete confirmation, if any. */
  removing: Project | null
  removePending: boolean
  removeError?: string
  /** `permanent` is true when an owner chose to delete for good instead of moving it to the Trash. */
  onConfirmRemove: (permanent: boolean) => void
  onCancelRemove: () => void
  /** Owners may delete for good; everyone else can only move a project to the Trash. */
  canDeleteForGood?: boolean
  /** Whether the person may change this project (they edit in its team). Projects they may only read show "View only" and have no remove menu. */
  canChange: (project: Project) => boolean
}

type Layout = 'cards' | 'list'
const LAYOUT_KEY = 'signalflow.projects.layout'
const readLayout = (): Layout => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'cards'
  } catch {
    return 'cards'
  }
}

// Presentational: loading, error, empty and ready are all declared here. Data comes from the container.
export function ProjectsView({ state, projects, errorText, readOnly, onOpen, onGo, onNew, onRemove, removing, removePending, removeError, onConfirmRemove, onCancelRemove, canDeleteForGood, canChange }: ProjectsViewProps) {
  const [layout, setLayout] = useState<Layout>(readLayout)
  // The second step of an owner's "Delete now": a confirmation that it cannot be undone.
  const [forGood, setForGood] = useState(false)
  const cancelRemove = () => {
    setForGood(false)
    onCancelRemove()
  }
  const [teamFilter, setTeamFilter] = useState('all')
  // With more than one team's projects in the list, each says which team it is, and the list can be narrowed to one.
  const teams = [...new Map(projects.filter((p) => p.teamId).map((p) => [p.teamId as string, p.teamName ?? ''])).entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  const showTeams = teams.length > 1
  const shown = showTeams && teamFilter !== 'all' ? projects.filter((p) => p.teamId === teamFilter) : projects
  const choose = (next: Layout) => {
    setLayout(next)
    try {
      localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      // the choice just is not remembered
    }
  }

  return (
    <div className={styles.page}>
      <PageHero title="Projects" description="From research to release" variant="wave">
        <Button kind="primary" disabled={readOnly} onClick={onNew}>
          New project
        </Button>
      </PageHero>

      <div className={styles.body}>
      {state === 'loading' && <LoadingSkeleton label="Loading projects" shape="cards" rows={4} />}

      {state === 'error' && <InlineNotification kind="warning" lowContrast hideCloseButton title="Projects" subtitle={errorText} />}

      {state === 'empty' && (
        <EmptyState title="No projects yet" message="Start a project to plan a study and add transcripts." />
      )}

      {state === 'ready' && (
        <>
          <div className={styles.toolbar}>
            <div className={styles.countRow}>
              <p className={styles.count}>{shown.length === 1 ? '1 project' : `${shown.length} projects`}</p>
              {showTeams && (
                <Dropdown
                  id="project-team-filter"
                  className={styles.teamFilter}
                  titleText="Team"
                  hideLabel
                  label="All teams"
                  size="sm"
                  items={[{ id: 'all', name: 'All teams' }, ...teams]}
                  itemToString={(t) => t?.name ?? ''}
                  selectedItem={teamFilter === 'all' ? { id: 'all', name: 'All teams' } : (teams.find((t) => t.id === teamFilter) ?? null)}
                  onChange={({ selectedItem }) => selectedItem && setTeamFilter(selectedItem.id)}
                />
              )}
            </div>
            <div className={styles.switch} role="group" aria-label="Show projects as">
              <Button kind={layout === 'cards' ? 'primary' : 'ghost'} size="sm" aria-pressed={layout === 'cards'} onClick={() => choose('cards')}>
                Cards
              </Button>
              <Button kind={layout === 'list' ? 'primary' : 'ghost'} size="sm" aria-pressed={layout === 'list'} onClick={() => choose('list')}>
                List
              </Button>
            </div>
          </div>
          {layout === 'cards' ? (
            <div className={styles.grid}>
              {shown.map((project) => (
                <ProjectCard key={project.id} project={project} onOpen={onOpen} onGo={onGo} onRemove={onRemove} team={showTeams ? (project.teamName ?? undefined) : undefined} viewOnly={!canChange(project)} />
              ))}
            </div>
          ) : (
            <TableContainer className={table.table}>
              <Table size="lg" aria-label="Projects">
                <TableHead>
                  <TableRow>
                    <TableHeader className={styles.projectCol}>Project</TableHeader>
                    <TableHeader className={styles.hideNarrow}>Methods</TableHeader>
                    <TableHeader>Status</TableHeader>
                    {STAT_STEPS.map((s) => (
                      <TableHeader key={s.key} className={table.end}>
                        {s.label}
                      </TableHeader>
                    ))}
                    <TableHeader aria-label="Actions" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shown.map((project) => {
                    const openStep: ProjectStep = project.status === 'analyzed' ? 'themes' : 'plan'
                    return (
                      <TableRow key={project.id} data-testid={`project-row-${project.id}`} data-status={project.status}>
                        <TableCell>
                          <span className={styles.rowProject} data-status={project.status} data-tint={project.color}>
                            <a className={`${styles.rowName} ${table.clamp}`} title={project.name} href={stepHref(project, openStep)} onClick={goTo(() => onOpen(project), openStep)}>
                              {project.name}
                            </a>
                          </span>
                        </TableCell>
                        <TableCell className={`${table.muted} ${styles.hideNarrow}`}>
                          <span className={styles.rowMuted} title={project.methods.length > 1 ? project.methods.join(', ') : undefined}>
                            {project.methods.length ? project.methods.join(', ') : 'No methods'}
                            {showTeams && project.teamName ? ` · ${project.teamName}${canChange(project) ? '' : ' · View only'}` : ''}
                          </span>
                        </TableCell>
                        <TableCell>
                          <StatusTag status={project.status} />
                        </TableCell>
                        {STAT_STEPS.map((s) => (
                          <TableCell key={s.key} className={table.end}>
                            {project.status === 'analyzed' ? (
                              <a className={styles.rowLink} href={stepHref(project, s.step)} aria-label={`${project[s.key]} ${s.label} of ${project.name}`} onClick={goTo((step) => onGo(project, step), s.step)}>
                                {project[s.key]}
                              </a>
                            ) : (
                              project[s.key]
                            )}
                          </TableCell>
                        ))}
                        <TableCell className={table.end}>
                          {onRemove && canChange(project) && (
                            <OverflowMenu iconDescription={`Actions for ${project.name}`} flipped size="sm">
                              <OverflowMenuItem itemText="Delete project" isDelete onClick={() => onRemove(project)} />
                            </OverflowMenu>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </>
      )}

      </div>

      {forGood ? (
        <Modal
          open={removing !== null}
          danger alert
          size="sm"
          modalHeading="Delete now?"
          primaryButtonText={removePending ? 'Deleting…' : 'Delete now'}
          secondaryButtonText="Cancel"
          primaryButtonDisabled={removePending}
          onRequestClose={cancelRemove}
          onRequestSubmit={() => onConfirmRemove(true)}
        >
          <p className={styles.confirm}>
            This deletes <strong>{removing?.name}</strong> and everything under it for good: its plan, transcripts, themes and requirements. It cannot be restored.
          </p>
          {removeError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not deleted" subtitle={removeError} />}
        </Modal>
      ) : (
        <Modal
          open={removing !== null}
          size="sm"
          modalHeading="Delete this project?"
          primaryButtonText={removePending ? 'Moving…' : 'Move to Trash'}
          {...(canDeleteForGood
            ? { secondaryButtons: [{ buttonText: 'Cancel', onClick: cancelRemove }, { buttonText: 'Delete now…', onClick: () => setForGood(true) }] as [{ buttonText: string; onClick: () => void }, { buttonText: string; onClick: () => void }] }
            : { secondaryButtonText: 'Cancel' })}
          primaryButtonDisabled={removePending}
          onRequestClose={cancelRemove}
          onRequestSubmit={() => onConfirmRemove(false)}
        >
          <p className={styles.confirm}>
            <strong>{removing?.name}</strong> and everything under it moves to the Trash.
            <Button
              kind="ghost"
              size="sm"
              hasIconOnly
              renderIcon={Help}
              iconDescription="You can restore it from My deleted items, in your account menu, for 90 days. After that it is removed for good."
              tooltipPosition="right"
              data-testid="trash-help"
            />
          </p>
          {removeError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not deleted" subtitle={removeError} />}
        </Modal>
      )}
    </div>
  )
}

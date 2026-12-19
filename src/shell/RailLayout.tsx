import { ChevronLeft, Help, Locked, Menu } from '@carbon/icons-react'
import { Button } from '@carbon/react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useMe, useProject, useProjectStage, usePulseTopic } from '../api/hooks'
import type { StepKey } from '../api/client'
import { AccessBar } from '../auth/AccessBar'
import { useTour } from '../tour/tourContext'
import { appFor } from './apps'
import { LockTag } from './LockTag'
import { STEPS } from './nav'
import { NotificationBell } from './NotificationBell'
import { RAIL_APPS, railAppFor } from './railNav'
import { StatusTag } from './StatusTag'
import styles from './RailLayout.module.scss'

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

// The rail experiment's frame: a dark rail of apps, a white panel of the open app's pages, and the page beside them. The panel has two levels, as on a phone: the app's
// pages, and inside one of them (a topic, a project) its own list with a way back. Platform Insights has no panel; the rest of the platform starts from it.
export function RailLayout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const me = useMe()
  const tour = useTour()
  const [drawer, setDrawer] = useState(false)

  const app = railAppFor(pathname)
  const hasPanel = !!app && app.pages.length > 0

  const project = pathname.match(/^\/projects\/([^/]+)\/([^/]+)/)
  const projectId = project && project[1] !== 'new' ? project[1] : null
  const creating = pathname === '/projects/new'
  const topicId = pathname.match(/^\/pulse\/topics\/([^/]+)/)?.[1] ?? null
  const inProject = app?.key === 'pulse' && (!!projectId || creating)
  const inTopic = app?.key === 'pulse' && !!topicId
  const deeper = inProject || inTopic

  const projectDetail = useProject(projectId ?? undefined)
  const stage = useProjectStage(projectId ?? undefined)
  const topic = usePulseTopic(topicId ?? undefined)

  // Pulse and Harmonic are switched on for a workspace: the server says whether this person may use them. Pulse always stays, since Projects are its pages too.
  const pages = (app?.pages ?? []).filter((p) => !(app?.key === 'pulse' && p.label === 'Topics' && !me.data?.features.pulse))
  const rail = RAIL_APPS.filter((a) => (a.key === 'timbre' ? !!me.data?.timbre : true))

  const go = (to: string) => (event: MouseEvent) => {
    event.preventDefault()
    setDrawer(false)
    navigate(to)
  }

  return (
    <div className={styles.layout}>
      <nav className={styles.rail} aria-label="Apps" data-testid="rail">
        <Button kind="ghost" size="md" className={styles.menuButton} renderIcon={Menu} iconDescription="Pages" hasIconOnly aria-expanded={drawer} data-testid="rail-menu" onClick={() => setDrawer((o) => !o)} />
        {rail.map((a) => (
          <a key={a.key} href={a.to} data-label={a.name} aria-current={a.key === app?.key ? 'true' : undefined} className={cx(styles.app, a.key === app?.key && styles.appOn)} onClick={go(a.to)}>
            <img src={a.mark} alt="" width={28} height={28} />
            <span>{a.name}</span>
          </a>
        ))}
        <div className={styles.util}>
          {appFor(pathname).hasTour && (
            <Button kind="ghost" size="md" className={styles.help} renderIcon={Help} iconDescription="Take a tour" hasIconOnly data-testid="take-a-tour" onClick={tour.openWelcome} />
          )}
          <NotificationBell />
          <AccessBar />
        </div>
      </nav>

      {hasPanel && app && (
        <nav className={cx(styles.panel, drawer && styles.panelOpen)} aria-label="Pages" data-testid="rail-panel">
          <div className={cx(styles.view, deeper && styles.viewOff)} inert={deeper}>
            <div className={styles.head}>
              <img src={app.mark} alt="" width={24} height={24} className={styles.headMark} />
              <span>{app.name}</span>
            </div>
            <p className={styles.about}>{app.description}</p>
            <div className={styles.pages}>
              {pages.map((p) => (
                <a key={p.to} href={p.to} data-label={p.label} aria-current={p.match(pathname) ? 'page' : undefined} className={styles.page} onClick={go(p.to)}>
                  {p.label}
                </a>
              ))}
            </div>
          </div>
          <div className={cx(styles.view, styles.viewIn, !deeper && styles.viewOffRight)} inert={!deeper}>
            <a href={inTopic ? '/pulse' : '/projects'} className={styles.back} data-label={inTopic ? 'Topics' : 'Projects'} aria-label={inTopic ? 'Back to topics' : 'Back to projects'} onClick={go(inTopic ? '/pulse' : '/projects')}>
              <ChevronLeft size={20} aria-hidden />
              <span>{inTopic ? 'Topics' : 'Projects'}</span>
            </a>
            <p className={styles.deepName}>{inTopic ? (topic.data?.title ?? '') : creating ? 'New project' : (projectDetail.data?.name ?? '')}</p>
            {inProject && projectDetail.data && !creating && (
              <div className={styles.tags}>
                <StatusTag status={projectDetail.data.status} />
                {projectId && <LockTag projectId={projectId} />}
              </div>
            )}
            {inTopic && <p className={styles.about}>The customer words behind this topic, who raised it, and why it ranks where it does.</p>}
            {inProject && (
              <div className={styles.pages} data-nav>
                {STEPS.map((s) => {
                  const tab = projectId ? stage.data?.tabs[s.key as StepKey] : undefined
                  const locked = creating ? s.key !== 'plan' : tab ? !tab.enabled : false
                  const to = creating ? '/projects/new' : `/projects/${projectId}/${s.key}`
                  const active = creating ? s.key === 'plan' : project?.[2] === s.key
                  return locked ? (
                    <span key={s.key} className={cx(styles.page, styles.locked)} data-label={s.label} title={creating ? 'Create the project first' : (tab?.hint ?? undefined)} aria-disabled="true">
                      {s.label}
                      <Locked size={16} aria-hidden />
                    </span>
                  ) : (
                    <a key={s.key} href={to} data-label={s.label} aria-current={active ? 'page' : undefined} className={styles.page} onClick={go(to)}>
                      {s.label}
                    </a>
                  )
                })}
              </div>
            )}
          </div>
        </nav>
      )}
      <div className={styles.page_} data-rail>
        {children}
      </div>
    </div>
  )
}

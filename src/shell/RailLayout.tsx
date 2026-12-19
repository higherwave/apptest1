import { ChevronLeft, Help, Locked, Settings as SettingsIcon } from '@carbon/icons-react'
import { Button } from '@carbon/react'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAreaProposals, useMe, useProject, useProjectStage, usePulseTopic } from '../api/hooks'
import type { StepKey } from '../api/client'
import { AccessBar } from '../auth/AccessBar'
import { DESIGN_SYSTEM_TABS, LOG_TABS, PATTERN_TABS } from '../pages/timbre/DesignSystemHeader'
import { useTour } from '../tour/tourContext'
import { appFor } from './apps'
import { LockTag } from './LockTag'
import { ADMIN_GROUPS, STEPS } from './nav'
import { NotificationBell } from './NotificationBell'
import { RAIL_APPS, railAppFor } from './railNav'
import { StatusTag } from './StatusTag'
import styles from './RailLayout.module.scss'

// Below this width the panel is not beside the page but over it (tablet portrait): hidden until the open app's button in the rail is tapped again.
const NARROW = '(max-width: 63.9375rem)'
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(NARROW).matches)
  useEffect(() => {
    if (!window.matchMedia) return
    const q = window.matchMedia(NARROW)
    const on = () => setNarrow(q.matches)
    on()
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  return narrow
}

type Tab = { key: string; label: string; to: string; match: (p: string) => boolean }
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

// The rail experiment's frame: a dark rail of apps, a white panel of the open app's pages, and the page beside them. The panel has two levels, as on a phone: the app's
// pages, and inside one of them (a topic, a project) its own list with a way back. Platform Insights has no panel; the rest of the platform starts from it.
export function RailLayout({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const me = useMe()
  const tour = useTour()
  const [drawer, setDrawer] = useState(false)
  const narrow = useNarrow()
  const panelRef = useRef<HTMLElement>(null)

  const app = railAppFor(pathname)
  const settings = pathname.startsWith('/settings')
  const hasPanel = settings || (!!app && app.pages.length > 0)
  const open = narrow && drawer

  const project = pathname.match(/^\/projects\/([^/]+)\/([^/]+)/)
  const projectId = project && project[1] !== 'new' ? project[1] : null
  const creating = pathname === '/projects/new'
  const topicId = pathname.match(/^\/pulse\/topics\/([^/]+)/)?.[1] ?? null
  const inProject = app?.key === 'pulse' && (!!projectId || creating)
  const inTopic = app?.key === 'pulse' && !!topicId

  // Harmonic's pages that have sections: the sections that were tabs under the title are the panel's second level.
  const owner = me.data?.role === 'owner'
  const groups: { label: string; tabs: Tab[] }[] = [
    { label: 'Design system', tabs: [...DESIGN_SYSTEM_TABS] },
    { label: 'Patterns and prototypes', tabs: PATTERN_TABS.filter((t) => t.key !== 'work' || !!me.data?.currentWork) },
    { label: 'Logs and monitors', tabs: LOG_TABS.filter((t) => t.key !== 'log' || (owner && !!me.data?.currentWork)) },
  ]
  const group = app?.key === 'timbre' ? (groups.find((g) => g.tabs.some((t) => t.match(pathname))) ?? null) : null

  // Settings: the groups of views that were a row under its title are the panel's pages; a group with more than one view opens as the second level.
  const proposals = useAreaProposals(settings && !!me.data)
  const section = pathname.match(/^\/settings\/([^/]+)/)?.[1]
  const asked = new URLSearchParams(search).get('tab')
  const settingsGroups = ADMIN_GROUPS.filter((g) => (!g.ownerOnly || owner) && (!g.needsPulse || !!me.data?.features.pulse)).map((g) => ({
    label: g.label,
    items: g.items.map((i) => {
      const same = g.items.filter((x) => x.section === i.section)
      const openTab = same.some((x) => x.tab === asked) ? asked : same[0].tab
      const count = i.key === 'matches' && (proposals.data?.length ?? 0) > 0 ? ` · ${proposals.data!.length}` : ''
      return { key: i.key, label: `${i.label}${count}`, to: `/settings/${i.section}${i.tab ? `?tab=${i.tab}` : ''}`, match: (_path?: string) => section === i.section && (!i.tab || i.tab === openTab) }
    }),
  }))
  const settingsGroup = settings ? (settingsGroups.find((g) => g.items.some((i) => i.match(pathname))) ?? null) : null
  const settingsDeep = settingsGroup && settingsGroup.items.length > 1 ? settingsGroup : null
  const deeper = inProject || inTopic || !!group || !!settingsDeep

  const projectDetail = useProject(projectId ?? undefined)
  const stage = useProjectStage(projectId ?? undefined)
  const topic = usePulseTopic(topicId ?? undefined)

  // Pulse and Harmonic are switched on for a workspace: the server says whether this person may use them. Pulse always stays, since Projects are its pages too.
  const pages = (app?.pages ?? []).filter((p) => !(app?.key === 'pulse' && p.label === 'Topics' && !me.data?.features.pulse))
  const rail = RAIL_APPS.filter((a) => (a.key === 'timbre' ? !!me.data?.timbre : true))

  // On a narrow window the overlay closes on Escape, and goes with the page it was opened over.
  useEffect(() => setDrawer(false), [pathname])
  useEffect(() => {
    if (!open) return
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false)
    document.addEventListener('keydown', escape)
    panelRef.current?.querySelector<HTMLElement>('a[href]:not([inert] *)')?.focus()
    return () => document.removeEventListener('keydown', escape)
  }, [open])

  // The spend and problem bars start where the page does, so they never run over the rail or the panel.
  const panelBeside = hasPanel && !narrow
  useEffect(() => {
    document.documentElement.style.setProperty('--at-banner-start', panelBeside ? '21.5rem' : '5.5rem')
    return () => {
      document.documentElement.style.removeProperty('--at-banner-start')
    }
  }, [panelBeside])

  const go = (to: string) => (event: MouseEvent) => {
    event.preventDefault()
    setDrawer(false)
    navigate(to)
  }
  // The open app's button: on a wide window it goes to the app's first page; on a narrow one it shows and hides the panel, which is over the page there.
  const onApp = (a: (typeof RAIL_APPS)[number]) => (event: MouseEvent) => {
    if (narrow && a.key === app?.key && hasPanel) {
      event.preventDefault()
      setDrawer((o) => !o)
    } else go(a.to)(event)
  }

  const back = settingsDeep ? { label: 'Settings', to: '/settings/categories' } : inTopic ? { label: 'Topics', to: '/pulse' } : inProject ? { label: 'Projects', to: '/projects' } : { label: 'Harmonic', to: '/timbre' }
  const deepTitle = settingsDeep ? settingsDeep.label : inTopic ? (topic.data?.title ?? '') : inProject ? (creating ? 'New project' : (projectDetail.data?.name ?? '')) : (group?.label ?? '')

  return (
    <div className={styles.layout}>
      <nav className={styles.rail} aria-label="Apps" data-testid="rail">
        {rail.map((a) => (
          <a
            key={a.key}
            href={a.to}
            data-label={a.name}
            aria-current={a.key === app?.key ? 'true' : undefined}
            aria-expanded={narrow && a.key === app?.key && hasPanel ? open : undefined}
            aria-controls={narrow && a.key === app?.key && hasPanel ? 'rail-panel' : undefined}
            className={cx(styles.app, a.key === app?.key && styles.appOn)}
            onClick={onApp(a)}
          >
            <img src={a.mark} alt="" width={28} height={28} />
            <span>{a.name}</span>
          </a>
        ))}
        <div className={styles.util}>
          {appFor(pathname).hasTour && (
            <Button kind="ghost" size="md" className={styles.help} renderIcon={Help} iconDescription="Take a tour" hasIconOnly data-testid="take-a-tour" onClick={tour.openWelcome} />
          )}
          {owner && (
            <Button kind="ghost" size="md" className={cx(styles.help, settings && styles.gearOn)} renderIcon={SettingsIcon} iconDescription="Settings" hasIconOnly aria-current={settings ? 'page' : undefined} aria-expanded={narrow && settings ? open : undefined} aria-controls={narrow && settings ? 'rail-panel' : undefined} data-testid="rail-settings" onClick={(e) => (narrow && settings ? setDrawer((o) => !o) : go('/settings/categories')(e))} />
          )}
          <NotificationBell />
          <AccessBar />
        </div>
      </nav>

      {open && <Button kind="ghost" className={styles.scrim} aria-label="Close the menu" data-testid="rail-scrim" onClick={() => setDrawer(false)} tabIndex={-1} />}
      {hasPanel && (
        <nav id="rail-panel" ref={panelRef} className={cx(styles.panel, open && styles.panelOpen)} aria-label="Pages" data-testid="rail-panel" inert={narrow && !open}>
          <div className={cx(styles.view, deeper && styles.viewOff)} inert={deeper}>
            <div className={styles.head}>
              {app ? <img src={app.mark} alt="" width={24} height={24} className={styles.headMark} /> : <SettingsIcon size={24} aria-hidden />}
              <span>{app ? app.name : 'Settings'}</span>
            </div>
            <p className={styles.about}>{app ? app.description : 'Categories, usage, notifications and who can do what in your workspace.'}</p>
            <div className={styles.pages}>
              {settings && settingsGroups.map((g) => (
                <a key={g.label} href={g.items[0].to} data-label={g.label} aria-current={g === settingsGroup ? 'page' : undefined} className={styles.page} onClick={go(g.items[0].to)}>
                  {g.label}
                </a>
              ))}
              {pages.map((p) => (
                <a key={p.to} href={p.to} data-label={p.label} aria-current={p.match(pathname) ? 'page' : undefined} className={styles.page} onClick={go(p.to)}>
                  {p.label}
                </a>
              ))}
            </div>
          </div>
          <div className={cx(styles.view, styles.viewIn, !deeper && styles.viewOffRight)} inert={!deeper}>
            <a href={back.to} className={styles.back} data-label={back.label} aria-label={`Back to ${back.label.toLowerCase()}`} onClick={go(back.to)}>
              <ChevronLeft size={20} aria-hidden />
              <span>{back.label}</span>
            </a>
            <p className={styles.deepName}>{deepTitle}</p>
            {inProject && projectDetail.data && !creating && (
              <div className={styles.tags}>
                <StatusTag status={projectDetail.data.status} />
                {projectId && <LockTag projectId={projectId} />}
              </div>
            )}
            {inTopic && <p className={styles.about}>The customer words behind this topic, who raised it, and why it ranks where it does.</p>}
            {settingsDeep && (
              <div className={styles.pages}>
                {settingsDeep.items.map((i) => (
                  <a key={i.key} href={i.to} data-label={i.label} aria-current={i.match(pathname) ? 'page' : undefined} className={styles.page} onClick={go(i.to)}>
                    {i.label}
                  </a>
                ))}
              </div>
            )}
            {group && (
              <div className={styles.pages}>
                {group.tabs.map((t) => (
                  <a key={t.key} href={t.to} data-label={t.label} aria-current={t.match(pathname) ? 'page' : undefined} className={styles.page} onClick={go(t.to)}>
                    {t.label}
                  </a>
                ))}
              </div>
            )}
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

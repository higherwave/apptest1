import { useLocation, useNavigate } from 'react-router-dom'
import { useMe } from '../../api/hooks'
import { PageHero } from '../../shell/PageHero'
import { useRailMode } from '../../shell/railMode'

// Harmonic's header has Home (2026-12-11), Design system, Patterns and prototypes (2026-12-12), and Logs and monitors (2026-12-17). Each of the last three has its
// sections as tabs along the bottom of one shared title region.
export const DESIGN_SYSTEM_TABS = [
  { key: 'latest', label: 'Latest version', to: '/timbre/system', match: (p: string) => p.startsWith('/timbre/system') },
  { key: 'rules', label: 'Rules', to: '/timbre/rules', match: (p: string) => p.startsWith('/timbre/rules') },
  { key: 'checks', label: 'Checks', to: '/timbre/checks', match: (p: string) => p.startsWith('/timbre/checks') },
  { key: 'source', label: 'Source', to: '/timbre/sources', match: (p: string) => p.startsWith('/timbre/sources') || p.startsWith('/timbre/import') },
] as const

export const PATTERN_TABS = [
  { key: 'patterns', label: 'Page-level patterns', to: '/timbre/patterns', match: (p: string) => p.startsWith('/timbre/patterns') },
  { key: 'prototypes', label: 'Prototypes', to: '/timbre/gallery', match: (p: string) => p.startsWith('/timbre/gallery') },
  // Designs in progress (Current work, 2026-12-15): shown only where the deployment has Current work.
  { key: 'work', label: 'Current work', to: '/timbre/work', match: (p: string) => p.startsWith('/timbre/work') },
] as const

export function PatternsHeader() {
  const rail = useRailMode() // rail experiment: the sections are the panel's second level, so no tab strip
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const work = !!useMe().data?.currentWork
  return (
    <PageHero
      title="Patterns and prototypes"
      description="The page-level patterns your products are built from, and the prototypes that put them to use. Open one to see what it shows and how it is used."
      variant="wave"
     
      tabsLabel="Patterns and prototypes sections"
      tabs={rail ? undefined : PATTERN_TABS.filter((t) => t.key !== 'work' || work).map((t) => ({ label: t.label, to: t.to, active: t.match(pathname), testId: `timbre-tab-${t.key}` }))}
      onTab={(to) => navigate(to)}
    />
  )
}

export const LOG_TABS = [
  { key: 'monitor', label: 'Monitor production pages', to: '/timbre/monitoring', match: (p: string) => p.startsWith('/timbre/monitoring') },
  { key: 'gaps', label: 'Gaps', to: '/timbre/gaps', match: (p: string) => p.startsWith('/timbre/gaps') },
  { key: 'versions', label: 'Design system versions', to: '/timbre/versions', match: (p: string) => p.startsWith('/timbre/versions') },
  // Owners only, and only where the deployment has Current work.
  { key: 'log', label: 'Current work log', to: '/timbre/work/log', match: (p: string) => p.startsWith('/timbre/work/log') },
] as const

export function LogsHeader() {
  const rail = useRailMode() // rail experiment: the sections are the panel's second level, so no tab strip
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const me = useMe().data
  const log = me?.timbre === 'owner' && !!me.currentWork
  return (
    <PageHero
      title="Logs and monitors"
      description="Your live pages checked against the released design system, and the record of what has been released and done."
      variant="wave"
     
      tabsLabel="Logs and monitors sections"
      tabs={rail ? undefined : LOG_TABS.filter((t) => t.key !== 'log' || log).map((t) => ({ label: t.label, to: t.to, active: t.match(pathname), testId: `timbre-tab-${t.key}` }))}
      onTab={(to) => navigate(to)}
    />
  )
}

export function DesignSystemHeader() {
  const rail = useRailMode() // rail experiment: the sections are the panel's second level, so no tab strip
  const { pathname } = useLocation()
  const navigate = useNavigate()
  return (
    <PageHero
      title="Design system"
      description="The core design system, made your own. Change what is safe to change, see it live, and ask for a version to be released when it is ready. A release never changes a page that is already in use."
      variant="wave"
     
      tabsLabel="Design system sections"
      tabs={rail ? undefined : DESIGN_SYSTEM_TABS.map((t) => ({ label: t.label, to: t.to, active: t.match(pathname), testId: `timbre-tab-${t.key}` }))}
      onTab={(to) => navigate(to)}
    />
  )
}

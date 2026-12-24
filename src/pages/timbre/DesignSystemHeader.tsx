import { useLocation, useNavigate } from 'react-router-dom'
import { useMe } from '../../api/hooks'
import { PageHero } from '../../shell/PageHero'
import { useRailMode } from '../../shell/railMode'
import { ReleaseBanner } from './ReleaseBanner'

// Harmonic's menu (2026-12-24): Current work (the home page), Design system, Prototype gallery, and Logs and monitors. Design system and Logs and monitors have
// their sections as tabs along the bottom of one shared title region. Page-level patterns became a Design system tab, and Prototypes the Prototype gallery item
// (both keep their old addresses). Every title region is followed by the release banner, which shows only when the design system needs something from this person.
export const DESIGN_SYSTEM_TABS = [
  { key: 'latest', label: 'Latest version', to: '/timbre/system', match: (p: string) => p.startsWith('/timbre/system') },
  { key: 'patterns', label: 'Page-level patterns', to: '/timbre/patterns', match: (p: string) => p.startsWith('/timbre/patterns') },
  { key: 'rules', label: 'Rules', to: '/timbre/rules', match: (p: string) => p.startsWith('/timbre/rules') },
  { key: 'checks', label: 'Checks', to: '/timbre/checks', match: (p: string) => p.startsWith('/timbre/checks') },
] as const

// Harmonic's first page: the app's name as the title, and what the page is as its subtitle.
export function HarmonicHeader() {
  return (
    <>
      <PageHero
        title="Harmonic"
        subtitle="Current work"
        description="Designs in progress, checked against your design system, from the first exploration to the version the team settles on."
        variant="wave"
      />
      <ReleaseBanner />
    </>
  )
}

export function GalleryHeader() {
  return (
    <>
      <PageHero
        title="Prototype gallery"
        description="The prototypes that put your page-level patterns to use. Open one to see what it shows and how it is used."
        variant="wave"
      />
      <ReleaseBanner />
    </>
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
    <>
    <PageHero
      title="Logs and monitors"
      description="Your live pages checked against the released design system, and the record of what has been released and done."
      variant="wave"
     
      tabsLabel="Logs and monitors sections"
      tabs={rail ? undefined : LOG_TABS.filter((t) => t.key !== 'log' || log).map((t) => ({ label: t.label, to: t.to, active: t.match(pathname), testId: `timbre-tab-${t.key}` }))}
      onTab={(to) => navigate(to)}
    />
    <ReleaseBanner />
    </>
  )
}

export function DesignSystemHeader() {
  const rail = useRailMode() // rail experiment: the sections are the panel's second level, so no tab strip
  const { pathname } = useLocation()
  const navigate = useNavigate()
  return (
    <>
    <PageHero
      title="Design system"
      description="The core design system, made your own. Change what is safe to change, see it live, and ask for a version to be released when it is ready. A release never changes a page that is already in use."
      variant="wave"
     
      tabsLabel="Design system sections"
      tabs={rail ? undefined : DESIGN_SYSTEM_TABS.map((t) => ({ label: t.label, to: t.to, active: t.match(pathname), testId: `timbre-tab-${t.key}` }))}
      onTab={(to) => navigate(to)}
    />
    <ReleaseBanner />
    </>
  )
}

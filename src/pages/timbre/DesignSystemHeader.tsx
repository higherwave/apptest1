import { useLocation, useNavigate } from 'react-router-dom'
import { PageHero } from '../../shell/PageHero'

// Harmonic's header has Home (2026-12-11), Design system and Prototype gallery (2026-12-10, so it has room to grow); everything about the design system itself is a tab of
// Design system, along the bottom of one shared title region.
export const DESIGN_SYSTEM_TABS = [
  { key: 'latest', label: 'Latest version', to: '/timbre/system', match: (p: string) => p.startsWith('/timbre/system') },
  { key: 'patterns', label: 'Page-level patterns', to: '/timbre/patterns', match: (p: string) => p.startsWith('/timbre/patterns') },
  { key: 'rules', label: 'Rules', to: '/timbre/rules', match: (p: string) => p.startsWith('/timbre/rules') },
  { key: 'checks', label: 'Checks', to: '/timbre/checks', match: (p: string) => p.startsWith('/timbre/checks') },
  { key: 'source', label: 'Source', to: '/timbre/sources', match: (p: string) => p.startsWith('/timbre/sources') || p.startsWith('/timbre/import') },
  { key: 'versions', label: 'Version history', to: '/timbre/versions', match: (p: string) => p.startsWith('/timbre/versions') },
] as const

export function DesignSystemHeader() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  return (
    <PageHero
      title="Design system"
      description="The core design system, made your own. Change what is safe to change, see it live, and ask for a version to be released when it is ready. A release never changes a page that is already in use."
      variant="wave"
      graphic="harmonic"
      tabsLabel="Design system sections"
      tabs={DESIGN_SYSTEM_TABS.map((t) => ({ label: t.label, to: t.to, active: t.match(pathname), testId: `timbre-tab-${t.key}` }))}
      onTab={(to) => navigate(to)}
    />
  )
}

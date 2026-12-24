// The suite's apps and where each one's navigation goes. One config drives the header, the app switcher and the narrow-screen menu.
// Platform Insights is Signal Flow's home (the page people land on after signing in, and on switching to Signal Flow from another app): it is the first item of Signal Flow, not a card of its own in the switcher.
// Names are what people read; the addresses (/pulse, /measure, /timbre) and the names in the code stay as they were, so links and bookmarks keep working.
import brand from '../../brand/brand.json'

export type AppKey = 'signal-flow' | 'pulse' | 'resonance' | 'timbre'
export type NavItem = { to: string; label: string; match: (path: string) => boolean; /** Shown only where the deployment has this: Harmonic's Current work needs a store for the designs. */ needs?: 'currentWork' }

export type AppDef = {
  key: AppKey
  name: string
  /** What the app is for, in a few words (under its name in the app switcher). */
  tagline: string
  /** What a person does there, in two sentences at most. */
  description: string
  /** The full-colour icon, for the app switcher. */
  icon: string
  /** The icon's strokes with a white centre, for the dark header. */
  mark: string
  items: NavItem[]
  /** Whether the app has a guided tour. The header's Take a tour button, and the welcome screen a read-only visitor sees first, are only for an app that does. */
  hasTour: boolean
  owns: (path: string) => boolean
}

const startsWith = (prefix: string) => (path: string) => path === prefix || path.startsWith(prefix + '/')

const inLogs = (p: string) => ['/timbre/monitoring', '/timbre/gaps', '/timbre/versions', '/timbre/work/log'].some((start) => startsWith(start)(p))

export const APPS: Record<AppKey, AppDef> = {
  pulse: {
    key: 'pulse',
    name: 'Pulse',
    tagline: 'What customers are telling you',
    description: 'Gathers what customers say in Slack, sales notes, support tickets and calls, and groups it into topics ranked by how much each one counts. Start a research project from the ones worth a closer look.',
    icon: '/app-icons/pulse.svg',
    mark: '/app-icons/pulse-mark.svg',
    items: [{ to: '/pulse', label: 'Topics', match: startsWith('/pulse') }],
    hasTour: true,
    owns: startsWith('/pulse'),
  },
  // Signal Flow owns every address the others do not (its own pages, Settings, approvals).
  'signal-flow': {
    key: 'signal-flow',
    name: brand.appName,
    tagline: 'From research to release',
    description: 'Turns research sessions into themes, then requirements, stories and a signed-off launch. Platform Insights, its home page, shows what every project has learned so far.',
    icon: '/app-icons/signal-flow.svg',
    mark: '/app-icons/signal-flow-mark.svg',
    items: [
      { to: '/insights/themes', label: 'Platform Insights', match: startsWith('/insights') },
      { to: '/projects', label: 'Projects', match: (p) => startsWith('/projects')(p) || startsWith('/requirements')(p) || startsWith('/launches')(p) },
    ],
    hasTour: true,
    owns: (p) => !(['pulse', 'resonance', 'timbre'] as const).some((k) => APPS[k].owns(p)),
  },
  resonance: {
    key: 'resonance',
    name: 'Resonance',
    tagline: 'Whether it worked',
    description: 'Shows what happened after each launch: how each measure turned out and what customers say now, with case studies for what worked, and the personas and journeys that say who the customers are and where they are. The next study starts from there.',
    icon: '/app-icons/resonance.svg',
    mark: '/app-icons/resonance-mark.svg',
    items: [
      { to: '/measure', label: 'Results', match: (p) => startsWith('/measure')(p) && !['/measure/case-studies', '/measure/personas', '/measure/journeys'].some((s) => startsWith(s)(p)) },
      { to: '/measure/case-studies', label: 'Case studies', match: startsWith('/measure/case-studies') },
      { to: '/measure/personas', label: 'Personas', match: startsWith('/measure/personas') },
      { to: '/measure/journeys', label: 'Journeys', match: startsWith('/measure/journeys') },
    ],
    hasTour: true,
    owns: startsWith('/measure'),
  },
  timbre: {
    key: 'timbre',
    name: 'Harmonic',
    tagline: 'Your design system, in use',
    description: 'Keeps your design system as released versions your products can follow. Checks prototypes against its rules and collects them in one gallery.',
    icon: '/app-icons/harmonic.svg',
    mark: '/app-icons/harmonic-mark.svg',
    items: [
      // Four items (2026-12-24): Current work is the home page; Design system and Logs and monitors have tabs of their own (DESIGN_SYSTEM_TABS and LOG_TABS in
      // pages/timbre/DesignSystemHeader.tsx); Prototype gallery is one page. Page-level patterns are a Design system tab. The released versions and the Current
      // work log keep their old addresses but belong to Logs and monitors.
      { to: '/timbre', label: 'Current work', needs: 'currentWork', match: (p) => p === '/timbre' || p === '/timbre/' || (startsWith('/timbre/work')(p) && !inLogs(p)) },
      { to: '/timbre/system', label: 'Design system', match: (p) => startsWith('/timbre')(p) && p !== '/timbre' && p !== '/timbre/' && !startsWith('/timbre/gallery')(p) && !startsWith('/timbre/work')(p) && !inLogs(p) },
      { to: '/timbre/gallery', label: 'Prototype gallery', match: startsWith('/timbre/gallery') },
      { to: '/timbre/monitoring', label: 'Logs and monitors', match: inLogs },
    ],
    hasTour: true,
    owns: startsWith('/timbre'),
  },
}

/** The apps in the order they are used: hear it, study it, see whether it worked, with the design system they share last. */
export const APP_ORDER: AppKey[] = ['pulse', 'signal-flow', 'resonance', 'timbre']

export const appFor = (path: string): AppDef => APPS[APP_ORDER.find((k) => APPS[k].owns(path)) ?? 'signal-flow']

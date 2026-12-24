// What the rail shows (rail experiment). Pulse is the one app for what was Pulse and Signal Flow: Topics and Projects are its pages, and a project or a topic opens a
// second level inside the panel. Platform Insights is the platform's home and has no panel. The other apps keep the pages they have in the header.
import { APPS } from './apps'

export type RailPage = { label: string; to: string; match: (path: string) => boolean; needs?: 'currentWork' }
export type RailApp = {
  key: 'insights' | 'pulse' | 'resonance' | 'timbre'
  name: string
  /** Where the rail button goes. */
  to: string
  description: string
  /** The icon in the rail: an app's own mark. */
  mark: string
  pages: RailPage[]
  /** Whether the app's address space holds this path. */
  owns: (path: string) => boolean
}

const startsWith = (prefix: string) => (path: string) => path === prefix || path.startsWith(prefix + '/')

// Places that belong to no app: the account's pages. The rail shows no app as open there and the panel is empty.
export const OUTSIDE = ['/settings', '/my-notifications', '/deleted', '/notifications', '/setup', '/approvals'].map(startsWith)
export const outsideApps = (path: string) => OUTSIDE.some((f) => f(path))

export const RAIL_APPS: RailApp[] = [
  {
    key: 'insights',
    name: 'Platform Insights',
    to: '/insights/themes',
    description: 'What the team has learned across research projects.',
    mark: '/app-icons/signal-flow-mark.svg', // the Signal Flow bars (2026-12-19), for the platform's home
    pages: [],
    owns: startsWith('/insights'),
  },
  {
    key: 'pulse',
    name: 'Pulse',
    to: '/pulse',
    description: 'What customers keep raising, grouped into topics and ranked by how much each counts, and the research projects that take the best ones on.',
    mark: APPS.pulse.mark,
    pages: [
      { label: 'Topics', to: '/pulse', match: startsWith('/pulse') },
      { label: 'Projects', to: '/projects', match: (p) => startsWith('/projects')(p) || startsWith('/requirements')(p) || startsWith('/launches')(p) },
    ],
    // Everything that is not another app's: the old Signal Flow's addresses are Pulse's too.
    owns: (p) => !outsideApps(p) && !startsWith('/insights')(p) && !startsWith('/measure')(p) && !startsWith('/timbre')(p),
  },
  {
    key: 'resonance',
    name: 'Resonance',
    to: '/measure',
    description: 'What worked after each launch, with case studies, and who the customers are and where they are.',
    mark: APPS.resonance.mark,
    pages: APPS.resonance.items,
    owns: startsWith('/measure'),
  },
  {
    key: 'timbre',
    name: 'Harmonic',
    to: '/timbre',
    description: 'Your design system as released versions, with the prototypes and live pages checked against it.',
    mark: APPS.timbre.mark,
    pages: APPS.timbre.items,
    owns: startsWith('/timbre'),
  },
]

export const railAppFor = (path: string): RailApp | null => (outsideApps(path) ? null : (RAIL_APPS.find((a) => a.key !== 'pulse' && a.owns(path)) ?? RAIL_APPS.find((a) => a.key === 'pulse' && a.owns(path)) ?? null))

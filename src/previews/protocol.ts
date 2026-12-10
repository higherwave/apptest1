// How Harmonic talks to a slot preview. The preview is a page of its own (preview/<system>.html), a real bundle of one design system's
// components, in a frame sandboxed without same-origin: it cannot read the app's cookies, storage or API, and the app cannot reach into it.
// They speak by postMessage only, in these shapes:
//   frame -> app   { harmonic: 1, type: 'ready' }             once, when it can draw
//   app -> frame   { harmonic: 1, type: 'render', ... }       what to draw: a slot, a state, its props (sample data), and token values
//   frame -> app   { harmonic: 1, type: 'height', h }         how tall the drawing is, so the frame fits it and nothing scrolls inside
// The frame's origin is opaque, so the app must post to '*'; what it sends is sample data and design-token values, never anything private.
import { SLOT_STATES, STARTER_SLOTS, type PatternNode, type PropValue, type SlotState } from '@higherwave/design-rules'

export const SYSTEMS = ['carbon', 'shadcn'] as const
export type SystemId = (typeof SYSTEMS)[number]

export type RenderMessage = {
  harmonic: 1
  type: 'render'
  slot: string
  state: SlotState
  props: Record<string, PropValue>
  children?: PatternNode[]
  /** Core token values (primary, radius...), for a system that reads the core names. */
  values?: Record<string, string>
}
export type FrameMessage = { harmonic: 1; type: 'ready' } | { harmonic: 1; type: 'height'; h: number }

const SLOT_IDS = new Set(STARTER_SLOTS.map((s) => s.id))
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** A render message as the frame receives it, or null when it is anything else (another sender, a wrong shape, an unknown slot). */
export function readRender(data: unknown): RenderMessage | null {
  if (!isObject(data) || data.harmonic !== 1 || data.type !== 'render') return null
  if (typeof data.slot !== 'string' || !SLOT_IDS.has(data.slot)) return null
  if (typeof data.state !== 'string' || !(SLOT_STATES as readonly string[]).includes(data.state)) return null
  if (!isObject(data.props)) return null
  if (data.children !== undefined && !Array.isArray(data.children)) return null
  const values: Record<string, string> = {}
  if (isObject(data.values)) for (const [k, v] of Object.entries(data.values)) if (/^[a-z-]{1,40}$/.test(k) && typeof v === 'string' && /^[A-Za-z0-9 #%,'"().-]{1,160}$/.test(v)) values[k] = v
  return { harmonic: 1, type: 'render', slot: data.slot, state: data.state as SlotState, props: data.props as Record<string, PropValue>, children: data.children as PatternNode[] | undefined, values }
}

/** A message from a frame, or null. */
export function readFrame(data: unknown): FrameMessage | null {
  if (!isObject(data) || data.harmonic !== 1) return null
  if (data.type === 'ready') return { harmonic: 1, type: 'ready' }
  if (data.type === 'height' && typeof data.h === 'number' && Number.isFinite(data.h) && data.h > 0) return { harmonic: 1, type: 'height', h: Math.min(data.h, 4000) }
  return null
}

/** In the frame: listen for render messages from the page that holds it, say it is ready, and keep reporting its height. Called once, at
 *  module level; a component reads the latest message with useSyncExternalStore(frame.subscribe, frame.current). */
export function serveFrame() {
  let latest: RenderMessage | null = null
  const listeners = new Set<() => void>()
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return
    const m = readRender(e.data)
    if (!m) return
    latest = m
    listeners.forEach((l) => l())
  })
  // The height is the drawing's own (where its root element ends), not the document's: a document is never shorter than its frame, so it
  // could only ever grow.
  let watched: Element | null = null
  const sizes = new ResizeObserver(() => {
    if (watched) window.parent.postMessage({ harmonic: 1, type: 'height', h: Math.ceil(watched.getBoundingClientRect().bottom + window.scrollY) } satisfies FrameMessage, '*')
  })
  window.parent.postMessage({ harmonic: 1, type: 'ready' } satisfies FrameMessage, '*')
  return {
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } },
    current: () => latest,
    /** A ref for the drawing's root element: its height is reported whenever it changes. */
    measure: (el: Element | null) => {
      if (watched) sizes.unobserve(watched)
      watched = el
      if (el) sizes.observe(el)
    },
  }
}

// Props are sample data checked against the slot contract before they are sent, so a renderer reads them with these small helpers.
type Row = Record<string, PropValue>
export const text = (v: PropValue | undefined, fallback = ''): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback)
export const num = (v: PropValue | undefined, fallback = 0): number => (typeof v === 'number' ? v : fallback)
export const list = (v: PropValue | undefined): Row[] => (Array.isArray(v) ? v.filter(isObject) as Row[] : [])
export const flag = (v: PropValue | undefined): boolean => v === true

/** The words a state is shown with where the slot's props say nothing about it (the same in every system). */
export const STATE_TEXT = {
  error: 'Could not load the accounts. Try again in a moment.',
  loading: 'Loading the accounts',
  saving: 'Saving…',
  empty: { title: 'No accounts match', message: 'Clear a filter or two to see more.' },
} as const

// The slots and how each design system fills them, as Harmonic shows them: the starter slots from the rules package, and each system's
// mappings from its pinned pack (vendor/design-rules, kept by rules:sync): Carbon from the company pack, shadcn from the starter's pack.
import { STARTER_SLOTS, type Slot, type SlotMapping } from '@higherwave/design-rules'
import type { SystemId } from '../../previews/protocol'

const carbon = import.meta.glob<SlotMapping>('../../../vendor/design-rules/pack/mappings/*.json', { eager: true, import: 'default' })
const shadcn = import.meta.glob<SlotMapping>('../../../vendor/design-rules/starters/shadcn/pack/mappings/*.json', { eager: true, import: 'default' })
const bySlot = (files: Record<string, SlotMapping>) => new Map(Object.values(files).map((m) => [m.slot, m]))

export const MAPPINGS: Record<SystemId, Map<string, SlotMapping>> = { carbon: bySlot(carbon), shadcn: bySlot(shadcn) }

export const SYSTEM_LABEL: Record<SystemId, string> = { carbon: 'Harmonic', shadcn: 'Tailwind + shadcn/ui' }
export const SYSTEM_NOTE: Record<SystemId, string> = {
  carbon: 'Harmonic, built on IBM’s Carbon, as Signal Flow uses it, drawn in its own theme: a system a team brings keeps its own values.',
  shadcn: 'The starter for teams without a design system. Its tokens are the core names, so the draft’s values, saved or not, are drawn here.',
}

/** The Slots menu's categories and their order. A slot the rules package adds that is not listed here shows under Other, so none goes missing. */
export const SLOT_CATEGORIES: { label: string; ids: string[] }[] = [
  { label: 'Layout', ids: ['page-title-region', 'detail-panel', 'edit-bar'] },
  { label: 'Navigation', ids: ['side-nav'] },
  { label: 'State and status', ids: ['empty-state', 'loading-skeleton', 'confirm-dialog', 'page-banner', 'inline-notice'] },
  { label: 'Cards', ids: ['choice-cards', 'step-card', 'status-card-grid', 'collapsible-card'] },
  { label: 'Forms', ids: ['form-section', 'form-dialog', 'setup-wizard'] },
  { label: 'Data', ids: ['data-table', 'expandable-table', 'bulk-action-table', 'filter-bar', 'filter-rail'] },
]
const CATEGORY_ORDER = SLOT_CATEGORIES.flatMap((c) => c.ids)
const place = (id: string) => { const i = CATEGORY_ORDER.indexOf(id); return i < 0 ? CATEGORY_ORDER.length : i }
/** The category a slot is listed under. */
export const categoryOf = (id: string) => SLOT_CATEGORIES.find((c) => c.ids.includes(id))?.label ?? (STARTER_SLOTS.find((s) => s.id === id)?.section === 'data-visualization' ? 'Data visualization' : 'Other')

/** Slots in the menu's order. */
export const SLOTS: Slot[] = [...STARTER_SLOTS].sort((a, b) => place(a.id) - place(b.id))

export const slotName = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ')
/** Text from the rules packs as a reader sees it: what the code and the packs call a slot, Harmonic calls a component. */
export const shownText = (text: string) => text.replace(/\b([Ss])lot(s?)\b/g, (_, s: string, plural: string) => `${s === 'S' ? 'C' : 'c'}omponent${plural}`)
export const STATE_LABEL: Record<string, string> = {
  default: 'Default', empty: 'Empty', loading: 'Loading', error: 'Error', many: 'Many rows', selected: 'Selected', expanded: 'Expanded', disabled: 'Disabled',
  open: 'Open', closed: 'Closed', dirty: 'Unsaved changes', saving: 'Saving', done: 'Done',
}

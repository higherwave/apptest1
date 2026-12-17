// The slots and how each design system fills them, as Harmonic shows them: the starter slots from the rules package, and each system's
// mappings from its pinned pack (vendor/design-rules, kept by rules:sync): Carbon from the company pack, shadcn from the starter's pack.
import { SLOT_GROUPS, STARTER_SLOTS, type Slot, type SlotMapping } from '@higherwave/design-rules'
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

/** Slots in the order people meet them: by the job's group, then as listed. */
export const SLOTS: Slot[] = [...STARTER_SLOTS].sort((a, b) => SLOT_GROUPS.indexOf(a.group) - SLOT_GROUPS.indexOf(b.group))

export const slotName = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ')
export const GROUP_LABEL: Record<string, string> = {
  orient: 'Orient', 'find-and-compare': 'Find and compare', understand: 'Understand', 'decide-and-approve': 'Decide and approve',
  'create-and-edit': 'Create and edit', 'collaborate-and-administer': 'Collaborate and administer', states: 'States',
}
export const STATE_LABEL: Record<string, string> = {
  default: 'Default', empty: 'Empty', loading: 'Loading', error: 'Error', many: 'Many rows', selected: 'Selected', expanded: 'Expanded', disabled: 'Disabled',
  open: 'Open', closed: 'Closed', dirty: 'Unsaved changes', saving: 'Saving', done: 'Done',
}

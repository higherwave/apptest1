// The shadcn slot preview: the starter's own components and stylesheet, drawn in a sandboxed frame from what Harmonic sends (protocol.ts).
// The starter's tokens are the core tokens by name (primary, radius...), so the team's draft values are applied over them as they are typed.
import './shadcn.css'
import { StrictMode, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { PatternNode, SlotState } from '@higherwave/design-rules'
import { serveFrame } from '../protocol'
import { BulkActionTable, ChoiceCards, ConfirmDialog, DataTableSlot, DetailPanel, EditBar, EmptyState, ExpandableTable, FilterRail, FormSection, InlineNotice, KeyFigures, LoadingSkeleton, PageBanner, PageTitleRegion, PeopleAndRoles, SetupWizard, StatusCardGrid, type SlotProps } from './slots'

function render(node: PatternNode, state: SlotState): ReactNode {
  const Slot = SHADCN_SLOTS[node.slot]
  return Slot ? <Slot props={node.props ?? {}} state={state} nested={node.children} render={render} /> : null
}

// Core token -> the starter's CSS variable and how its value is written. Colours and the font are the same name; sizes become rem.
const rem = (v: string) => `${Number.parseFloat(v) / 16}rem`
const VARS: Record<string, [string, (v: string) => string]> = {
  radius: ['--radius', rem],
  'spacing-base': ['--spacing', rem],
  'font-size-base': ['--text-base', rem],
  'font-sans': ['--font-sans', (v) => v],
  'input-border': ['--input', (v) => v],
}

const SHADCN_SLOTS: Record<string, (p: SlotProps) => ReactNode> = {
  'page-title-region': PageTitleRegion,
  'detail-panel': DetailPanel,
  'edit-bar': EditBar,
  'page-banner': PageBanner,
  'inline-notice': InlineNotice,
  'filter-rail': FilterRail,
  'data-table': DataTableSlot,
  'expandable-table': ExpandableTable,
  'bulk-action-table': BulkActionTable,
  'status-card-grid': StatusCardGrid,
  'key-figures': KeyFigures,
  'choice-cards': ChoiceCards,
  'confirm-dialog': ConfirmDialog,
  'setup-wizard': SetupWizard,
  'form-section': FormSection,
  'people-and-roles': PeopleAndRoles,
  'empty-state': EmptyState,
  'loading-skeleton': LoadingSkeleton,
}

const frame = serveFrame()

function Frame() {
  const m = useSyncExternalStore(frame.subscribe, frame.current)
  useLayoutEffect(() => {
    const root = document.documentElement.style
    for (const [id, value] of Object.entries(m?.values ?? {})) {
      const [name, write] = VARS[id] ?? [`--${id}`, (v: string) => v]
      root.setProperty(name, write(value))
    }
  }, [m?.values])
  if (!m) return null
  return <main ref={frame.measure} className="flex flex-col gap-4 p-6" key={`${m.slot}:${m.state}`}>{render({ slot: m.slot, props: m.props, children: m.children }, m.state)}</main>
}

createRoot(document.getElementById('root')!).render(<StrictMode><Frame /></StrictMode>)

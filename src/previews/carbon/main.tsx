// The Carbon slot preview: Signal Flow's own styles and components, drawn in a sandboxed frame from what Harmonic sends (protocol.ts).
// Carbon is a system a team brings, so it is drawn in its own theme; the core token values Harmonic sends are not applied here.
import '@fontsource-variable/inter/opsz.css'
import '../../index.scss'
import { StrictMode, useSyncExternalStore, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { PatternNode, SlotState } from '@higherwave/design-rules'
import { serveFrame } from '../protocol'
import { BulkActionTable, ChoiceCards, ConfirmDialog, DataTableSlot, DetailPanel, EditBar, EmptyState, ExpandableTable, FilterRail, FormSection, InlineNotice, KeyFigures, LoadingSkeleton, PageBanner, PageTitleRegion, PeopleAndRoles, SetupWizard, StatusCardGrid, type SlotProps } from './slots'
import styles from './Preview.module.scss'

function render(node: PatternNode, state: SlotState): ReactNode {
  const Slot = CARBON_SLOTS[node.slot]
  return Slot ? <Slot props={node.props ?? {}} state={state} nested={node.children} render={render} /> : null
}

const CARBON_SLOTS: Record<string, (p: SlotProps) => ReactNode> = {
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
  if (!m) return null
  return <main ref={frame.measure} className={styles.stage} key={`${m.slot}:${m.state}`}>{render({ slot: m.slot, props: m.props, children: m.children }, m.state)}</main>
}

createRoot(document.getElementById('root')!).render(<StrictMode><Frame /></StrictMode>)

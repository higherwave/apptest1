// The shadcn slot preview: the starter's own components and stylesheet, drawn in a sandboxed frame from what Harmonic sends (protocol.ts).
// The starter's tokens are the core tokens by name (primary, radius...), so the team's draft values are applied over them as they are typed.
import './shadcn.css'
import { Fragment, StrictMode, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { PatternNode, SlotState } from '@higherwave/design-rules'
import { pageAreas, serveFrame, stateInPage } from '../protocol'
import { CompareCategories, PartOfWhole, TrendOverTime } from './charts'
import { BulkActionTable, ChoiceCards, CollapsibleCard, ConfirmDialog, FilterBar, FormDialog, DataTableSlot, DetailPanel, EditBar, EmptyState, ExpandableTable, FilterRail, FormSection, InlineNotice, KeyFigures, LoadingSkeleton, PageBanner, PageTitleRegion, SetupWizard, SideNavSlot, StatusCardGrid, StepCard, type SlotProps } from './slots'

function render(node: PatternNode, state: SlotState, inPage = false): ReactNode {
  const Slot = SHADCN_SLOTS[node.slot]
  return Slot ? <Slot props={node.props ?? {}} state={state} nested={node.children} render={(n, st) => render(n, st, inPage)} inPage={inPage} /> : null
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
  'step-card': StepCard,
  'side-nav': SideNavSlot,
  'key-figures': KeyFigures,
  'trend-over-time': TrendOverTime,
  'compare-categories': CompareCategories,
  'part-of-whole': PartOfWhole,
  'choice-cards': ChoiceCards,
  'confirm-dialog': ConfirmDialog,
  'filter-bar': FilterBar,
  'collapsible-card': CollapsibleCard,
  'form-dialog': FormDialog,
  'setup-wizard': SetupWizard,
  'form-section': FormSection,
  'empty-state': EmptyState,
  'loading-skeleton': LoadingSkeleton,
}

// A whole page: the header band, then the side column beside the main one, as a team's page built from the pattern would lay them out.
function Page({ page }: { page: PatternNode[] }) {
  const areas = pageAreas(page)
  const draw = (nodes: PatternNode[]) => nodes.map((n, i) => <Fragment key={`${n.slot}-${i}-${stateInPage(n)}`}>{render(n, stateInPage(n), true)}</Fragment>)
  return (
    <>
      {draw(areas.header)}
      <div className={areas.aside.length ? 'grid grid-cols-[16rem_1fr] items-start gap-6' : 'flex flex-col gap-4'}>
        {areas.aside.length > 0 && <aside className="flex flex-col gap-4" aria-label="Filters">{draw(areas.aside)}</aside>}
        <div className="flex min-w-0 flex-col gap-4">{draw(areas.main)}</div>
      </div>
    </>
  )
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
  return <main ref={frame.measure} className="flex flex-col gap-4 p-6" key={m.page ? 'page' : `${m.slot}:${m.state}`}>{m.page ? <Page page={m.page} /> : render({ slot: m.slot, props: m.props, children: m.children }, m.state)}</main>
}

createRoot(document.getElementById('root')!).render(<StrictMode><Frame /></StrictMode>)

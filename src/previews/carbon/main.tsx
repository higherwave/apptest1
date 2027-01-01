// The Carbon slot preview: Signal Flow's own styles and components, drawn in a sandboxed frame from what Harmonic sends (protocol.ts).
// Carbon is a system a team brings, so it is drawn in its own theme; of the core token values Harmonic sends, only the chart colours
// (chart-*) are used, by the chart slots' color.scale (their defaults are Carbon's own categorical order).
import '@fontsource-variable/inter/opsz.css'
import '../../index.scss'
import '@carbon/charts-react/styles.css'
import { Fragment, StrictMode, useSyncExternalStore, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { PatternNode, SlotState } from '@higherwave/design-rules'
import { pageAreas, serveFrame, stateInPage } from '../protocol'
import { ChartColours, CompareCategories, PartOfWhole, TrendOverTime } from './charts'
import { BulkActionTable, ChoiceCards, CollapsibleCard, ConfirmDialog, DataTableSlot, DetailPanel, EditBar, EmptyState, ExpandableTable, FilterBarSlot, FilterRail, FormDialog, FormSection, InlineNotice, KeyFiguresSlot, LoadingSkeletonSlot, PageBannerSlot, PageTitleRegion, SetupWizard, SideNavSlot, StatusCardGrid, StepCard, type SlotProps } from './slots'
import styles from './Preview.module.scss'

function render(node: PatternNode, state: SlotState, inPage = false, sizes = false): ReactNode {
  const Slot = CARBON_SLOTS[node.slot]
  return Slot ? <Slot props={node.props ?? {}} state={state} nested={node.children} render={(n, st) => render(n, st, inPage)} inPage={inPage} sizes={sizes} /> : null
}


const CARBON_SLOTS: Record<string, (p: SlotProps) => ReactNode> = {
  'page-title-region': PageTitleRegion,
  'detail-panel': DetailPanel,
  'edit-bar': EditBar,
  'page-banner': PageBannerSlot,
  'inline-notice': InlineNotice,
  'filter-rail': FilterRail,
  'filter-bar': FilterBarSlot,
  'collapsible-card': CollapsibleCard,
  'form-dialog': FormDialog,
  'data-table': DataTableSlot,
  'expandable-table': ExpandableTable,
  'bulk-action-table': BulkActionTable,
  'status-card-grid': StatusCardGrid,
  'step-card': StepCard,
  'side-nav': SideNavSlot,
  'key-figures': KeyFiguresSlot,
  'trend-over-time': TrendOverTime,
  'compare-categories': CompareCategories,
  'part-of-whole': PartOfWhole,
  'choice-cards': ChoiceCards,
  'confirm-dialog': ConfirmDialog,
  'setup-wizard': SetupWizard,
  'form-section': FormSection,
  'empty-state': EmptyState,
  'loading-skeleton': LoadingSkeletonSlot,
}

// A whole page: the header band, then the side column beside the main one, as a team's page built from the pattern would lay them out.
function Page({ page }: { page: PatternNode[] }) {
  const areas = pageAreas(page)
  const draw = (nodes: PatternNode[]) => nodes.map((n, i) => <Fragment key={`${n.slot}-${i}-${stateInPage(n)}`}>{render(n, stateInPage(n), true)}</Fragment>)
  return (
    <>
      {draw(areas.header)}
      <div className={areas.aside.length ? styles.columns : styles.step}>
        {areas.aside.length > 0 && <aside className={styles.step} aria-label="Filters">{draw(areas.aside)}</aside>}
        <div className={styles.step}>{draw(areas.main)}</div>
      </div>
    </>
  )
}

const frame = serveFrame()

function Frame() {
  const m = useSyncExternalStore(frame.subscribe, frame.current)
  if (!m) return null
  return (
    <ChartColours.Provider value={m.values ?? {}}>
      <main ref={frame.measure} className={styles.stage} key={m.page ? 'page' : `${m.slot}:${m.state}`}>{m.page ? <Page page={m.page} /> : render({ slot: m.slot, props: m.props, children: m.children }, m.state, false, true)}</main>
    </ChartColours.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Frame /></StrictMode>)

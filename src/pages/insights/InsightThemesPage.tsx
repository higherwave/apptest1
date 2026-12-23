import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useInsightsThemes, useMyNotifications, useMarkThemeReviewed, useMe, useMerges, usePulseTopics, useThemeCuration } from '../../api/hooks'
import { InsightThemesView } from './InsightThemesView'
import { WhatsNew } from '../notifications/WhatsNew'

// Container: the cross-project themes. The open row lives in the address (?theme=), so a case study can link to one; with none asked for, the first is open.
export function InsightThemesPage() {
  const [params, setParams] = useSearchParams()
  const [closed, setClosed] = useState(false)
  const overview = useInsightsThemes()
  const me = useMe()
  const reviewed = useMarkThemeReviewed()
  const merges = useMerges()
  // Pulse's topics, for an owner who has it on (anyone else gets nothing and the page is as it was).
  const pulse = usePulseTopics(!!me.data?.features.pulse)
  const tidy = useThemeCuration()
  const actions = Object.values(tidy)
  const failed = actions.find((m) => m.isError)
  // A new action clears the last one's error.
  const run = (go: () => void) => () => {
    actions.forEach((m) => m.reset())
    go()
  }
  const themes = overview.data?.themes ?? []
  const asked = params.get('theme')
  // A theme opens when the address asks for it, or when it is the only one; otherwise the list starts closed.
  const openId = closed ? null : themes.some((t) => t.id === asked) ? asked : themes.length === 1 ? themes[0].id : null

  // What is new for this person (their last seven days) leads the page; with nothing in it, or when it cannot be read, the themes lead.
  const news = useMyNotifications(null)
  const hasNews = (news.data?.sections.length ?? 0) > 0
  const askedTab = params.get('tab')
  const tab: 'new' | 'themes' = askedTab === 'themes' || askedTab === 'new' ? askedTab : params.get('theme') || params.get('group') ? 'themes' : hasNews ? 'new' : 'themes'
  const settling = news.isPending && !overview.isPending && themes.length > 0 // hold the page one beat, so the first tab shown is the right one

  const state = overview.isError ? 'error' : overview.isPending || settling ? 'loading' : themes.length === 0 ? 'empty' : 'ready'
  return (
    <InsightThemesView
      state={state}
      overview={overview.data}
      tabs={news.data ? {
        active: tab,
        onChange: (t) => setParams((prev) => { const next = new URLSearchParams(prev); next.set('tab', t); return next }, { replace: true }),
        newLabel: 'What’s new',
        newContent: <WhatsNew data={news.data} />,
      } : undefined}
      pulseTopics={me.data?.features.pulse ? pulse.data?.topics : undefined}
      openId={openId}
      groupBy={params.get('group') === 'area' ? 'area' : 'none'}
      onGroupBy={(g) => {
        const next = new URLSearchParams(params)
        if (g === 'area') next.set('group', 'area')
        else next.delete('group')
        setParams(next, { replace: true })
      }}
      errorText={overview.isError ? friendlyMessage(overview.error) : undefined}
      curation={{
        // Platform themes hold every team's research, so only owners (leaders) curate them.
        canEdit: me.data?.role === 'owner',
        busy: actions.some((m) => m.isPending),
        error: failed ? friendlyMessage(failed.error) : undefined,
        onRationale: run(() => tidy.rationale.mutate()),
        merges: merges.data,
        onUndo: (id) => run(() => tidy.undo.mutate(id))(),
        onClearArea: (themeId) => run(() => tidy.clearArea.mutate(themeId))(),
        onAssignArea: (themeId, areaId) => run(() => tidy.assignArea.mutate({ themeId, areaId }))(),
      }}
      canReview={me.data?.role === 'owner'}
      reviewing={reviewed.isPending}
      onReviewed={(id) => reviewed.mutate(id)}
      onToggle={(id) => {
        if (id === openId) setClosed(true)
        else {
          setClosed(false)
          setParams((prev) => { const next = new URLSearchParams(prev); next.set('theme', id); return next }, { replace: true })
        }
      }}
    />
  )
}

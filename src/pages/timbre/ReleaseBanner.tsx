import { ActionableNotification } from '@carbon/react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useMe, useTimbreRelease } from '../../api/hooks'
import { ago } from '../../resume/recent'

// What used to be Harmonic's release card on the home page (2026-12-24, David): a banner under every Harmonic title region that appears only when the design
// system needs something from this person. An approval waiting on them, or a draft with changes that are not released yet (for people who can edit it).
// A released version, an approval waiting on someone else, and "nothing yet" are quiet: the Design system page shows them, and the Logs and monitors tabs
// are the record. The Design system's own first page has its release panel, so it has no banner.
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

export function ReleaseBanner() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const release = useTimbreRelease(!!access)
  const r = release.data
  if (!r || pathname.replace(/\/$/, '') === '/timbre/system') return null
  const canEdit = access === 'owner' || access === 'edit'
  if (r.state === 'waiting_on_you' && r.approval) {
    const a = r.approval
    const yours = a.stages.filter((s) => s.yours).map((s) => s.name)
    const asked = a.askedBy ? `${a.askedBy} asked ${ago(new Date(a.askedAt).getTime())}.` : `Asked ${ago(new Date(a.askedAt).getTime())}.`
    return (
      <ActionableNotification
        inline
        lowContrast
        hideCloseButton
        kind="info"
        title={`${a.title} needs your approval`}
        subtitle={`${asked}${yours.length ? ` ${list(yours)} ${yours.length === 1 ? 'is' : 'are'} waiting on you.` : ''}`}
        actionButtonLabel={`Review ${a.title.toLowerCase()}`}
        onActionButtonClick={() => navigate('/timbre/system?panel=approval')}
        data-testid="release-banner"
        data-state="waiting_on_you"
      />
    )
  }
  if (r.state === 'draft' && canEdit) {
    return (
      <ActionableNotification
        inline
        lowContrast
        hideCloseButton
        kind="info"
        title={r.changeCount === 1 ? '1 change is not released yet' : `${r.changeCount} changes are not released yet`}
        subtitle="They are saved in the draft. Nothing in use changes until a version is approved."
        actionButtonLabel="Open the draft"
        onActionButtonClick={() => navigate('/timbre/system')}
        data-testid="release-banner"
        data-state="draft"
      />
    )
  }
  return null
}

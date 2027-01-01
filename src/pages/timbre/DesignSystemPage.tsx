import { useEffect, useMemo, useState } from 'react'
import { Button, InlineNotification, Modal, TextInput } from '@carbon/react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { ApiRequestError, checkTimbreChanges, friendlyMessage } from '../../api/client'
import { useClearTimbreItem, useDiscardTimbreDraft, useMe, useReleaseTimbre, useSetTimbreItems, useTimbreApproval, useTimbreCompare, useTimbreDesignSystem, useTimbreSources } from '../../api/hooks'
import { ApprovalPanel, ApproverSettingsLink } from './ApprovalPanel'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { DesignSystemHeader, LogsHeader } from './DesignSystemHeader'
import { SYSTEM_NAME, when } from './importText'
import { SystemBrowser } from './SystemBrowser'
import { SYSTEMS, type SystemId } from '../../previews/protocol'
import { TimbreNotFound, TimbreOff } from './TimbreNotFound'
import { VersionsPanel } from './VersionsPanel'
import styles from './Timbre.module.scss'

// Two sections by address: Design system's Latest version (/timbre/system; Harmonic's home is /timbre since 2026-12-11) and the released versions (/timbre/versions, a tab of Logs and monitors since 2026-12-17).
// The core design system as this team has made it, as a browser (the catalog, the chosen item, how it is used); a draft that becomes a numbered version when an
// owner asks and Design, Engineering and Accessibility approve (slice A5). A release never touches a page that is already in use.
export function DesignSystemPage() {
  const me = useMe()
  const sources = useTimbreSources(!!me.data?.timbre)
  const access = me.data?.timbre ?? null
  const system = useTimbreDesignSystem(!!access)
  const setItems = useSetTimbreItems()
  const clear = useClearTimbreItem()
  const discard = useDiscardTimbreDraft()
  const release = useReleaseTimbre()
  const approvalQuery = useTimbreApproval(!!access)
  const [params, setParams] = useSearchParams()
  const { pathname } = useLocation()
  const section = pathname.startsWith('/timbre/versions') ? 'versions' : 'latest'
  const [releasing, setReleasing] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [note, setNote] = useState('')
  // Edits wait here, across every category, until Save at the top right. Each is checked against the rest as it is typed; a refused one says why on its row and holds Save off.
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [checking, setChecking] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const sys = system.data
  const approval = approvalQuery.data?.approval ?? null
  const waiting = approval?.status === 'open'
  // What the previews draw: the saved values with every edit that has no refusal on it, so the effect of a change shows as it is typed.
  const previewValues = useMemo(() => {
    const v: Record<string, string> = { ...(sys?.values ?? {}) }
    for (const [id, value] of Object.entries(edits)) if (!errors[id]) v[id] = value.trim()
    return v
  }, [sys, edits, errors])
  // The dark theme the same way: saved dark values with the dark edits that have no refusal, laid over the light values (sizes, fonts and the like are shared).
  const darkPreviewValues = useMemo(() => {
    const v: Record<string, string> = { ...previewValues, ...(sys?.darkValues ?? {}) }
    for (const [id, value] of Object.entries(edits)) if (id.startsWith('dark:') && !errors[id]) v[id.slice(5)] = value.trim()
    return v
  }, [sys, edits, errors, previewValues])
  const changes = useTimbreCompare(sys?.latest ?? 0, 'draft', releasing && !!sys)

  useEffect(() => {
    if (!Object.keys(edits).length) {
      setErrors({})
      setChecking(false)
      return
    }
    setChecking(true)
    let current = true
    const timer = setTimeout(() => {
      checkTimbreChanges(Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, v.trim()])))
        .then((r) => current && setErrors(r.errors))
        .catch(() => current && setErrors({}))
        .finally(() => current && setChecking(false))
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [edits])

  if (!me.data) return null
  if (!access) return me.data.role === 'owner' && me.data.via !== 'anonymous' ? <TimbreOff /> : <TimbreNotFound />
  const canEdit = access === 'owner' || access === 'edit'
  const busy = setItems.isPending || clear.isPending || discard.isPending
  // Links from before the tabs (?tab=versions, a ?pattern= on the catalog) land on the tab that holds them now.
  if (section === 'latest' && params.get('tab') === 'versions') return <Navigate to="/timbre/versions" replace />
  if (section === 'latest' && params.get('pattern')) return <Navigate to={`/timbre/patterns?${params.toString()}`} replace />
  // The chosen item is kept in the address so a link lands on it: ?item=primary for a token, ?slot=data-table (with &system= and &state=) for a slot.
  // Older links (?group=color) still work; one to a component (?component=table) opens the slots.
  const legacy = params.get('group') && sys ? sys.items.find((i) => i.kind === 'token' && i.category.toLowerCase() === params.get('group'))?.id : undefined
  const selected = params.get('item') ?? legacy ?? null
  const slot = selected ? null : params.get('slot') ?? 'data-table'
  const drawWith: SystemId = (SYSTEMS as readonly string[]).includes(params.get('system') ?? '') ? (params.get('system') as SystemId) : 'carbon'
  const choose = (next: Record<string, string>) => setParams({ ...(params.get('panel') ? { panel: params.get('panel') as string } : {}), ...next }, { replace: true })
  // A slot choice reads the address as it is at that moment (the router's own copy is the one from the last draw): two quick choices, a system
  // and then a slot, keep both.
  const chooseSlot = (next: (prev: URLSearchParams) => Record<string, string>) => {
    const prev = new URLSearchParams(window.location.search)
    setParams({ ...(prev.get('panel') ? { panel: prev.get('panel') as string } : {}), ...next(prev) }, { replace: true })
  }

  const pending = Object.keys(edits).length
  const failing = Object.keys(errors).length
  const edit = (id: string, value: string) => {
    setSaveError(null)
    const dark = id.startsWith('dark:')
    const found = sys?.items.find((i) => i.id === (dark ? id.slice(5) : id))
    const current = (dark ? found?.darkValue : found?.value) ?? ''
    setEdits((e) => {
      const next = { ...e }
      if (value.trim() === current) delete next[id]
      else next[id] = value
      return next
    })
  }
  const cancelEdits = () => {
    setEdits({})
    setSaveError(null)
  }
  const save = async () => {
    setSaveError(null)
    try {
      await setItems.mutateAsync(Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, v.trim()])))
      setEdits({})
    } catch (e) {
      setSaveError(friendlyMessage(e))
    }
  }
  const reset = async (id: string) => {
    setSaveError(null)
    try {
      await clear.mutateAsync(id)
    } catch (e) {
      setSaveError(friendlyMessage(e))
    }
  }
  const doRelease = async () => {
    try {
      await release.mutateAsync(note.trim() || null)
      setReleasing(false)
      setNote('')
    } catch {
      /* shown in the dialog */
    }
  }
  const statusText = !sys
    ? ''
    : waiting
      ? `${approval?.title} is waiting for approval.`
    : sys.unreleased
      ? 'The draft has changes that are not released yet.'
      : sys.latest
        ? `Version ${sys.latest} is released and matches the draft.`
        : `Nothing is released yet. You are looking at core release ${sys.coreRelease}.`

  return (
    <div className={styles.page}>
      {section === 'versions' ? <LogsHeader /> : <DesignSystemHeader />}
      {section !== 'versions' ? (
        <>
            {sources.data?.current && (
              <p className={styles.sourceNote} data-testid="built-on">
                Built on {SYSTEM_NAME(sources.data.current.system)}, imported {when(sources.data.current.submittedAt ?? sources.data.current.uploadedAt)}.
                {me.data?.role === 'owner' && <> <Link to="/settings/apps?tab=timbre">Source and import, in Settings</Link></>}
              </p>
            )}
            {system.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(system.error)} />}
            {!sys && !system.isError && (
              <SkeletonRegion label="Loading the design system">
                <SkeletonCard lines={4} />
                <SkeletonCard lines={4} />
              </SkeletonRegion>
            )}
            {sys && (
              <div className={styles.page}>
                {section === 'latest' && (<>
                <div className={styles.status} data-testid="timbre-status">
                  <p className={styles.statusText}>{pending > 0 ? `${pending} ${pending === 1 ? 'change is' : 'changes are'} not saved yet.${failing > 0 ? ` ${failing === 1 ? 'One needs' : `${failing} need`} fixing first; it is marked “Needs a fix” in the list.` : ''}` : statusText}</p>
                  {canEdit && (
                    <div className={styles.actions}>
                      {pending > 0 ? (
                        <>
                          <Button kind="ghost" size="md" disabled={busy} data-testid="timbre-cancel" onClick={cancelEdits}>Cancel</Button>
                          <Button kind="primary" size="md" disabled={busy || checking || failing > 0} data-testid="timbre-save" onClick={save}>Save changes</Button>
                        </>
                      ) : (
                        <>
                          <Button kind="ghost" size="md" disabled={!sys.unreleased || busy} data-testid="timbre-discard" onClick={() => setDiscarding(true)}>Discard changes</Button>
                          {access === 'owner' && <Button kind="primary" size="md" disabled={!sys.unreleased || busy || waiting} data-testid="timbre-release" onClick={() => { release.reset(); setReleasing(true) }}>Ask for approval</Button>}
                        </>
                      )}
                    </div>
                  )}
                </div>
                {approval && <ApprovalPanel key={approval.requestId} approval={approval} focus={params.get('panel') === 'approval'} />}
                {saveError && <InlineNotification lowContrast kind="error" title="Not saved" subtitle={saveError} onCloseButtonClick={() => setSaveError(null)} />}
                {!canEdit && <InlineNotification hideCloseButton lowContrast kind="info" title="Read only" subtitle="Designers and engineers change the design system. You can look at everything here." />}
                </>)}
                <SystemBrowser
                  items={sys.items}
                  values={previewValues}
                  darkValues={darkPreviewValues}
                  contrast={sys.contrast}
                  canEdit={canEdit}
                  busy={busy}
                  edits={edits}
                  errors={errors}
                  selected={selected}
                  slot={slot}
                  system={drawWith}
                  state={params.get('state')}
                  onSelect={(id) => choose({ item: id })}
                  onSlot={(id) => chooseSlot((prev) => ({ slot: id, system: prev.get('system') ?? drawWith }))}
                  onSystem={(id) => chooseSlot((prev) => ({ slot: prev.get('slot') ?? slot ?? 'data-table', system: id, ...(prev.get('state') ? { state: prev.get('state') as string } : {}) }))}
                  onState={(id) => chooseSlot((prev) => ({ slot: prev.get('slot') ?? slot ?? 'data-table', system: prev.get('system') ?? drawWith, state: id }))}
                  onChange={edit}
                  onReset={reset}
                />
              </div>
            )}
        </>
      ) : (
            <VersionsPanel latest={sys?.latest ?? null} isOwner={access === 'owner'} waiting={waiting} />
      )}

      <Modal
        open={releasing}
        size="md"
        modalHeading="Ask for approval"
        modalLabel="Design system"
        primaryButtonText={release.isPending ? 'Asking…' : 'Ask for approval'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={release.isPending || !sys || sys.blockers.length > 0}
        onRequestSubmit={doRelease}
        onRequestClose={() => setReleasing(false)}
        onSecondarySubmit={() => setReleasing(false)}
      >
        <div className={styles.form}>
          <p className={styles.statusText}>Design, Engineering and Accessibility are asked at once. When every stage approves, the draft is released as the next numbered version. Pages already in use do not change; new pages use the latest version.</p>
          {sys && sys.blockers.length > 0 && (
            <>
              <InlineNotification hideCloseButton lowContrast kind="error" title="This cannot be released yet" />
              <ul className={styles.blockers} data-testid="timbre-blockers">{sys.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </>
          )}
          <ul className={styles.changes}>
            {changes.data?.changes.map((c) => <li key={c.id}><span>{c.name}:</span><span>{c.from}</span><span aria-hidden>to</span><span>{c.to}</span></li>)}
          </ul>
          <TextInput id="timbre-note" labelText="What changed (optional)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          {release.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not asked" subtitle={friendlyMessage(release.error)} />}
          {release.error instanceof ApiRequestError && release.error.code === 'reviewers_missing' && <ApproverSettingsLink />}
        </div>
      </Modal>
      <Modal
        open={discarding}
        size="sm"
        danger alert
        modalHeading="Discard the changes?"
        modalLabel="Design system"
        primaryButtonText="Discard changes"
        secondaryButtonText="Keep editing"
        onRequestSubmit={async () => {
          await discard.mutateAsync().catch(() => undefined)
          setDiscarding(false)
        }}
        onRequestClose={() => setDiscarding(false)}
        onSecondarySubmit={() => setDiscarding(false)}
      >
        <p className={styles.statusText}>The draft goes back to {sys?.latest ? `version ${sys.latest}` : `core release ${sys?.coreRelease ?? ''}`}. Released versions are not affected.</p>
      </Modal>
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Button, InlineNotification, Modal, Select, SelectItem, Tab, TabList, TabPanel, TabPanels, Tabs, Tag, TextInput } from '@carbon/react'
import { useSearchParams } from 'react-router-dom'
import { ApiRequestError, checkTimbreChanges, friendlyMessage, type TimbreItem } from '../../api/client'
import { useClearTimbreItem, useDiscardTimbreDraft, useMe, useReleaseTimbre, useSetTimbreItems, useTimbreApproval, useTimbreCompare, useTimbreDesignSystem } from '../../api/hooks'
import { ApprovalPanel, ApproverSettingsLink } from './ApprovalPanel'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { PageHero } from '../../shell/PageHero'
import { ComponentsPanel } from './ComponentsPanel'
import { LivePreview } from './LivePreview'
import { TimbreNotFound, TimbreOff } from './TimbreNotFound'
import { VersionsPanel } from './VersionsPanel'
import styles from './Timbre.module.scss'

const TIER: Record<TimbreItem['tier'], { label: string; type: 'blue' | 'cool-gray' | 'gray'; hint: string }> = {
  free: { label: 'Free', type: 'blue', hint: 'Change it as you like.' },
  bounded: { label: 'Bounded', type: 'cool-gray', hint: 'Change it within a range. Like every change, it is released once Design, Engineering and Accessibility approve.' },
  locked: { label: 'Locked', type: 'gray', hint: 'Controlled by Harmonic. It is the same for every team.' },
}
const CATEGORY_ORDER = ['Color', 'Type', 'Shape', 'Layout', 'Components']
const slug = (category: string) => category.toLowerCase()

function Swatch({ value }: { value: string }) {
  return (
    <svg className={styles.swatch} viewBox="0 0 24 24" aria-hidden focusable="false">
      <rect x="0.5" y="0.5" width="23" height="23" rx="4" fill={value} stroke="currentColor" strokeOpacity="0.35" />
    </svg>
  )
}

// One item of the design system: what it is, its tier, and (for a token a person may change) a box to change it.
function ItemRow({ item, canEdit, busy, draft, error, onChange, onReset }: { item: TimbreItem; canEdit: boolean; busy: boolean; draft: string; error: string | null; onChange: (id: string, value: string) => void; onReset: (id: string) => void }) {
  const tier = TIER[item.tier]
  const editable = canEdit && item.kind === 'token' && item.tier !== 'locked'
  const changed = draft.trim() !== (item.value ?? '')
  return (
    <li className={styles.item} data-testid={`timbre-item-${item.id}`}>
      <div>
        <div className={styles.itemHead}>
          <h4 className={styles.itemName}>{item.name}</h4>
          <Tag type={tier.type} size="sm" title={tier.hint}>{tier.label}</Tag>
          {item.overridden && <Tag type="outline" size="sm">Changed</Tag>}
        </div>
        <p className={styles.itemText}>{item.description}</p>
        {item.kind === 'component' && <p className={styles.itemText}>Held in place: {item.locks}</p>}
        {item.min !== undefined && item.max !== undefined && <p className={styles.itemText}>Allowed from {item.min}{item.unit ?? ''} to {item.max}{item.unit ?? ''}.</p>}
      </div>
      {item.kind === 'token' && (
        <div className={styles.control}>
          {editable ? (
            <>
              {item.type === 'enum' ? (
                <Select id={`timbre-${item.id}`} labelText={item.name} hideLabel size="md" invalid={!!error} invalidText={error ?? ''} value={draft} onChange={(e) => onChange(item.id, e.target.value)}>
                  {item.options?.map((o) => <SelectItem key={o} value={o} text={o} />)}
                </Select>
              ) : (
                <TextInput id={`timbre-${item.id}`} labelText={item.name} hideLabel size="md" invalid={!!error} invalidText={error ?? ''} data-error-for={item.id} value={draft} onChange={(e) => onChange(item.id, e.target.value)} />
              )}
              <div className={styles.controlActions}>
                {!changed && item.overridden && <Button size="sm" kind="ghost" disabled={busy} data-testid={`timbre-reset-${item.id}`} onClick={() => onReset(item.id)}>Back to core</Button>}
              </div>
            </>
          ) : (
            <div className={styles.value}>{item.type === 'color' && item.value && <Swatch value={item.value} />}<span>{item.value}</span></div>
          )}
          {item.overridden && item.releasedValue !== item.value && <p className={styles.released}>Released: {item.releasedValue}</p>}
        </div>
      )}
    </li>
  )
}

// Harmonic's home: the core design system as this team has made it. Tokens and components in groups, each with its tier; a live preview beside the list; a draft that becomes a numbered version when an
// owner asks and Design, Engineering and Accessibility approve (slice A5). A release never touches a page that is already in use.
export function DesignSystemPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const system = useTimbreDesignSystem(!!access)
  const setItems = useSetTimbreItems()
  const clear = useClearTimbreItem()
  const discard = useDiscardTimbreDraft()
  const release = useReleaseTimbre()
  const approvalQuery = useTimbreApproval(!!access)
  const [params, setParams] = useSearchParams()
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
  const tab = params.get('tab') === 'versions' ? 1 : 0
  const groups = sys ? CATEGORY_ORDER.map((c) => ({ category: c, items: sys.items.filter((i) => i.category === c) })).filter((g) => g.items.length) : []

  // The categories are sub-tabs of the Design system section; the open one is kept in the address (?group=type) so a link lands on it.
  const groupIndex = Math.max(0, groups.findIndex((g) => slug(g.category) === params.get('group')))

  const pending = Object.keys(edits).length
  const failing = Object.keys(errors).length
  const edit = (id: string, value: string) => {
    setSaveError(null)
    const current = sys?.items.find((i) => i.id === id)?.value ?? ''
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
      <PageHero title="Design system" description="The core design system, made your own. Change what is safe to change, see it live, and ask for a version to be released when it is ready. A release never changes a page that is already in use." variant="wave">
        <nav className={styles.switch} aria-label="Design system sections">
          {['Design system', 'Versions'].map((label, i) => (
            <Button key={label} kind={i === tab ? 'primary' : 'ghost'} size="sm" data-label={label} data-current={i === tab} aria-current={i === tab ? 'page' : undefined} onClick={() => setParams(i === 1 ? { tab: 'versions' } : {}, { replace: true })}>
              {label}
            </Button>
          ))}
        </nav>
      </PageHero>
      {tab === 0 ? (
        <>
            {system.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(system.error)} />}
            {!sys && !system.isError && (
              <SkeletonRegion label="Loading the design system">
                <SkeletonCard lines={4} />
                <SkeletonCard lines={4} />
              </SkeletonRegion>
            )}
            {sys && (
              <div className={styles.page}>
                <div className={styles.status} data-testid="timbre-status">
                  <p className={styles.statusText}>{pending > 0 ? `${pending} ${pending === 1 ? 'change is' : 'changes are'} not saved yet.${failing > 0 ? ` ${failing === 1 ? 'One needs' : `${failing} need`} fixing first; look for the message under it.` : ''}` : statusText}</p>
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
                <div className={styles.split} data-wide={groups[groupIndex]?.category === 'Components'}>
                  <div className={styles.page}>
                    <Tabs selectedIndex={groupIndex} onChange={({ selectedIndex }) => setParams(selectedIndex === 0 ? {} : { group: slug(groups[selectedIndex].category) }, { replace: true })}>
                      <TabList aria-label="Design system categories">
                        {groups.map((g) => <Tab key={g.category} data-testid={`timbre-group-${slug(g.category)}`}>{g.category}</Tab>)}
                      </TabList>
                      <TabPanels>
                        {groups.map((g) => (
                          <TabPanel key={g.category}>
                            {g.category === 'Components' ? (
                              <ComponentsPanel items={g.items} values={previewValues} selected={params.get('component')} variant={params.get('variant')} onSelect={(id) => setParams({ group: 'components', component: id }, { replace: true })} onVariant={(id) => setParams({ group: 'components', component: params.get('component') ?? 'table', variant: id }, { replace: true })} />
                            ) : (
                            <section className={styles.group} aria-label={g.category}>
                              <ul className={styles.changes}>
                                {g.items.map((i) => <ItemRow key={i.id} item={i} canEdit={canEdit} busy={busy} draft={edits[i.id] ?? i.value ?? ''} error={errors[i.id] ?? null} onChange={edit} onReset={reset} />)}
                              </ul>
                            </section>
                            )}
                          </TabPanel>
                        ))}
                      </TabPanels>
                    </Tabs>
                  </div>
                  {groups[groupIndex]?.category !== 'Components' && <aside className={styles.side} aria-label="Live preview">
                    <h3 className={styles.groupTitle}>Live preview</h3>
                    <LivePreview values={previewValues} />
                    {sys.contrast.some((c) => !c.pass) && <h3 className={styles.groupTitle}>Not readable together</h3>}
                    {sys.contrast.some((c) => !c.pass) && <ul className={styles.contrast} data-testid="timbre-contrast">
                      {sys.contrast.filter((c) => !c.pass).map((c) => (
                        <li key={`${c.text}-${c.on}`}>
                          <Tag type={c.pass ? 'green' : 'red'} size="sm">{c.pass ? 'Pass' : 'Fails'}</Tag>
                          <span>{c.label}: {c.ratio} to 1 (needs {c.needs})</span>
                        </li>
                      ))}
                    </ul>}
                  </aside>}
                </div>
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
        danger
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

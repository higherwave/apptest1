import { useState, type ReactNode } from 'react'
import { Button, InlineNotification, Modal, Tag } from '@carbon/react'
import { ChevronLeft, Launch } from '@carbon/icons-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useDeleteTimbrePrototype, useMe, useTimbrePrototype } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { CheckPicture, CheckSummary, ChecksPanel } from './ChecksPanel'
import { ExceptionForm } from './ExceptionForm'
import { RightPanel } from '../../components/RightPanel'
import { PrototypeForm } from './PrototypeForm'
import { STATUS_LABEL } from './statusLabels'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './Timbre.module.scss'

// One prototype (layout of 2026-12-10): the pattern it shows above its title, a summary, the facts in one line and the link that opens it in a new tab; three cards (why it is useful,
// where it is used, and the rendered checks' totals with View details, which opens everything the checks found in a drawer); then the page's picture from its latest check, enlarged.
// Owners and editors change or remove it. (Where it's used is stored as `principles`, its first name.)
// How long the drawer takes to close; the Set aside form opens after it, because the closing drawer hands focus back to the page and would take it from the form.
const CLOSE_MS = 300

export function PrototypeDetailPage() {
  const { id } = useParams()
  const me = useMe()
  const access = me.data?.timbre ?? null
  const proto = useTimbrePrototype(id, !!access)
  const remove = useDeleteTimbrePrototype()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [checksOpen, setChecksOpen] = useState(false)
  // Set aside, from the drawer: the drawer closes for the form and opens again after it, so only one dialog is ever open.
  const [aside, setAside] = useState<{ rule: string; title: string } | null>(null)
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  if (proto.isError) return <TimbreNotFound />
  const canEdit = access === 'owner' || access === 'edit'
  const p = proto.data
  // The three cards (the reference layout of 2026-12-10): each says so when it is not written yet, and how to write it for someone who can.
  const empty = canEdit ? 'Not written yet. Add it with Change details.' : 'Not written yet.'
  const card = (id: string, title: string, body: ReactNode) => (
    <section className={styles.protoCard} aria-labelledby={id} data-testid={id}>
      <h2 id={id} className={styles.protoCardTitle}>{title}</h2>
      {body}
    </section>
  )
  const points = (xs: string[]) => (xs.length ? <ul className={styles.protoPoints}>{xs.map((x) => <li key={x}>{x}</li>)}</ul> : <p className={styles.protoEmpty}>{empty}</p>)
  return (
    <div className={styles.page}>
      <div><Link to="/timbre/gallery" className={styles.protoBack} data-testid="proto-back"><ChevronLeft size={20} aria-hidden />Prototypes</Link></div>
      {!p && <SkeletonRegion label="Loading the prototype"><SkeletonCard lines={4} /></SkeletonRegion>}
      {p && (
        <>
          <header className={styles.protoHead}>
            <div className={styles.protoHeadText}>
              {p.pattern && <p className={styles.protoEyebrow} data-testid="proto-pattern">{p.pattern}</p>}
              <h1 className={styles.protoTitle}>{p.title}</h1>
              <p className={styles.protoSummary} data-testid="proto-notes">{p.usageNotes ?? 'No summary yet.'}</p>
            </div>
            <div className={styles.protoBar}>
              <div className={styles.protoMeta} data-testid="proto-meta">
                <Tag type={p.status === 'built' ? 'green' : p.status === 'chosen' ? 'blue' : p.status === 'retired' ? 'gray' : 'outline'} size="sm">{STATUS_LABEL[p.status]}</Tag>
                {p.product && <span>{p.product}</span>}
                <span>Owner: {p.ownerName ?? 'nobody'}</span>
                {p.tags.map((t) => <Tag key={t} type="outline" size="sm">{t}</Tag>)}
              </div>
              <div className={styles.actions}>
              {canEdit && <Button kind="tertiary" size="md" data-testid="proto-edit" onClick={() => setEditing(true)}>Change details</Button>}
              {p.work ? (
                <Button kind="primary" size="md" as={Link} to={`/timbre/work/${p.work.designId}?v=${p.work.number}`} data-testid="proto-open">
                  Open version {p.work.number} in Current work
                </Button>
              ) : (
                <Button kind="primary" size="md" renderIcon={Launch} href={p.url ?? undefined} target="_blank" rel="noopener noreferrer" data-testid="proto-open">
                  Open prototype<span className="cds--visually-hidden"> (opens in a new tab)</span>
                </Button>
              )}
              </div>
            </div>
          </header>
          <div className={styles.protoCards}>
            {card('proto-card-why', "Why it's useful", p.why ? <p className={styles.protoText}>{p.why}</p> : <p className={styles.protoEmpty}>{empty}</p>)}
            {card('proto-card-principles', "Where it's used", points(p.principles))}
            {card('proto-card-checks', 'Rendered checks', <CheckSummary id={p.id} enabled={!!access} onOpen={() => setChecksOpen(true)} />)}
          </div>
          <CheckPicture id={p.id} enabled={!!access} />
          <RightPanel open={checksOpen} wide heading="Rendered checks" label={p.title} onClose={() => setChecksOpen(false)}>
            {checksOpen && <ChecksPanel id={p.id} title={p.title} canRun={canEdit} isOwner={access === 'owner'} enabled={!!access} onSetAside={(rule, title) => { setChecksOpen(false); setTimeout(() => setAside({ rule, title }), CLOSE_MS) }} />}
          </RightPanel>
          {aside && <ExceptionForm rule={aside.rule} ruleTitle={aside.title} prototypeId={p.id} prototypeTitle={p.title} onClose={() => { setAside(null); setChecksOpen(true) }} />}
          {canEdit && <div><Button kind="danger--ghost" size="md" data-testid="proto-remove" onClick={() => setRemoving(true)}>Remove from the gallery</Button></div>}
        </>
      )}
      {p && editing && <PrototypeForm open prototype={p} onClose={() => setEditing(false)} />}
      <Modal
        open={removing}
        size="sm"
        danger
        modalHeading="Remove this prototype?"
        modalLabel="Prototypes"
        primaryButtonText={remove.isPending ? 'Removing…' : 'Remove'}
        secondaryButtonText="Keep it"
        primaryButtonDisabled={remove.isPending}
        onRequestSubmit={async () => {
          if (!p) return
          try {
            await remove.mutateAsync(p.id)
            navigate('/timbre/gallery')
          } catch {
            /* shown below */
          }
        }}
        onRequestClose={() => setRemoving(false)}
        onSecondarySubmit={() => setRemoving(false)}
      >
        <p className={styles.statusText}>It leaves the gallery. The prototype itself, at its link, is not touched.</p>
        {remove.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not removed" subtitle={friendlyMessage(remove.error)} />}
      </Modal>
    </div>
  )
}

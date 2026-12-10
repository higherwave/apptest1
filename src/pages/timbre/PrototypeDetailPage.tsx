import { useState, type ReactNode } from 'react'
import { Button, InlineNotification, Modal, Tag } from '@carbon/react'
import { ChevronLeft, Launch } from '@carbon/icons-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useDeleteTimbrePrototype, useMe, useTimbrePrototype } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { ChecksPanel } from './ChecksPanel'
import { PrototypeForm } from './PrototypeForm'
import { STATUS_LABEL } from './statusLabels'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './Timbre.module.scss'

// One prototype (layout of 2026-12-10): the pattern it shows above its title, a summary, the facts in one line and the link that opens it in a new tab; three cards (why it is useful,
// design principles, ways to extend); then the page's picture from its latest check, enlarged, with what the rules found under it. Owners and editors change or remove it.
export function PrototypeDetailPage() {
  const { id } = useParams()
  const me = useMe()
  const access = me.data?.timbre ?? null
  const proto = useTimbrePrototype(id, !!access)
  const remove = useDeleteTimbrePrototype()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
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
      <div><Link to="/timbre/gallery" className={styles.protoBack} data-testid="proto-back"><ChevronLeft size={20} aria-hidden />Prototype gallery</Link></div>
      {!p && <SkeletonRegion label="Loading the prototype"><SkeletonCard lines={4} /></SkeletonRegion>}
      {p && (
        <>
          <header className={styles.protoHead}>
            <div className={styles.protoHeadText}>
              {p.pattern && <p className={styles.protoEyebrow} data-testid="proto-pattern">{p.pattern}</p>}
              <h1 className={styles.protoTitle}>{p.title}</h1>
              <p className={styles.protoSummary} data-testid="proto-notes">{p.usageNotes ?? 'No summary yet.'}</p>
              <div className={styles.protoMeta} data-testid="proto-meta">
                <Tag type={p.status === 'built' ? 'green' : p.status === 'chosen' ? 'blue' : p.status === 'retired' ? 'gray' : 'outline'} size="sm">{STATUS_LABEL[p.status]}</Tag>
                {p.product && <span>{p.product}</span>}
                <span>Owner: {p.ownerName ?? 'nobody'}</span>
                {p.tags.map((t) => <Tag key={t} type="outline" size="sm">{t}</Tag>)}
              </div>
            </div>
            <div className={styles.actions}>
              {canEdit && <Button kind="tertiary" size="md" data-testid="proto-edit" onClick={() => setEditing(true)}>Change details</Button>}
              <Button kind="primary" size="md" renderIcon={Launch} href={p.url} target="_blank" rel="noopener noreferrer" data-testid="proto-open">
                Open prototype<span className="cds--visually-hidden"> (opens in a new tab)</span>
              </Button>
            </div>
          </header>
          <div className={styles.protoCards}>
            {card('proto-card-why', "Why it's useful", p.why ? <p className={styles.protoText}>{p.why}</p> : <p className={styles.protoEmpty}>{empty}</p>)}
            {card('proto-card-principles', 'Design principles', points(p.principles))}
            {card('proto-card-extend', 'Ways to extend', points(p.waysToExtend))}
          </div>
          <ChecksPanel id={p.id} title={p.title} canRun={canEdit} isOwner={access === 'owner'} enabled={!!access} />
          {canEdit && <div><Button kind="danger--ghost" size="md" data-testid="proto-remove" onClick={() => setRemoving(true)}>Remove from the gallery</Button></div>}
        </>
      )}
      {p && editing && <PrototypeForm open prototype={p} onClose={() => setEditing(false)} />}
      <Modal
        open={removing}
        size="sm"
        danger
        modalHeading="Remove this prototype?"
        modalLabel="Prototype gallery"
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

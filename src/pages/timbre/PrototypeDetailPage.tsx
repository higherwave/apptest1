import { useState } from 'react'
import { Button, InlineNotification, Modal, Tag } from '@carbon/react'
import { ArrowLeft, Launch } from '@carbon/icons-react'
import { useNavigate, useParams } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useDeleteTimbrePrototype, useMe, useTimbrePrototype } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { PageHero } from '../../shell/PageHero'
import { ChecksPanel } from './ChecksPanel'
import { PrototypeForm } from './PrototypeForm'
import { STATUS_LABEL } from './statusLabels'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './Timbre.module.scss'

// One prototype: the pattern it shows, how it is used, who owns it, and the link that opens it in a new tab. Owners and editors change or remove it.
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
  return (
    <div className={styles.page}>
      <PageHero title={p?.title ?? 'Prototype'} description={p?.pattern ? `A prototype of the ${p.pattern} pattern.` : 'A prototype in the gallery.'} variant="wave">
        {p && (
          <Button kind="primary" size="md" renderIcon={Launch} href={p.url} target="_blank" rel="noopener noreferrer" data-testid="proto-open">
            Open the prototype<span className="cds--visually-hidden"> (opens in a new tab)</span>
          </Button>
        )}
      </PageHero>
      <div><Button kind="ghost" size="md" renderIcon={ArrowLeft} data-testid="proto-back" onClick={() => navigate('/timbre/gallery')}>Back to the gallery</Button></div>
      {!p && <SkeletonRegion label="Loading the prototype"><SkeletonCard lines={4} /></SkeletonRegion>}
      {p && (
        <div className={styles.detail}>
          <div className={styles.page}>
            <section aria-label="Pattern and usage" className={styles.group}>
              <h3 className={styles.groupTitle}>Pattern and usage</h3>
              <dl className={styles.facts}>
                <dt>Status</dt>
                <dd><Tag type={p.status === 'built' ? 'green' : p.status === 'chosen' ? 'blue' : p.status === 'retired' ? 'gray' : 'outline'} size="sm">{STATUS_LABEL[p.status]}</Tag></dd>
                <dt>Pattern</dt>
                <dd>{p.pattern ?? 'Not named yet'}</dd>
                <dt>Product</dt>
                <dd>{p.product ?? 'Not set'}</dd>
                <dt>Owner</dt>
                <dd>{p.ownerName ?? 'No owner'}</dd>
                <dt>Tags</dt>
                <dd>{p.tags.length ? <span className={styles.tagRow}>{p.tags.map((t) => <Tag key={t} type="outline" size="sm">{t}</Tag>)}</span> : 'None'}</dd>
                <dt>Link</dt>
                <dd>{p.url}</dd>
              </dl>
              <h3 className={styles.groupTitle}>How it is used</h3>
              <p className={styles.notes} data-testid="proto-notes">{p.usageNotes ?? 'No notes yet.'}</p>
            </section>
            {canEdit && (
              <div className={styles.actions}>
                <Button kind="tertiary" size="md" data-testid="proto-edit" onClick={() => setEditing(true)}>Change details</Button>
                <Button kind="danger--ghost" size="md" data-testid="proto-remove" onClick={() => setRemoving(true)}>Remove from the gallery</Button>
              </div>
            )}
          </div>
          <ChecksPanel id={p.id} title={p.title} canRun={canEdit} isOwner={access === 'owner'} enabled={!!access} />
        </div>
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

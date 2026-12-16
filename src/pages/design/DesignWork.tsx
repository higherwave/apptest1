import { useState } from 'react'
import { Button, Dropdown, InlineNotification, Modal, Tag } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type DesignItem, type WorkFinalDesign } from '../../api/client'
import { useWorkFinals } from '../../api/hooks'
import styles from './DesignWork.module.scss'

// Harmonic Current work, slice 6 (David's decision, 2026-12-16: chosen here, in the Design step): a requirement's design is a version flagged final in
// Current work. It stays until someone chooses another; when a newer final of the same design exists the row says so and offers it. The notes stay
// the requirement's own, beside it.

const STATUS: Record<string, string> = { exploring: 'Exploring', in_review: 'In review', set_aside: 'Set aside' }
type Version = WorkFinalDesign['versions'][number]

export function DesignWork({ item, canEdit, onChoose }: { item: DesignItem; canEdit: boolean; onChoose: (storyId: string, versionId: string | null) => Promise<unknown> }) {
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const work = item.work
  const choose = async (versionId: string | null) => {
    setBusy(true)
    setError(null)
    try {
      await onChoose(item.storyId, versionId)
      setChoosing(false)
    } catch (err) {
      setError(friendlyMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={styles.work} data-testid={`design-work-${item.key}`}>
      <h5 className={styles.head}>Design from Harmonic</h5>
      {work ? (
        <>
          <p className={styles.line}>
            <Link to={`/timbre/work/${work.designId}?v=${work.number}`}>{work.name}, version {work.number}</Link>
            <Tag type="green" size="sm">Final</Tag>
            <Tag type="outline" size="sm">{STATUS[work.status] ?? work.status}</Tag>
            <Tag type={work.harmonicVersion === null ? 'gray' : 'blue'} size="sm">{work.harmonicVersion === null ? 'Not pinned' : `Design system version ${work.harmonicVersion}`}</Tag>
          </p>
          {work.newerFinal && (
            <InlineNotification
              hideCloseButton
              lowContrast
              kind="info"
              title={`Version ${work.newerFinal.number} is final`}
              subtitle={canEdit ? 'This requirement keeps the version it has until you choose the newer one.' : 'This requirement keeps the version it has until an editor chooses the newer one.'}
              data-testid={`design-work-newer-${item.key}`}
            />
          )}
          {canEdit && (
            <div className={styles.actions}>
              {work.newerFinal && <Button kind="secondary" size="sm" disabled={busy} onClick={() => void choose(work.newerFinal!.versionId)} data-testid={`design-work-use-newer-${item.key}`}>Use version {work.newerFinal.number}</Button>}
              <Button kind="ghost" size="sm" disabled={busy} onClick={() => setChoosing(true)}>Choose another</Button>
              <Button kind="ghost" size="sm" disabled={busy} onClick={() => void choose(null)}>Remove</Button>
            </div>
          )}
        </>
      ) : canEdit ? (
        <div className={styles.actions}>
          <Button kind="secondary" size="sm" onClick={() => setChoosing(true)} data-testid={`design-work-choose-${item.key}`}>Choose from Current work</Button>
        </div>
      ) : (
        <p className={styles.muted}>None chosen yet.</p>
      )}
      {error && <InlineNotification lowContrast kind="error" title="Not changed" subtitle={error} onCloseButtonClick={() => setError(null)} />}
      {choosing && <Chooser item={item} busy={busy} onClose={() => setChoosing(false)} onPick={(id) => void choose(id)} />}
    </div>
  )
}

function Chooser({ item, busy, onClose, onPick }: { item: DesignItem; busy: boolean; onClose: () => void; onPick: (versionId: string) => void }) {
  const finals = useWorkFinals()
  const designs = finals.data?.designs ?? []
  const [designId, setDesignId] = useState<string | null>(item.work?.designId ?? null)
  const design = designs.find((d) => d.id === designId) ?? null
  const [versionId, setVersionId] = useState<string | null>(null)
  const version = design?.versions.find((v) => v.id === versionId) ?? design?.versions[0] ?? null
  return (
    <Modal
      open
      size="sm"
      modalHeading={`Choose the design for ${item.key}`}
      modalLabel={item.title}
      primaryButtonText={busy ? 'Saving…' : 'Use this version'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={!version || busy}
      onRequestSubmit={() => version && onPick(version.id)}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
      data-testid="design-work-chooser"
    >
      <div className={styles.form}>
        {finals.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not loaded" subtitle={friendlyMessage(finals.error)} />}
        {finals.data && !designs.length && <p>No design in Current work has a final version yet. Mark a version final on its page in Harmonic first.</p>}
        {designs.length > 0 && (
          <>
            <Dropdown
              id="design-work-design"
              titleText="Design"
              label="Choose a design"
              items={designs}
              itemToString={(d: WorkFinalDesign | null) => (d ? `${d.name}${d.owner ? `, ${d.owner}` : ''}` : '')}
              selectedItem={design}
              onChange={({ selectedItem }) => { setDesignId(selectedItem?.id ?? null); setVersionId(null) }}
            />
            {design && (
              <Dropdown
                id="design-work-version"
                titleText="Final version"
                label="Choose a version"
                helperText="Only versions flagged final are listed. The newest comes first."
                items={design.versions}
                itemToString={(v: Version | null) => (v ? `Version ${v.number}${v.note ? `: ${v.note}` : ''}` : '')}
                selectedItem={version}
                onChange={({ selectedItem }) => setVersionId(selectedItem?.id ?? null)}
              />
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

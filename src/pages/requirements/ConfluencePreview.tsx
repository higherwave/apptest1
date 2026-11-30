import { InlineNotification, Modal, Tag } from '@carbon/react'
import { useEffect, useState } from 'react'
import brand from '../../../brand/brand.json'
import type { SpecDetail } from '../../api/client'
import styles from './ConfluencePreview.module.scss'

// "Send requirements to Confluence", as a preview only. There is no Confluence connection yet, so nothing is sent or saved: the dialog shows the page the
// published requirements would become and, on Send, says plainly that it was a preview. It is open to everyone who can see the document, the read-only demo
// included, because it writes nothing. (It follows the Jira hand-off: shown first as a simulation, made real when a workspace connects.)
export function ConfluencePreview({ open, spec, onClose }: { open: boolean; spec: SpecDetail; onClose: () => void }) {
  const [sent, setSent] = useState(false)
  useEffect(() => {
    if (!open) setSent(false)
  }, [open])
  const title = spec.standalone ? spec.name : `${spec.projectName}: requirements`
  const when = spec.publishedAt ? new Date(spec.publishedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : ''
  return (
    <Modal
      open={open}
      size="md"
      modalLabel="Preview only"
      modalHeading="Send requirements to Confluence"
      primaryButtonText={sent ? 'Done' : 'Send (preview)'}
      secondaryButtonText={sent ? undefined : 'Cancel'}
      onRequestClose={onClose}
      onRequestSubmit={() => (sent ? onClose() : setSent(true))}
      onSecondarySubmit={onClose}
      className={styles.dialog}
    >
      {/* Carbon keeps a closed dialog in the page, so the page preview is drawn only while it is open. */}
      {open && (
      <div data-testid="confluence-preview">
        {sent ? (
          <InlineNotification
            hideCloseButton
            lowContrast
            kind="info"
            title="Preview sent"
            subtitle="Nothing was written to Confluence: no workspace is connected to it yet. Once one is, this creates the page below in your space and updates it each time you send again."
            data-testid="confluence-sent"
          />
        ) : (
          <p className={styles.intro}>
            This is a preview. Confluence is not connected, so nothing is sent. Connected, {brand.appName} would publish the requirements below as one page and keep it up to date.
          </p>
        )}
        <div className={styles.where}>
          <Tag size="sm" type="gray">Space: Product</Tag>
          <Tag size="sm" type="gray">Under: Requirements</Tag>
        </div>
        <div className={styles.page} role="group" aria-label="Confluence page preview">
          <h3 className={styles.title}>{title}</h3>
          <p className={styles.meta}>
            Published from {brand.appName}
            {when ? ` · ${when}` : ''}
          </p>
          {spec.document.length === 0 && <p className={styles.para}>The requirements document is empty.</p>}
          {spec.document.map((b) => (
            <section key={b.heading} className={styles.section} aria-label={b.heading}>
              <h4 className={styles.sectionHead}>{b.heading}</h4>
              {b.lines.map((l) => (
                <p key={l} className={styles.para}>
                  {l}
                </p>
              ))}
            </section>
          ))}
        </div>
      </div>
      )}
    </Modal>
  )
}

import { InlineNotification, Modal, Tag } from '@carbon/react'
import { useEffect, useState } from 'react'
import brand from '../../../brand/brand.json'
import { friendlyMessage, type ConfluenceState, type SpecDetail } from '../../api/client'
import { useSendToConfluence } from '../../api/hooks'
import styles from './ConfluencePreview.module.scss'

// "Send requirements to Confluence". When the workspace has a destination and the person may edit, Send really makes or updates the page (and says
// that Confluence-side edits are replaced); otherwise it stays a preview that writes nothing.
// Earlier history: it began as a preview only. There is no Confluence connection yet, so nothing is sent or saved: the dialog shows the page the
// published requirements would become and, on Send, says plainly that it was a preview. It is open to everyone who can see the document, the read-only demo
// included, because it writes nothing. (It follows the Jira hand-off: shown first as a simulation, made real when a workspace connects.)
export function ConfluencePreview({ open, spec, state, canSend, onClose }: { open: boolean; spec: SpecDetail; state: ConfluenceState | undefined; canSend: boolean; onClose: () => void }) {
  const [sent, setSent] = useState(false)
  const send = useSendToConfluence(spec.id)
  const live = !!state?.connected && canSend
  const result = send.data
  useEffect(() => {
    if (!open) {
      setSent(false)
      send.reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const title = spec.standalone ? spec.name : `${spec.projectName}: requirements`
  const when = spec.publishedAt ? new Date(spec.publishedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : ''
  return (
    <Modal
      open={open}
      size="md"
      modalLabel={live ? 'Confluence' : 'Preview only'}
      modalHeading="Send requirements to Confluence"
      primaryButtonText={result || (!live && sent) ? 'Done' : live ? (state?.page ? 'Update page' : 'Send') : 'Send (preview)'}
      primaryButtonDisabled={send.isPending}
      secondaryButtonText={result || (!live && sent) ? undefined : 'Cancel'}
      onRequestClose={onClose}
      onRequestSubmit={() => {
        if (result || (!live && sent)) return onClose()
        if (live) return send.mutate()
        setSent(true)
      }}
      onSecondarySubmit={onClose}
      className={styles.dialog}
    >
      {/* Carbon keeps a closed dialog in the page, so the page preview is drawn only while it is open. */}
      {open && (
      <div data-testid="confluence-preview">
        {live && result && (
          <>
            <InlineNotification hideCloseButton lowContrast kind="success" title={result.created ? 'Page created' : 'Page updated'} subtitle="The requirements are in Confluence." data-testid="confluence-result" />
            <p className={styles.intro}>
              <a href={result.url} target="_blank" rel="noopener noreferrer" data-testid="confluence-view-page">
                View page in Confluence
              </a>
            </p>
          </>
        )}
        {live && send.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not sent" subtitle={friendlyMessage(send.error)} data-testid="confluence-error" />}
        {live && !result && (
          <p className={styles.intro} data-testid="confluence-live">
            {state?.page
              ? 'This updates the page already in Confluence. Anything changed on that page in Confluence is replaced by the requirements below.'
              : `This makes one page in Confluence from the requirements below. Sending again later updates that same page.`}
          </p>
        )}
        {!live && sent ? (
          <InlineNotification
            hideCloseButton
            lowContrast
            kind="info"
            title="Preview sent"
            subtitle="Nothing was written to Confluence: no workspace is connected to it yet. Once one is, this creates the page below in your space and updates it each time you send again."
            data-testid="confluence-sent"
          />
        ) : !live && (
          <p className={styles.intro}>
            This is a preview. Confluence is not connected, so nothing is sent. Connected, {brand.appName} would publish the requirements below as one page and keep it up to date.
          </p>
        )}
        <div className={styles.where}>
          {live ? (
            <Tag size="sm" type="gray">Space: {state?.spaceKey}</Tag>
          ) : (
            <>
              <Tag size="sm" type="gray">Space: Product</Tag>
              <Tag size="sm" type="gray">Under: Requirements</Tag>
            </>
          )}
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

import { useState } from 'react'
import { Button, InlineNotification, Modal, Tag } from '@carbon/react'
import { Renew } from '@carbon/icons-react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type WorkVersion } from '../../api/client'
import { useWorkFinal } from '../../api/hooks'
import styles from './CurrentWork.module.scss'

// Current work, slice 6 (David's decisions, 2026-12-16): a version flagged final (per version; a design can have several finals over time), the
// and the Signal Flow requirements a version is the design of (chosen in the Design step).

export function FinalTag({ version }: { version: WorkVersion }) {
  if (!version.final) return null
  return <Tag type="green" size="sm" data-testid="work-final-tag">Final</Tag>
}

/** Mark the shown version final (a button), or revert it to in review (an icon beside "Final"). Clearing is refused while a requirement uses the version; the page shows why (onError). */
export function FinalButton({ version, onError }: { version: WorkVersion; onError: (message: string | null) => void }) {
  const change = useWorkFinal()
  const [asking, setAsking] = useState(false)
  const concern = !version.check ? `Version ${version.number} has not been checked yet.` : version.check.errors > 0 ? `Version ${version.number} has ${version.check.errors} ${version.check.errors === 1 ? 'error' : 'errors'} from its check.` : null
  const toggle = async () => {
    setAsking(false)
    onError(null)
    try {
      await change.mutateAsync({ versionId: version.id, final: !version.final })
    } catch (err) {
      onError(friendlyMessage(err))
    }
  }
  return (
    <>
      {version.final ? (
        <Button kind="ghost" size="sm" hasIconOnly renderIcon={Renew} iconDescription="Revert to In Review" disabled={change.isPending} onClick={() => void toggle()} data-testid="work-final" />
      ) : (
        <Button kind="secondary" size="sm" disabled={change.isPending} onClick={() => (concern ? setAsking(true) : void toggle())} data-testid="work-final">
          {change.isPending ? 'Saving…' : 'Mark final'}<span className="cds--visually-hidden"> (Version {version.number})</span>
        </Button>
      )}
      <Modal open={asking} size="sm" modalLabel="Current work" modalHeading="Mark final with these results?" primaryButtonText="Mark final anyway" secondaryButtonText="Cancel" onRequestSubmit={() => void toggle()} onRequestClose={() => setAsking(false)} onSecondarySubmit={() => setAsking(false)} data-testid="work-final-concern">
        <p className={styles.muted}>{concern} The design page shows what the check found.</p>
      </Modal>
    </>
  )
}

export function FinalError({ message, onClose }: { message: string | null; onClose: () => void }) {
  if (!message) return null
  return <InlineNotification lowContrast kind="error" title="Not changed" subtitle={message} onCloseButtonClick={onClose} data-testid="work-final-error" />
}

/** The requirements this version is the design of, each linking to its row in the project's Design step. */
export function RequirementsLine({ version }: { version: WorkVersion }) {
  const n = version.requirements.length + version.hiddenRequirements
  if (!n) return null
  return (
    <p className={styles.requirements} data-testid="work-requirements">
      <span>Design of</span>
      {version.requirements.map((r, i) => (
        <span key={r.storyId}>
          <Link to={`/projects/${r.projectId}/design?open=${encodeURIComponent(r.key)}`}>{r.key} {r.title}</Link>
          <span className={styles.muted}> ({r.projectName}){i < version.requirements.length - 1 || version.hiddenRequirements ? ',' : ''}</span>
        </span>
      ))}
      {version.hiddenRequirements > 0 && <span>{version.hiddenRequirements} in {version.hiddenRequirements === 1 ? 'a team' : 'teams'} you cannot see</span>}
    </p>
  )
}

import { Button, ContentSwitcher, InlineNotification, Switch, Tag } from '@carbon/react'
import { Link } from 'react-router-dom'
import { friendlyMessage, type WorkVersion } from '../../api/client'
import { useWorkFinal } from '../../api/hooks'
import styles from './CurrentWork.module.scss'

// Current work, slice 6 (David's decisions, 2026-12-16): a version flagged final (per version; a design can have several finals over time), the
// Signal Flow requirements a version is the design of (chosen in the Design step), and the view modes a version is looked at in: desktop or tablet
// width, light or dark. Dark asks the page for its dark look the standard way (the frame's color scheme, which a page reads as
// prefers-color-scheme); a page built on the Clean Carbon starter follows it, others may stay light.

export function FinalTag({ version }: { version: WorkVersion }) {
  if (!version.final) return null
  return <Tag type="green" size="sm" data-testid="work-final-tag">Final</Tag>
}

/** Flag or clear final for the shown version. Clearing is refused while a requirement uses the version; the page shows why (onError). */
export function FinalButton({ version, onError }: { version: WorkVersion; onError: (message: string | null) => void }) {
  const change = useWorkFinal()
  const toggle = async () => {
    onError(null)
    try {
      await change.mutateAsync({ versionId: version.id, final: !version.final })
    } catch (err) {
      onError(friendlyMessage(err))
    }
  }
  return (
    <Button kind={version.final ? 'ghost' : 'secondary'} size="md" disabled={change.isPending} onClick={() => void toggle()} data-testid="work-final">
      {change.isPending ? 'Saving…' : version.final ? 'Clear final' : 'Mark final'}<span className="cds--visually-hidden"> (Version {version.number})</span>
    </Button>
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

export type ViewMode = { width: 'desktop' | 'tablet'; theme: 'light' | 'dark' }

/** The two view switches above a version. */
export function ViewModes({ mode, onChange }: { mode: ViewMode; onChange: (m: ViewMode) => void }) {
  return (
    <div className={styles.viewModes} data-testid="work-view-modes">
      <ContentSwitcher size="sm" selectedIndex={mode.width === 'desktop' ? 0 : 1} onChange={({ index }) => onChange({ ...mode, width: index === 0 ? 'desktop' : 'tablet' })} data-testid="work-view-width">
        <Switch name="desktop" text="Desktop" />
        <Switch name="tablet" text="Tablet" />
      </ContentSwitcher>
      <ContentSwitcher size="sm" selectedIndex={mode.theme === 'light' ? 0 : 1} onChange={({ index }) => onChange({ ...mode, theme: index === 0 ? 'light' : 'dark' })} data-testid="work-view-theme">
        <Switch name="light" text="Light" />
        <Switch name="dark" text="Dark" />
      </ContentSwitcher>
    </div>
  )
}

/** The frame's width attribute for a view mode: 1024 CSS pixels for tablet (the width Monitoring checks at), none for desktop (the stylesheet's full width). */
export const frameWidth = (mode: ViewMode) => (mode.width === 'tablet' ? 1024 : undefined)

/** The frame's classes for a view mode. */
export const frameClass = (mode: ViewMode) => [styles.frame, mode.width === 'tablet' ? styles.frameTablet : styles.frameFull, mode.theme === 'dark' ? styles.frameDark : ''].filter(Boolean).join(' ')

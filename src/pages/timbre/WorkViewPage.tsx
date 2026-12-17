import { Button, InlineNotification, Tag } from '@carbon/react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { friendlyMessage, type WorkDesign, type WorkVersion } from '../../api/client'
import { useMe, useWorkDesign, useWorkLink, useWorkVersion } from '../../api/hooks'
import { SignInScreen } from '../../auth/AuthGate'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { TimbreNotFound } from './TimbreNotFound'
import { FinalTag } from './WorkFinal'
import styles from './CurrentWork.module.scss'

// The full view of a design: the address people paste into Jira, Confluence or a requirement (/timbre/work/:id/view for the latest version,
// /timbre/work/versions/:versionId/view for one version). The page fills the tab, with one bar above it that says which version this is and, when a
// newer one exists, offers it. The design is framed from the preview host through a fresh expiring link, sandboxed like everywhere else, so the
// address people copy never expires while the link it loads through does.

export function WorkViewPage() {
  const { id, versionId } = useParams()
  const me = useMe()
  const access = me.data?.timbre ?? null
  const on = !!access && !!me.data?.currentWork
  const place = useWorkVersion(on ? versionId : undefined)
  const design = useWorkDesign(versionId ? place.data?.designId : id, on)
  if (!me.data) return null
  // A public demo lets a visitor in without signing in; a shared link asks them to, and brings them back here.
  if (!access && me.data.via === 'anonymous') return <SignInScreen />
  if (!on || place.isError || design.isError) return <TimbreNotFound />
  const d = design.data
  const version = d && (versionId ? d.versions.find((v) => v.id === versionId) : d.versions[0])
  if (!d || !version) return <SkeletonRegion label="Opening the design"><SkeletonCard lines={6} /></SkeletonRegion>
  return <View design={d} version={version} pinned={!!versionId} />
}

function View({ design, version, pinned }: { design: WorkDesign; version: WorkVersion; pinned: boolean }) {
  const navigate = useNavigate()
  const link = useWorkLink(version.id)
  const latest = design.versions[0]
  const older = version.number < latest.number
  return (
    <main className={styles.view}>
      <div className={styles.viewBar}>
        <h1 className={styles.viewTitle}>{design.name}</h1>
        <span data-testid="work-view-version">Version {version.number} of {latest.number}{!pinned ? ', the latest' : ''}</span>
        <FinalTag version={version} />
        <Link to={`/timbre/work/${design.id}?v=${version.number}`} className={styles.viewDetails}>Design details</Link>
      </div>
      {older && (
        <div className={styles.viewNotice} data-testid="work-view-superseded">
          <InlineNotification hideCloseButton lowContrast kind="warning" title="This is not the latest version" subtitle={`Version ${latest.number} is newer than the one shown.`} />
          <Button kind="primary" size="md" data-testid="work-view-latest" onClick={() => navigate(`/timbre/work/${design.id}/view`)}>View the latest version</Button>
        </div>
      )}
      {link.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not opened" subtitle={friendlyMessage(link.error)} />}
      {link.data && <iframe className={styles.viewFrame} src={link.data.url} title={`${design.name}, version ${version.number}`} sandbox="allow-scripts" referrerPolicy="no-referrer" data-testid="work-view-frame" />}
    </main>
  )
}

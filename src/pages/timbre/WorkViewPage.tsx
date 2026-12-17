import { useEffect, useRef, useState } from 'react'
import { Button, InlineNotification } from '@carbon/react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { createWorkLink, friendlyMessage, type WorkDesign, type WorkVersion } from '../../api/client'
import { useMe, useWorkDesign, useWorkVersion } from '../../api/hooks'
import { SignInScreen } from '../../auth/AuthGate'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './CurrentWork.module.scss'

// The full view of a design: the address people paste into Jira, Confluence or a requirement (/timbre/work/:id/view for the latest version,
// /timbre/work/versions/:versionId/view for one version). It does not expire and it needs sign-in. Each visit makes a fresh one-hour link on the preview
// host and sends the tab there, so the design shows full page with no frame and behaves as it was built (2026-12-17: tested against keeping this address
// in the bar, which broke in-page links). An older version stops first to say that a newer one exists.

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
  return <View design={d} version={version} />
}

function View({ design, version }: { design: WorkDesign; version: WorkVersion }) {
  const navigate = useNavigate()
  const latest = design.versions[0]
  const [anyway, setAnyway] = useState<string | null>(null)
  const stop = version.number < latest.number && anyway !== version.id
  const [error, setError] = useState<string | null>(null)
  const gone = useRef<string | null>(null)
  useEffect(() => {
    if (stop || gone.current === version.id) return
    gone.current = version.id
    // Never a cached link: an hour-old one would open as "Not found". Replace, so Back returns to where the person came from.
    createWorkLink(version.id, 'expiring').then((l) => window.location.replace(l.url), (e: unknown) => setError(friendlyMessage(e)))
  }, [stop, version.id])
  return (
    <main className={styles.viewGate}>
      <h1 className={styles.viewTitle}>{design.name}</h1>
      {stop ? (
        <div className={styles.viewChoice} data-testid="work-view-superseded">
          <InlineNotification hideCloseButton lowContrast kind="warning" title="This is not the latest version" subtitle={`This address is for version ${version.number}. Version ${latest.number} is newer.`} />
          <div className={styles.historyTools}>
            <Button kind="primary" size="md" data-testid="work-view-latest" onClick={() => navigate(`/timbre/work/${design.id}/view`)}>View the latest version</Button>
            <Button kind="tertiary" size="md" data-testid="work-view-continue" onClick={() => setAnyway(version.id)}>Continue to version {version.number}</Button>
          </div>
        </div>
      ) : error ? (
        <InlineNotification hideCloseButton lowContrast kind="error" title="Not opened" subtitle={error} />
      ) : (
        <p data-testid="work-view-opening">Opening version {version.number}…</p>
      )}
      <Link to={`/timbre/work/${design.id}?v=${version.number}`}>Design details</Link>
    </main>
  )
}

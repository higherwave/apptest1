import { useState } from 'react'
import { Button, Dropdown, InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { ChevronLeft, Download, Launch } from '@carbon/icons-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { downloadWorkVersion, friendlyMessage, type WorkDesign, type WorkVersion } from '../../api/client'
import { useMe, useWorkDesign, useWorkLink } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { TimbreNotFound } from './TimbreNotFound'
import { pinNotice } from './workPin'
import { WorkDetailsForm } from './WorkDetailsForm'
import { CheckTag, DataFlagsNotice, VersionChecks } from './WorkChecks'
import { ApprovalError, WorkApprovals } from './WorkApprovals'
import { FinalButton, FinalError, FinalTag, frameClass, frameWidth, RequirementsLine, ViewModes, type ViewMode } from './WorkFinal'
import { DeleteDesign } from './WorkManage'
import { HandoffButton, HandoffLine } from './WorkHandoff'
import { FigmaButton, FigmaLine } from './WorkFigma'
import { checkLine } from './workCheckText'
import { WORK_STATUS_LABEL, WORK_STATUS_TAG } from './workStatus'
import base from './Timbre.module.scss'
import styles from './CurrentWork.module.scss'

// Current work, slice 2: one design and its versions. A version switcher, a side-by-side compare of two versions, each version's pinned design
// system version with a warning when a newer one is released, in review or in the draft, the version history, and (owners and editors) a zip
// download. A version is drawn from the preview host through its own expiring link, in a frame sandboxed without same-origin: the files are
// other people's code and never run as the app. Slice 3 added the status, owner and tags, Change details, and the list it returns to. Slice 4
// added the checks: the personal-data warning above the version, its score in the header, and the Checks section with its findings. Slice 6
// added final (WorkFinal.tsx), the requirements a version is the design of, and the view modes (desktop or tablet, light or dark).

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const label = (v: WorkVersion) => `Version ${v.number}`

function VersionFrame({ design, version, mode }: { design: WorkDesign; version: WorkVersion; mode: ViewMode }) {
  const link = useWorkLink(version.id)
  if (link.isError) return <InlineNotification hideCloseButton lowContrast kind="error" title="Not opened" subtitle={friendlyMessage(link.error)} />
  if (!link.data) return <SkeletonRegion label={`Opening ${label(version)}`}><SkeletonCard lines={6} /></SkeletonRegion>
  // In a box of its own: the page stretches its direct children to full width, which would undo the tablet width.
  return (
    <div className={styles.frameBox}>
    <iframe
      className={frameClass(mode)}
      width={frameWidth(mode)}
      src={link.data.url}
      title={`${design.name}, ${label(version)}`}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      data-testid={`work-frame-${version.number}`}
    />
    </div>
  )
}

function PinLine({ design, version }: { design: WorkDesign; version: WorkVersion }) {
  const notice = pinNotice(version.harmonicVersion, design.designSystem)
  if (!notice) return null
  return <InlineNotification hideCloseButton lowContrast kind={notice.kind} title={notice.title} subtitle={notice.text} data-testid={`work-pin-${version.number}`} />
}

export function WorkDesignPage() {
  const { id } = useParams()
  const me = useMe()
  const access = me.data?.timbre ?? null
  const design = useWorkDesign(id, !!access)
  const [params, setParams] = useSearchParams()
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [editing, setEditing] = useState(false)
  const [mode, setMode] = useState<ViewMode>({ width: 'desktop', theme: 'light' })
  const [finalError, setFinalError] = useState<string | null>(null)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  if (!me.data) return null
  if (!access || !me.data.currentWork || design.isError) return <TimbreNotFound />
  const d = design.data
  const canEdit = access === 'owner' || access === 'edit'
  // The version shown (?v=), the newest by default; and the one beside it while comparing (?compare=).
  const pick = (n: string | null) => (n && d ? d.versions.find((v) => String(v.number) === n) : undefined)
  const shown = pick(params.get('v')) ?? d?.versions[0]
  const other = pick(params.get('compare'))
  const comparing = !!other && !!shown && other.id !== shown.id
  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) if (v === null) p.delete(k); else p.set(k, v)
    setParams(p, { replace: true })
  }
  const startCompare = () => {
    if (!d || !shown) return
    const previous = d.versions.find((v) => v.number < shown.number) ?? d.versions.find((v) => v.id !== shown.id)
    if (previous) set({ compare: String(previous.number) })
  }
  const switcher = (id: string, title: string, value: WorkVersion, onPick: (v: WorkVersion) => void) => (
    <Dropdown
      id={id}
      titleText={title}
      hideLabel
      label={label(value)}
      size="md"
      items={d!.versions}
      itemToString={(v) => (v ? `${label(v)}, ${when(v.createdAt)}` : '')}
      selectedItem={value}
      onChange={({ selectedItem }) => selectedItem && onPick(selectedItem)}
    />
  )
  const download = async (v: WorkVersion) => {
    setDownloadError(null)
    setDownloading(true)
    try {
      await downloadWorkVersion(v.id)
    } catch (err) {
      setDownloadError(friendlyMessage(err))
    } finally {
      setDownloading(false)
    }
  }
  return (
    <div className={base.page}>
      <div><Link to="/timbre/work" className={base.protoBack} data-testid="work-back"><ChevronLeft size={20} aria-hidden />Current work</Link></div>
      {!d && <SkeletonRegion label="Loading the design"><SkeletonCard lines={4} /></SkeletonRegion>}
      {d && shown && (
        <>
          <header className={base.protoHead}>
            <div className={base.protoHeadText}>
              <p className={base.protoEyebrow}>Current work</p>
              <h1 className={base.protoTitle}>{d.name}</h1>
              <p className={base.protoSummary} data-testid="work-note">{shown.note ?? `${label(shown)} has no note.`}</p>
            </div>
            <div className={base.protoBar}>
              <div className={base.protoMeta} data-testid="work-meta">
                <Tag type={WORK_STATUS_TAG[d.status]} size="sm" data-testid="work-status-tag">{WORK_STATUS_LABEL[d.status]}</Tag>
                <FinalTag version={shown} />
                <span>Owner: {d.owner?.name ?? 'nobody'}</span>
                {d.tags.map((t) => <Tag key={t} type="outline" size="sm">{t}</Tag>)}
                <Tag type={shown.harmonicVersion === null ? 'gray' : 'blue'} size="sm">{shown.harmonicVersion === null ? 'Not pinned' : `Design system version ${shown.harmonicVersion}`}</Tag>
                <CheckTag version={shown} />
                {shown.source && <Tag type="outline" size="sm" data-testid="work-source-tag">{`Source: ${shown.source.fileCount} ${shown.source.fileCount === 1 ? 'file' : 'files'}, in the download`}</Tag>}
                <span>{label(shown)} of {d.versions.length}</span>
                <span>Uploaded {when(shown.createdAt)}{shown.uploadedBy ? ` by ${shown.uploadedBy}` : ''}</span>
              </div>
              <div className={base.actions}>
                {canEdit && <Button kind="ghost" size="md" data-testid="work-edit" onClick={() => setEditing(true)}>Change details</Button>}
                {access === 'owner' && !comparing && <DeleteDesign design={d} />}
                {canEdit && !comparing && <FinalButton key={shown.id} version={shown} onError={setFinalError} />}
                {!comparing && <div className={styles.switcher}>{switcher('work-version', 'Version', shown, (v) => set({ v: String(v.number) }))}</div>}
                {d.versions.length > 1 && (comparing
                  ? <Button kind="tertiary" size="md" data-testid="work-compare-stop" onClick={() => set({ compare: null })}>Stop comparing</Button>
                  : <Button kind="tertiary" size="md" data-testid="work-compare" onClick={startCompare}>Compare versions</Button>)}
                {canEdit && !comparing && shown.final && <HandoffButton key={shown.id} version={shown} />}
                {canEdit && !comparing && shown.final && <FigmaButton key={`figma-${shown.id}`} design={d} version={shown} />}
                {canEdit && <Button kind="tertiary" size="md" renderIcon={Download} disabled={downloading} data-testid="work-download" onClick={() => download(shown)}>{downloading ? 'Preparing…' : 'Download'}</Button>}
                {shown.slackThread && <Button kind="ghost" size="md" renderIcon={Launch} href={shown.slackThread} target="_blank" rel="noreferrer" data-testid="work-slack-thread">Comments in Slack</Button>}
                <OpenButton version={shown} />
              </div>
            </div>
          </header>
          {downloadError && <InlineNotification lowContrast kind="error" title="Not downloaded" subtitle={downloadError} onCloseButtonClick={() => setDownloadError(null)} />}
          <FinalError message={finalError} onClose={() => setFinalError(null)} />
          {!comparing && <RequirementsLine version={shown} />}
          {!comparing && <HandoffLine version={shown} />}
          {!comparing && <FigmaLine version={shown} />}
          <ApprovalError message={approvalError} onClose={() => setApprovalError(null)} />
          {!comparing && <WorkApprovals version={shown} canEdit={canEdit} focus={params.get('panel') === 'production' || params.get('panel') === 'gallery' ? (params.get('panel') as 'production' | 'gallery') : null} onError={setApprovalError} />}
          <ViewModes mode={mode} onChange={setMode} />
          {comparing && other ? (
            <div className={styles.compare} data-testid="work-compare-view">
              {[{ v: other, key: 'compare', id: 'work-left' }, { v: shown, key: 'v', id: 'work-right' }].map((side) => (
                <section key={side.key} className={styles.side} aria-label={label(side.v)}>
                  <div className={styles.sideHead}>
                    {switcher(side.id, side.key === 'v' ? 'Version on the right' : 'Version on the left', side.v, (v) => set({ [side.key]: String(v.number) }))}
                    <Tag type={side.v.harmonicVersion === null ? 'gray' : 'blue'} size="sm">{side.v.harmonicVersion === null ? 'Not pinned' : `Design system version ${side.v.harmonicVersion}`}</Tag>
                  </div>
                  <PinLine design={d} version={side.v} />
                  <DataFlagsNotice version={side.v} />
                  <VersionFrame design={d} version={side.v} mode={mode} />
                </section>
              ))}
            </div>
          ) : (
            <>
              <PinLine design={d} version={shown} />
              <DataFlagsNotice version={shown} />
              <VersionFrame design={d} version={shown} mode={mode} />
              <VersionChecks version={shown} canEdit={canEdit} />
            </>
          )}
          <section className={styles.history} aria-labelledby="work-history">
            <h2 id="work-history" className={base.groupTitle}>Version history</h2>
            <TableContainer>
              <Table size="md" aria-labelledby="work-history" data-testid="work-history-table">
                <TableHead>
                  <TableRow>
                    <TableHeader>Version</TableHeader>
                    <TableHeader>Uploaded</TableHeader>
                    <TableHeader>Design system</TableHeader>
                    <TableHeader>Check</TableHeader>
                    <TableHeader>Note</TableHeader>
                    <TableHeader><span className="cds--visually-hidden">Actions</span></TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {d.versions.map((v) => (
                    <TableRow key={v.id} data-testid={`work-row-${v.number}`}>
                      <TableCell>{label(v)}{v.final ? ', final' : ''}{v.id === shown.id ? ' (shown)' : ''}</TableCell>
                      <TableCell>{when(v.createdAt)}{v.uploadedBy ? `, ${v.uploadedBy}` : ''}</TableCell>
                      <TableCell>{v.harmonicVersion === null ? 'Not pinned' : `Version ${v.harmonicVersion}`}</TableCell>
                      <TableCell>{checkLine(v.check)}{v.dataFlags?.length ? '. May hold real data' : ''}</TableCell>
                      <TableCell>{v.note ?? ''}</TableCell>
                      <TableCell>
                        {v.id !== shown.id && <Button kind="ghost" size="sm" onClick={() => set({ v: String(v.number), compare: null })}>View<span className="cds--visually-hidden"> {label(v)}</span></Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </section>
        </>
      )}
      {d && editing && <WorkDetailsForm design={d} meId={me.data.userId} onClose={() => setEditing(false)} />}
    </div>
  )
}

// Opens the shown version on its own, full size, in a new tab (on the preview host, through the same expiring link).
function OpenButton({ version }: { version: WorkVersion }) {
  const link = useWorkLink(version.id)
  return (
    <Button kind="primary" size="md" renderIcon={Launch} href={link.data?.url} disabled={!link.data} target="_blank" rel="noopener noreferrer" data-testid="work-open">
      Open in a new tab<span className="cds--visually-hidden"> ({label(version)})</span>
    </Button>
  )
}
